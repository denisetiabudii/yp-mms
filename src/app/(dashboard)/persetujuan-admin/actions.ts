"use server";

import { createClient as createStatelessClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";

import type { GrantInput } from "@/components/settings/admin-grant-settings";
import type { SettingsResult } from "@/components/settings/workflow-settings";
import { inviteUserAction } from "@/app/(dashboard)/users/invite/actions";
import { deleteUserAction, setUserActiveAction, setUserAssignmentsAction } from "@/app/(dashboard)/users/actions";
import { APPROVAL_ACTIONS } from "@/lib/admin-approval";
import { PROPOSAL_KINDS, type ProposalInput } from "@/lib/unit-proposals";
import { normalizeEmail, validateInviteFields, type AssignmentItem } from "@/lib/users-db";
import { GRANT_CATEGORIES, GRANT_DURATIONS } from "@/lib/admin-grants";
import { getSessionState } from "@/lib/auth/session";
import { UUID_PATTERN, normalizeName } from "@/lib/org-validation";
import { allowRequest } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

const fail = (error: string): SettingsResult => ({ ok: false, error });

function mapError(error: { code?: string; message?: string }): string {
  if (error.code === "42501") return "Anda tidak berwenang melakukan ini.";
  if (error.code === "23505") return "Permintaan serupa untuk akun ini masih menunggu keputusan.";
  if (error.code === "P0002") return "Permintaan tidak ditemukan, sudah diputuskan, atau sudah dilaksanakan.";
  if (error.code === "YP401") return "Verifikasi kata sandi Anda diperlukan.";
  if (error.code === "22023") return error.message || "Data tidak valid.";

  console.error("[persetujuan] gagal:", error.code ?? "tanpa kode");

  return "Permintaan belum berhasil. Coba lagi.";
}

/** CEO memberi izin di muka kepada Super Admin (fungsi database memeriksa bahwa pemanggil adalah CEO aktif). */
export async function createGrantAction(input: GrantInput): Promise<SettingsResult> {
  const categories = Array.isArray(input?.categories) ? input.categories.filter((c) => GRANT_CATEGORIES.some((g) => g.value === c)) : [];

  if (!UUID_PATTERN.test(input?.granteeId ?? "") || (input.nodeId && !UUID_PATTERN.test(input.nodeId)) || categories.length === 0 || !GRANT_DURATIONS.some((d) => d.hours === input.hours) || typeof input.note !== "string") {
    return fail("Data tidak valid.");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_create_grant", {
    p_grantee: input.granteeId, p_categories: categories, p_node: input.nodeId || null, p_include_children: input.includeChildren === true, p_hours: input.hours, p_note: input.note.slice(0, 300),
  });

  if (error) return fail(mapError(error));

  revalidatePath("/persetujuan-admin");

  return { ok: true };
}

export async function revokeGrantAction(id: string): Promise<SettingsResult> {
  if (!UUID_PATTERN.test(id)) return fail("Data tidak valid.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_revoke_grant", { p_id: id });

  if (error) return fail(mapError(error));

  revalidatePath("/persetujuan-admin");

  return { ok: true };
}

/** Super Admin mengajukan persetujuan untuk tindakan terhadap Super Admin lain (fungsi database memeriksa wewenang dan cakupan). */
export async function requestApprovalAction(action: string, targetId: string, reason: string): Promise<SettingsResult> {
  const session = await getSessionState();

  if (session.status !== "ok" || session.user.role !== "super_admin") return fail("Anda tidak berwenang melakukan ini.");
  if (!APPROVAL_ACTIONS.some((a) => a.value === action) || !UUID_PATTERN.test(targetId)) return fail("Data tidak valid.");
  if (reason.trim().length < 5 || reason.trim().length > 300) return fail("Alasan harus 5–300 karakter.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_request_approval", { p_action: action, p_args: { user: targetId }, p_reason: reason });

  if (error) return fail(mapError(error));

  revalidatePath("/persetujuan-admin");

  return { ok: true };
}

/**
 * Penyetuju memutuskan permintaan. Kata sandi penyetuju SENDIRI diverifikasi di server lewat klien tanpa penyimpanan sesi (tidak membuat sesi
 * masuk baru di peramban), lalu server mencatat verifikasi itu di database dengan kunci rahasia; fungsi keputusan hanya sah bila verifikasi baru.
 * Kata sandi tidak disimpan, dicatat, atau dikirim ke tempat lain.
 */
export async function decideApprovalAction(id: string, approve: boolean, password: string, note?: string): Promise<SettingsResult> {
  return decideApprovalsAction([id], approve, password, note);
}

/** Sama untuk beberapa permintaan sekaligus: satu verifikasi kata sandi, semua atau tidak sama sekali. */
export async function decideApprovalsAction(ids: string[], approve: boolean, password: string, note?: string): Promise<SettingsResult> {
  const session = await getSessionState();
  const reason = typeof note === "string" ? note.trim() : "";

  if (session.status !== "ok") return fail("Sesi Anda berakhir. Masuk lagi.");
  if (!approve && (reason.length < 5 || reason.length > 1000)) return fail("Tulis alasan penolakan (minimal 5 karakter).");
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 50 || !ids.every((id) => UUID_PATTERN.test(id)) || typeof password !== "string" || password.length < 1 || password.length > 200) return fail("Data tidak valid.");
  if (!allowRequest(`approval-pw:${session.user.id}`, 5, 10 * 60_000)) return fail("Terlalu banyak percobaan. Tunggu beberapa menit.");

  const { url, key } = getSupabaseEnv();
  const stateless = createStatelessClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { error: authError } = await stateless.auth.signInWithPassword({ email: session.user.email, password });

  if (authError) return fail("Kata sandi salah.");

  await stateless.auth.signOut({ scope: "local" }).catch(() => undefined);

  const admin = createAdminClient();

  if (!admin) return fail("Fitur ini belum aktif: kunci server Supabase belum diatur (SUPABASE_SECRET_KEY).");

  const { error: reauthError } = await admin.rpc("approval_record_reauth", { p_user: session.user.id });

  if (reauthError) return fail(mapError(reauthError));

  const supabase = await createClient();
  const { error } = ids.length === 1
    ? await supabase.rpc("admin_decide_approval", { p_id: ids[0], p_approve: approve, p_note: approve ? null : reason })
    : await supabase.rpc("admin_decide_approvals", { p_ids: ids, p_approve: approve, p_note: approve ? null : reason });

  if (error) return fail(mapError(error));

  revalidatePath("/persetujuan-admin", "layout");

  return { ok: true };
}

/** Pimpinan unit mengirim satu atau beberapa usulan ke CEO (fungsi database memeriksa wewenang per unit dan isinya). */
export async function submitProposalsAction(items: ProposalInput[]): Promise<SettingsResult> {
  const session = await getSessionState();

  if (session.status !== "ok") return fail("Sesi Anda berakhir. Masuk lagi.");
  if (!Array.isArray(items) || items.length < 1 || items.length > 10 || !items.every((i) => PROPOSAL_KINDS.some((k) => k.value === i?.kind) && UUID_PATTERN.test(i.node) && typeof i.reason === "string")) {
    return fail("Data tidak valid.");
  }

  // Undangan diperiksa dengan aturan yang sama seperti saat dilaksanakan; nama dinormalkan agar persetujuan cocok persis.
  for (const i of items.filter((x) => x.kind === "undang")) {
    const problems = validateInviteFields({ fullName: String(i.name), email: String(i.email), employeeNo: "", role: "staff", items: [{ org_node_id: i.node, position_id: i.position }] });
    const first = Object.values(problems)[0];

    if (first) return fail(first);
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("unit_propose", {
    p_items: items.map((i) => ({ kind: i.kind, node: i.node, position: UUID_PATTERN.test(i.position) ? i.position : null, user: UUID_PATTERN.test(i.user) ? i.user : null, email: normalizeEmail(String(i.email)).slice(0, 200), name: normalizeName(String(i.name)).slice(0, 100), reason: i.reason.slice(0, 300) })),
  });

  if (error) return fail(error.code === "42501" ? error.message : mapError(error));

  revalidatePath("/persetujuan-admin");

  return { ok: true };
}

type Plan = { action: string; user: string | null; name: string; email: string; items: AssignmentItem[] };

/**
 * Super Admin melaksanakan usulan yang sudah disetujui CEO, memakai aksi yang sama dengan halaman Pengguna (pemeriksaan wewenang, email undangan,
 * dan blokir masuk ikut berlaku). Database memakai persetujuan CEO saat perubahan dijalankan.
 */
export async function executeApprovalAction(id: string): Promise<SettingsResult> {
  const session = await getSessionState();

  if (session.status !== "ok" || session.user.role !== "super_admin") return fail("Anda tidak berwenang melakukan ini.");
  if (!UUID_PATTERN.test(id)) return fail("Data tidak valid.");

  const supabase = await createClient();
  const prepared = await supabase.rpc("admin_prepare_execution", { p_id: id });

  if (prepared.error) return fail(mapError(prepared.error));

  const plan = prepared.data as Plan;
  let result: { ok: boolean; error?: string } = { ok: false, error: "Jenis usulan ini belum dapat dilaksanakan otomatis." };

  if (plan.action === "ubah_penugasan" && plan.user) result = await setUserAssignmentsAction(plan.user, plan.items);
  else if ((plan.action === "nonaktifkan_akun" || plan.action === "aktifkan_akun") && plan.user) result = await setUserActiveAction(plan.user, plan.action === "aktifkan_akun");
  else if (plan.action === "undang_akun") result = await inviteUserAction({ fullName: plan.name, email: plan.email, employeeNo: "", role: "staff", items: plan.items });
  else if (plan.action === "hapus_akun" && plan.user) {
    const users = await supabase.rpc("admin_list_users");
    const user = ((users.data ?? []) as { id: string; email: string | null; full_name: string }[]).find((u) => u.id === plan.user);

    result = user ? await deleteUserAction(plan.user, user.email || user.full_name) : { ok: false, error: "Akun sudah tidak ada." };
  }

  if (!result.ok) return fail(result.error ?? "Belum berhasil.");

  // Bila keadaannya sudah sesuai (tidak ada perubahan), persetujuan belum terpakai: tandai selesai.
  await supabase.rpc("admin_close_execution", { p_id: id });
  revalidatePath("/persetujuan-admin", "layout");

  return { ok: true };
}

/** CEO menunjuk atau mencabut wakil penyetuju (fungsi database memeriksa bahwa pemanggil adalah CEO aktif). */
export async function setApprovalDelegateAction(userId: string, on: boolean): Promise<SettingsResult> {
  if (!UUID_PATTERN.test(userId) || typeof on !== "boolean") return fail("Data tidak valid.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_approval_delegate", { p_user: userId, p_on: on });

  if (error) return fail(mapError(error));

  revalidatePath("/persetujuan-admin");

  return { ok: true };
}

/** Direktur/Mudir unit (atau CEO) menunjuk atau mencabut wakil penyetuju sebuah unit (fungsi database memeriksa wewenang dan kelayakan). */
export async function setUnitApproverAction(unitId: string, userId: string, on: boolean): Promise<SettingsResult> {
  if (!UUID_PATTERN.test(unitId) || !UUID_PATTERN.test(userId) || typeof on !== "boolean") return fail("Data tidak valid.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_unit_approver", { p_unit: unitId, p_user: userId, p_on: on });

  if (error) return fail(mapError(error));

  revalidatePath("/persetujuan-admin");

  return { ok: true };
}
