"use server";

import { rpcGated } from "@/lib/admin-rpc";
import { recordSecurityEvent } from "@/lib/auth/security-events";
import { revalidatePath } from "next/cache";

import { isAppRole } from "@/lib/auth/roles";
import { getSessionState } from "@/lib/auth/session";
import { UUID_PATTERN, normalizeName } from "@/lib/org-validation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  mapUserDbError,
  validateAssignmentItems,
  validateDeleteConfirmation,
  validateUserProfile,
  type AssignmentItem,
  type UserRow,
} from "@/lib/users-db";

/** `archived`: akun punya riwayat sehingga diarsipkan. `handover`: akun masih memegang pekerjaan yang harus diselesaikan dulu. */
export type ActionResult = { ok: true; archived?: boolean } | { ok: false; error: string; handover?: boolean };

const fail = (error: string): ActionResult => ({ ok: false, error });
const NOT_ALLOWED = "Anda tidak berwenang melakukan ini.";

/**
 * Server Action adalah endpoint publik: tiap aksi memastikan pemanggil Super Admin.
 * Perubahan sebenarnya dilakukan lewat fungsi database (SECURITY DEFINER) yang
 * memeriksa ulang hak akses dan menjaga aturan "minimal satu Super Admin aktif".
 */
async function adminContext() {
  const session = await getSessionState();

  if (session.status !== "ok" || session.user.role !== "super_admin") return null;

  return { supabase: await createClient(), selfId: session.user.id };
}

/**
 * Mengubah peran, penugasan, atau status akun memutus sesi akun itu di database (session_revoked_at). Peristiwanya dicatat
 * dengan Super Admin sebagai pelaku, akun terdampak sebagai target, dan kategori alasan yang sebenarnya.
 */
async function revoked(ctx: { supabase: Awaited<ReturnType<typeof createClient>> }, userId: string, reason: "perubahan_peran" | "penugasan_diubah" | "akun_dinonaktifkan") {
  await recordSecurityEvent(ctx.supabase, "Sesi dicabut", userId, { reason });
}

function refresh() {
  revalidatePath("/users");
  revalidatePath("/organization"); // jumlah anggota per unit ikut berubah
}

export async function updateUserRoleAction(userId: string, role: string): Promise<ActionResult> {
  const ctx = await adminContext();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(userId) || !isAppRole(role)) return fail("Data tidak valid.");
  // Mencegah mengunci diri sendiri secara tidak sengaja.
  if (userId === ctx.selfId) return fail("Anda tidak dapat mengubah peran akun sendiri.");

  const { error } = await rpcGated(ctx.supabase, "admin_set_user_role", { p_user: userId, p_role: role });

  if (error) return fail(mapUserDbError(error));

  await revoked(ctx, userId, "perubahan_peran");
  refresh();

  return { ok: true };
}

export async function setUserActiveAction(userId: string, active: boolean): Promise<ActionResult> {
  const ctx = await adminContext();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(userId) || typeof active !== "boolean") return fail("Data tidak valid.");
  if (userId === ctx.selfId && !active) return fail("Anda tidak dapat menonaktifkan akun sendiri.");

  const { error } = await rpcGated(ctx.supabase, "admin_set_user_active", { p_user: userId, p_active: active });

  if (error) return fail(mapUserDbError(error));

  const blocked = await setSignInBlock(userId, active);

  if (!active) await revoked(ctx, userId, "akun_dinonaktifkan");
  refresh();

  if (!blocked) {
    return fail(active ? "Akun diaktifkan, tetapi blokir masuk belum dibuka. Ulangi Aktifkan." : "Akun dinonaktifkan di aplikasi, tetapi blokir di layanan masuk belum terpasang. Ulangi atau hubungi administrator.");
  }

  return { ok: true };
}

/**
 * Akun nonaktif langsung ditolak di login dan di layout dashboard (profil is_active = false). Agar layanan masuk juga
 * tidak menerbitkan sesi baru, akun diblokir/dibuka lewat Admin API resmi. Dipanggil HANYA setelah fungsi database
 * mengizinkan perubahannya.
 */
async function setSignInBlock(userId: string, active: boolean) {
  const admin = createAdminClient();
  const ban = admin ? await admin.auth.admin.updateUserById(userId, { ban_duration: active ? "none" : "876000h" }) : null;

  if (!ban || ban.error) console.error("[pengguna] blokir masuk gagal:", ban?.error?.code ?? ban?.error?.status ?? "kunci admin belum diatur");

  return !!ban && !ban.error;
}

/** Rapat Rahasia (hanya ID) yang menghalangi penonaktifan, beserta calon pengganti yang layak. */
export async function responsibilityBlockersAction(userId: string): Promise<{ ok: true; blockers: { meetingId: string; candidateIds: string[] }[] } | { ok: false; error: string }> {
  const ctx = await adminContext();

  if (!ctx) return { ok: false, error: NOT_ALLOWED };
  if (!UUID_PATTERN.test(userId)) return { ok: false, error: "Data tidak valid." };

  const { data, error } = await ctx.supabase.rpc("admin_responsibility_blockers", { p_user: userId });

  // Sebelum migrasi penanggung jawab diterapkan fungsi itu belum ada: tidak ada yang menghalangi.
  if (error) return error.code === "PGRST202" || error.code === "42883" ? { ok: true, blockers: [] } : { ok: false, error: mapUserDbError(error) };

  return { ok: true, blockers: ((data ?? []) as { meeting_id: string; candidate_ids: string[] }[]).map((r) => ({ meetingId: r.meeting_id, candidateIds: r.candidate_ids })) };
}

/** Pemulihan: nonaktifkan dan alihkan sekaligus. Aturan ditegakkan admin_deactivate_with_replacement(). */
export async function deactivateWithReplacementAction(userId: string, replacements: { meetingId: string; userId: string }[]): Promise<ActionResult> {
  const ctx = await adminContext();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(userId) || !Array.isArray(replacements) || replacements.length > 500 || !replacements.every((r) => UUID_PATTERN.test(r?.meetingId ?? "") && UUID_PATTERN.test(r?.userId ?? ""))) return fail("Data tidak valid.");
  if (userId === ctx.selfId) return fail("Anda tidak dapat menonaktifkan akun sendiri.");

  const { error } = await rpcGated(ctx.supabase, "admin_deactivate_with_replacement", { p_user: userId, p_replacements: replacements.map((r) => ({ meeting_id: r.meetingId, user_id: r.userId })) });

  if (error) return fail(mapUserDbError(error));

  const blocked = await setSignInBlock(userId, false);

  await revoked(ctx, userId, "akun_dinonaktifkan");
  refresh();

  return blocked ? { ok: true } : fail("Akun dinonaktifkan dan tanggung jawab dialihkan, tetapi blokir di layanan masuk belum terpasang. Hubungi administrator.");
}

export async function updateUserProfileAction(userId: string, fullName: string, employeeNo: string): Promise<ActionResult> {
  const ctx = await adminContext();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(userId)) return fail("Data tidak valid.");

  const problem = validateUserProfile(fullName, employeeNo);

  if (problem) return fail(problem);

  const { error } = await rpcGated(ctx.supabase, "admin_update_user", {
    p_user: userId,
    p_full_name: normalizeName(fullName),
    p_employee_no: employeeNo.trim() || null,
  });

  if (error?.code === "YP403") return fail(error.message ?? "Perubahan ini perlu persetujuan pihak berwenang.");
  if (error) return fail(mapUserDbError(error));

  refresh();
  revalidatePath("/", "layout"); // nama di header bila yang diubah adalah akun yang sedang login

  return { ok: true };
}

export async function setUserAssignmentsAction(userId: string, items: AssignmentItem[]): Promise<ActionResult> {
  const ctx = await adminContext();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(userId)) return fail("Data tidak valid.");

  const problem = validateAssignmentItems(items);

  if (problem) return fail(problem);

  // Hanya dua field yang diteruskan (bukan objek mentah dari klien).
  const clean = items.map((item) => ({ org_node_id: item.org_node_id, position_id: item.position_id }));
  const { data: changed, error } = await rpcGated(ctx.supabase, "admin_set_user_assignments", { p_user: userId, p_items: clean });

  if (error) return fail(mapUserDbError(error));

  // Database mengakhiri sesi HANYA bila penugasan benar-benar berubah; audit mengikuti kenyataan itu.
  if (changed === true) await revoked(ctx, userId, "penugasan_diubah");
  refresh();

  return { ok: true };
}

/**
 * Hapus akun PERMANEN (tanpa perlu DBA). Pengamannya berlapis:
 *  - hanya Super Admin, dan tidak bisa menghapus akun sendiri;
 *  - konfirmasi (ketik email akun) diperiksa di SERVER terhadap data asli, bukan dipercaya dari klien;
 *  - pekerjaan yang masih berjalan harus diselesaikan atau diserahkan dulu; akun yang punya riwayat diarsipkan (login dan email
 *    dicabut, nama tetap pada riwayat), akun tanpa riwayat dihapus penuh;
 *  - penghapusan dicatat di audit log pada transaksi yang sama (gagal hapus = tidak ada catatan palsu).
 */
export async function deleteUserAction(userId: string, typedConfirmation: string): Promise<ActionResult> {
  const ctx = await adminContext();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(userId) || typeof typedConfirmation !== "string") return fail("Data tidak valid.");
  if (userId === ctx.selfId) return fail("Anda tidak dapat menghapus akun sendiri.");

  const { data, error: listError } = await ctx.supabase.rpc("admin_list_users");

  if (listError) return fail(mapUserDbError(listError));

  const user = ((data ?? []) as UserRow[]).find((row) => row.id === userId);

  if (!user) return fail("Pengguna tidak ditemukan.");

  if (!validateDeleteConfirmation(user.email || user.full_name, typedConfirmation)) {
    return fail("Konfirmasi tidak cocok. Ketik email akun persis seperti yang tertera.");
  }

  const { data: archived, error } = await rpcGated(ctx.supabase, "admin_delete_user", { p_user: userId });

  if (error) return { ok: false, error: mapUserDbError(error, "delete"), handover: error.code === "YP409" };

  // Akun arsip: blokir juga di layanan masuk (kata sandi dan email sudah dicabut di database).
  if (archived === true) await setSignInBlock(userId, false);
  refresh();

  return { ok: true, archived: archived === true };
}

/** Pekerjaan yang masih berjalan atas nama sebuah akun (jenis dan jumlah saja), untuk panduan sebelum menghapus. */
export async function openWorkAction(userId: string): Promise<{ ok: true; work: { kind: string; total: number }[] } | { ok: false }> {
  const ctx = await adminContext();

  if (!ctx || !UUID_PATTERN.test(userId)) return { ok: false };

  const { data, error } = await ctx.supabase.rpc("admin_account_open_work", { p_user: userId });

  return error ? { ok: false } : { ok: true, work: (data ?? []) as { kind: string; total: number }[] };
}

/** Minta akun yang akan dihapus menyelesaikan atau menyerahkan pekerjaannya (dikirim sebagai notifikasi). */
export async function askHandoverAction(userId: string): Promise<ActionResult> {
  const ctx = await adminContext();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(userId)) return fail("Data tidak valid.");

  const { error } = await ctx.supabase.rpc("admin_ask_handover", { p_user: userId });

  return error ? fail(mapUserDbError(error)) : { ok: true };
}

/**
 * Penugasan khusus Auditor (PRD §13 "Admin/auditor berwenang"; migrasi 20261223000000): membaca dan mengekspor Audit Log, hanya baca.
 * Bukan role: role kerja pengguna tidak berubah. Database memeriksa ulang (hanya Super Admin) dan mencatatnya di Audit Log.
 */
export async function setAuditorAction(userId: string, on: boolean): Promise<ActionResult> {
  const ctx = await adminContext();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(userId ?? "") || typeof on !== "boolean") return fail("Data tidak valid.");

  const { error } = await rpcGated(ctx.supabase, "admin_set_auditor", { p_user: userId, p_on: on });

  if (error) return fail(error.code === "PGRST202" || error.code === "42883" ? "Penugasan Auditor belum diaktifkan di lingkungan ini." : mapUserDbError(error));

  refresh();

  return { ok: true };
}

/**
 * Ponsel pengguna hilang: lepas verifikasi 2 langkahnya supaya bisa masuk dengan kata sandi lalu memasang ulang.
 * Hanya Super Admin Grup, bukan untuk akun sendiri, dan tercatat di audit log.
 */
export async function resetMfaAction(userId: string): Promise<ActionResult> {
  const session = await getSessionState();

  if (session.status !== "ok" || session.user.role !== "super_admin" || session.user.adminScope) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(userId) || userId === session.user.id) return fail("Data tidak valid.");

  const admin = createAdminClient();

  if (!admin) return fail("Kunci layanan belum diatur di server.");

  const listed = await admin.auth.admin.mfa.listFactors({ userId });

  if (listed.error) return fail("Verifikasi 2 langkah belum berhasil diperiksa. Coba lagi.");
  if (!listed.data.factors.length) return fail("Akun ini tidak memakai verifikasi 2 langkah.");

  // Dicatat dulu: pencatatan yang ditolak database (bukan Super Admin Grup) membatalkan pengaturan ulang.
  const logged = await (await createClient()).rpc("admin_log_mfa_reset", { p_user: userId });

  if (logged.error) return fail(NOT_ALLOWED);

  for (const factor of listed.data.factors) {
    const { error } = await admin.auth.admin.mfa.deleteFactor({ userId, id: factor.id });

    if (error) return fail("Verifikasi 2 langkah belum berhasil diatur ulang. Coba lagi.");
  }

  return { ok: true };
}
