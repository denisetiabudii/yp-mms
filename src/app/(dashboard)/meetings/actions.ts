"use server";

import { revalidatePath } from "next/cache";

import { getSessionState } from "@/lib/auth/session";
import { mapMeetingDbError, toCreateArgs, toRosterArgs, toSaveArgs, validateMeetingWrite, validateRosterWrite, type MeetingWrite, type RosterWriteRow } from "@/lib/meeting-data/write";
import { APPROVAL_CODE, CHANGE_ASKED } from "@/lib/meeting-data/approval";
import { UUID_PATTERN } from "@/lib/org-validation";
import { createClient } from "@/lib/supabase/server";
import { scheduleDispatch } from "@/lib/integrations/dispatch";

/**
 * Server Action produksi untuk menulis rapat ke database (PostgreSQL via fungsi `meeting_*`).
 *
 * Aturan:
 *  - Aksi adalah endpoint publik: sesi diperiksa di sini, tetapi IDENTITAS dan HAK AKSES yang sebenarnya ditegakkan fungsi
 *    database dari auth.uid(); tidak ada ID pengguna, nama, atau peran pelaku yang diterima dari klien.
 *  - Mode Demo tidak memakai berkas ini dan berkas ini tidak mengimpor apa pun dari Mode Demo.
 *  - Bergantung pada migrasi 20261116000000, 20261117000000, dan 20261120000000. Selama belum diterapkan, aksi terkait
 *    mengembalikan galat "belum diaktifkan"; tidak pernah berpura-pura berhasil.
 */

export type MeetingActionResult<T = void> = ({ ok: true } & (T extends void ? object : { data: T })) | { ok: false; error: string };

const fail = (error: string) => ({ ok: false as const, error });
const NOT_ALLOWED = "Anda tidak berwenang melakukan ini.";

async function context() {
  const session = await getSessionState();

  if (session.status !== "ok") return null;

  return { supabase: await createClient() };
}

/**
 * Selama migrasi 20261121000000 belum diterapkan, fungsi rapat melaporkan versi usang dengan 40001, yang diulang sendiri
 * oleh PostgREST sampai batas waktu gateway. Karena itu versi diperiksa lebih dulu (dibatasi RLS). Ini bukan pengaman:
 * fungsi database tetap menolak versi lama, termasuk bila perubahan terjadi di antara pemeriksaan ini dan penyimpanan.
 * Setelah migrasi diterapkan, penolakan itu datang sebagai YP001 yang tidak diulang.
 */
async function isStale(supabase: Awaited<ReturnType<typeof createClient>>, meetingId: string, expectedVersion: number) {
  const { data } = await supabase.from("meetings").select("row_version").eq("id", meetingId).maybeSingle();

  // Tidak terbaca (tidak ada atau tidak boleh dilihat): biarkan fungsi database yang memutuskan.
  return !!data && data.row_version !== expectedVersion;
}

const STALE = mapMeetingDbError({ code: "YP001" });

type Ctx = NonNullable<Awaited<ReturnType<typeof context>>>;

/**
 * Penanggung jawab biasa dan moderator tidak mengubah langsung: database menolak dengan YP003, dan perubahannya diajukan sebagai permintaan
 * untuk penanggung jawab utama (migrasi 20270301000000). Hasilnya bukan kegagalan; teksnya dikenali tampilan sebagai "menunggu persetujuan".
 */
async function askApproval(ctx: Ctx, meetingId: string, action: string, args: Record<string, unknown>) {
  const { error } = await ctx.supabase.rpc("meeting_change_request", { p_meeting: meetingId, p_action: action, p_args: args });

  if (error) return fail(error.code === "PGRST202" || error.code === "42883" ? "Persetujuan perubahan belum diaktifkan di lingkungan ini." : mapMeetingDbError(error));

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return fail(CHANGE_ASKED);
}

/** Argumen `p_*` fungsi database menjadi kunci permintaan tanpa awalan dan tanpa rapat/versi. */
const asArgs = (rpcArgs: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(rpcArgs).filter(([k]) => !["p_meeting", "p_expected_version"].includes(k)).map(([k, v]) => [k.replace(/^p_/, ""), v]));

function refresh() {
  // Salinan notifikasi ke e-mail/WhatsApp dikirim setelah respons (PRD §16), hanya bila dikonfigurasi.
  void scheduleDispatch();
  revalidatePath("/meetings");
  revalidatePath("/calendar");
  revalidatePath("/participants");
}

/** `requestId`: dibuat klien SATU KALI per pengiriman formulir agar klik ganda tidak membuat dua rapat. */
export async function createMeetingAction(requestId: string, input: MeetingWrite): Promise<MeetingActionResult<{ meetingId: string }>> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(requestId ?? "")) return fail("Data tidak valid.");

  const invalid = validateMeetingWrite(input);

  if (invalid) return fail(invalid);

  const { data, error } = await ctx.supabase.rpc("meeting_create", toCreateArgs(requestId, input));

  if (error) return fail(mapMeetingDbError(error));

  refresh();

  return { ok: true, data: { meetingId: String(data) } };
}

export async function updateMeetingAction(meetingId: string, expectedVersion: number, reason: string | null, input: MeetingWrite): Promise<MeetingActionResult<{ version: number }>> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !Number.isInteger(expectedVersion) || expectedVersion < 1) return fail("Data tidak valid.");

  const invalid = validateMeetingWrite(input);

  if (invalid) return fail(invalid);

  if (await isStale(ctx.supabase, meetingId, expectedVersion)) return fail(STALE);

  // Data rapat, peserta, dan agenda disimpan dalam satu transaksi database.
  const saveArgs = toSaveArgs(meetingId, expectedVersion, reason, input);
  const { data, error } = await ctx.supabase.rpc("meeting_save", saveArgs);

  if (error?.code === APPROVAL_CODE) return askApproval(ctx, meetingId, "ubah_rapat", { ...asArgs(saveArgs), base_version: expectedVersion });
  if (error) return fail(mapMeetingDbError(error));

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true, data: { version: Number(data) } };
}

export async function cancelMeetingAction(meetingId: string, expectedVersion: number, reason: string): Promise<MeetingActionResult> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !Number.isInteger(expectedVersion) || expectedVersion < 1) return fail("Data tidak valid.");
  if ((reason ?? "").trim().length < 5) return fail("Alasan pembatalan wajib diisi (minimal 5 karakter).");

  if (await isStale(ctx.supabase, meetingId, expectedVersion)) return fail(STALE);

  const { error } = await ctx.supabase.rpc("meeting_cancel", { p_meeting: meetingId, p_expected_version: expectedVersion, p_reason: reason.trim() });

  if (error) return fail(mapMeetingDbError(error));

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true };
}

/** Mulai atau selesaikan rapat (`meeting_advance`, migrasi 20261122000000). Hak akses dan urutan status ditegakkan database. */
export async function advanceMeetingAction(meetingId: string, expectedVersion: number, to: "berlangsung" | "selesai"): Promise<MeetingActionResult<{ version: number }>> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !Number.isInteger(expectedVersion) || expectedVersion < 1 || (to !== "berlangsung" && to !== "selesai")) return fail("Data tidak valid.");

  const { data, error } = await ctx.supabase.rpc("meeting_advance", { p_meeting: meetingId, p_expected_version: expectedVersion, p_to: to });

  if (error?.code === APPROVAL_CODE) return askApproval(ctx, meetingId, "ubah_status", { to });
  if (error) {
    // Fungsi belum ada = migrasi belum diterapkan; modul rapat lainnya tetap berjalan.
    return fail(error.code === "PGRST202" || error.code === "42883" ? "Mulai dan selesaikan rapat belum diaktifkan di lingkungan ini." : mapMeetingDbError(error));
  }

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true, data: { version: Number(data) } };
}

/** Tetapkan atau ganti notulis (`meeting_set_notetaker`, migrasi 20261123000000). Berlaku juga setelah rapat dimulai. */
export async function setNotetakerAction(meetingId: string, expectedVersion: number, notetakerId: string): Promise<MeetingActionResult<{ version: number }>> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !Number.isInteger(expectedVersion) || expectedVersion < 1 || !UUID_PATTERN.test(notetakerId ?? "")) return fail("Data tidak valid.");

  const { data, error } = await ctx.supabase.rpc("meeting_set_notetaker", { p_meeting: meetingId, p_expected_version: expectedVersion, p_notetaker: notetakerId });

  if (error?.code === APPROVAL_CODE) return askApproval(ctx, meetingId, "tetapkan_notulis", { user: notetakerId });
  if (error) {
    return fail(error.code === "PGRST202" || error.code === "42883" ? "Penetapan notulis belum diaktifkan di lingkungan ini." : mapMeetingDbError(error));
  }

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true, data: { version: Number(data) } };
}

/** Ganti pimpinan rapat Rahasia yang tercatat tidak hadir (`meeting_replace_absent_leader`, migrasi 20270220000000). */
export async function replaceAbsentLeaderAction(meetingId: string, expectedVersion: number, leaderId: string): Promise<MeetingActionResult<{ version: number }>> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !Number.isInteger(expectedVersion) || expectedVersion < 1 || !UUID_PATTERN.test(leaderId ?? "")) return fail("Data tidak valid.");

  const { data, error } = await ctx.supabase.rpc("meeting_replace_absent_leader", { p_meeting: meetingId, p_expected_version: expectedVersion, p_leader: leaderId });

  if (error?.code === APPROVAL_CODE) return askApproval(ctx, meetingId, "ganti_pimpinan", { user: leaderId });
  if (error) {
    return fail(error.code === "PGRST202" || error.code === "42883" ? "Penggantian pimpinan belum diaktifkan di lingkungan ini." : mapMeetingDbError(error));
  }

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true, data: { version: Number(data) } };
}

/** Validasi kehadiran oleh penanggung jawab rapat (`meeting_confirm_attendance`, migrasi 20270224000000). `userId` kosong = semua yang menunggu. */
export async function confirmAttendanceAction(meetingId: string, userId: string | null): Promise<MeetingActionResult<{ count: number }>> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || (userId !== null && !UUID_PATTERN.test(userId ?? ""))) return fail("Data tidak valid.");

  const { data, error } = await ctx.supabase.rpc("meeting_confirm_attendance", { p_meeting: meetingId, ...(userId ? { p_user: userId } : {}) });

  if (error?.code === APPROVAL_CODE) return askApproval(ctx, meetingId, "validasi_kehadiran", { user: userId });
  if (error) {
    return fail(error.code === "PGRST202" || error.code === "42883" ? "Validasi kehadiran belum diaktifkan di lingkungan ini." : mapMeetingDbError(error));
  }

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true, data: { count: Number(data) } };
}

/** Kunci rapat oleh penanggung jawab utama (`meeting_lock`, migrasi 20270228000000). Tidak ada aksi untuk membukanya. */
export async function lockMeetingAction(meetingId: string, expectedVersion: number): Promise<MeetingActionResult<{ version: number }>> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !Number.isInteger(expectedVersion) || expectedVersion < 1) return fail("Data tidak valid.");

  const { data, error } = await ctx.supabase.rpc("meeting_lock", { p_meeting: meetingId, p_expected_version: expectedVersion });

  if (error) {
    return fail(error.code === "PGRST202" || error.code === "42883" ? "Penguncian rapat belum diaktifkan di lingkungan ini." : mapMeetingDbError(error));
  }

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true, data: { version: Number(data) } };
}

const ACCESS_OFF = "Izin akses belum diaktifkan di lingkungan ini.";

/** Beri izin akses eksplisit (`meeting_grant_access`, migrasi 20261126000000). Satu-satunya jalur selain keterlibatan untuk Rahasia. */
export async function grantAccessAction(meetingId: string, userId: string, note: string, canEdit = false): Promise<MeetingActionResult> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !UUID_PATTERN.test(userId ?? "") || typeof note !== "string" || note.length > 300) return fail("Data tidak valid.");

  // p_can_edit hanya dikirim bila diminta, sehingga memberi akses baca tetap berjalan sebelum migrasi 20261228000000.
  const { error } = await ctx.supabase.rpc("meeting_grant_access", { p_meeting: meetingId, p_user: userId, p_note: note.trim() || null, ...(canEdit ? { p_can_edit: true } : {}) });

  if (error?.code === APPROVAL_CODE) return askApproval(ctx, meetingId, "beri_akses", { user: userId, note: note.trim() || null, can_edit: canEdit });
  if (error) return fail(error.code === "PGRST202" || error.code === "42883" ? ACCESS_OFF : mapMeetingDbError(error));

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true };
}

export async function revokeAccessAction(meetingId: string, userId: string): Promise<MeetingActionResult> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !UUID_PATTERN.test(userId ?? "")) return fail("Data tidak valid.");

  const { error } = await ctx.supabase.rpc("meeting_revoke_access", { p_meeting: meetingId, p_user: userId });

  if (error?.code === APPROVAL_CODE) return askApproval(ctx, meetingId, "cabut_akses", { user: userId });
  if (error) return fail(error.code === "PGRST202" || error.code === "42883" ? ACCESS_OFF : mapMeetingDbError(error));

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true };
}

export async function setRosterAction(meetingId: string, expectedVersion: number, rows: RosterWriteRow[]): Promise<MeetingActionResult<{ version: number }>> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !Number.isInteger(expectedVersion) || expectedVersion < 1) return fail("Data tidak valid.");

  const invalid = validateRosterWrite(rows);

  if (invalid) return fail(invalid);

  if (await isStale(ctx.supabase, meetingId, expectedVersion)) return fail(STALE);

  const rosterArgs = toRosterArgs(meetingId, expectedVersion, rows);
  const { data, error } = await ctx.supabase.rpc("meeting_save_roster", rosterArgs);

  if (error?.code === APPROVAL_CODE) return askApproval(ctx, meetingId, "daftar_peserta", { rows: rosterArgs.p_rows, base_version: expectedVersion });
  if (error) return fail(mapMeetingDbError(error));

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true, data: { version: Number(data) } };
}

export async function setAttendanceAction(meetingId: string, userId: string, status: string, note?: string): Promise<MeetingActionResult> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !UUID_PATTERN.test(userId ?? "") || typeof status !== "string" || status.length < 1 || status.length > 40) return fail("Data tidak valid.");
  if (note !== undefined && (typeof note !== "string" || note.length > 500)) return fail("Catatan ketidakhadiran maksimal 500 karakter.");

  const { error } = await ctx.supabase.rpc("meeting_set_attendance", { p_meeting: meetingId, p_user: userId, p_status: status, ...(note === undefined ? {} : { p_note: note }) });

  if (error?.code === APPROVAL_CODE) return askApproval(ctx, meetingId, "atur_kehadiran", { user: userId, status, note: note ?? null });
  if (error) return fail(mapMeetingDbError(error));

  refresh();

  return { ok: true };
}

/** Keputusan penanggung jawab utama atas permintaan (`meeting_change_decide`). Hasil: dilaksanakan, ditolak, atau kedaluwarsa. */
export async function decideChangeAction(meetingId: string, requestId: string, approve: boolean, note: string): Promise<MeetingActionResult<{ outcome: string }>> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !UUID_PATTERN.test(requestId ?? "") || typeof approve !== "boolean" || typeof note !== "string" || note.length > 500) return fail("Data tidak valid.");

  const { data, error } = await ctx.supabase.rpc("meeting_change_decide", { p_id: requestId, p_approve: approve, p_note: note.trim() || null });

  if (error) return fail(error.code === "PGRST202" || error.code === "42883" ? "Persetujuan perubahan belum diaktifkan di lingkungan ini." : mapMeetingDbError(error));

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true, data: { outcome: String(data) } };
}

/** Pengaju membatalkan permintaannya yang masih menunggu (`meeting_change_cancel`). */
export async function cancelChangeAction(meetingId: string, requestId: string): Promise<MeetingActionResult> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (!UUID_PATTERN.test(meetingId ?? "") || !UUID_PATTERN.test(requestId ?? "")) return fail("Data tidak valid.");

  const { error } = await ctx.supabase.rpc("meeting_change_cancel", { p_id: requestId });

  if (error) return fail(mapMeetingDbError(error));

  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true };
}

const MANAGERS_OFF = "Penanggung jawab rapat belum diaktifkan di lingkungan ini.";

/** Penanggung jawab rapat (migrasi 20261129000000). Wewenang dan aturan ditegakkan fungsi database. */
export async function addManagerAction(meetingId: string, userId: string): Promise<MeetingActionResult> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (![meetingId, userId].every((id) => UUID_PATTERN.test(id ?? ""))) return fail("Data tidak valid.");

  const { error } = await ctx.supabase.rpc("meeting_add_manager", { p_meeting: meetingId, p_user: userId });

  if (error) return fail(error.code === "PGRST202" || error.code === "42883" ? MANAGERS_OFF : mapMeetingDbError(error));

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true };
}

export async function removeManagerAction(meetingId: string, userId: string): Promise<MeetingActionResult> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (![meetingId, userId].every((id) => UUID_PATTERN.test(id ?? ""))) return fail("Data tidak valid.");

  const { error } = await ctx.supabase.rpc("meeting_remove_manager", { p_meeting: meetingId, p_user: userId });

  if (error) return fail(error.code === "PGRST202" || error.code === "42883" ? MANAGERS_OFF : mapMeetingDbError(error));

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true };
}

/** Alihkan penanggung jawab utama (hanya yang utama; database memeriksa ulang). */
export async function setPrimaryAction(meetingId: string, userId: string): Promise<MeetingActionResult> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (![meetingId, userId].every((id) => UUID_PATTERN.test(id ?? ""))) return fail("Data tidak valid.");

  const { error } = await ctx.supabase.rpc("meeting_set_primary", { p_meeting: meetingId, p_user: userId });

  if (error) return fail(error.code === "PGRST202" || error.code === "42883" ? MANAGERS_OFF : mapMeetingDbError(error));

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true };
}

export async function transferManagerAction(meetingId: string, fromId: string, toId: string): Promise<MeetingActionResult> {
  const ctx = await context();

  if (!ctx) return fail(NOT_ALLOWED);
  if (![meetingId, fromId, toId].every((id) => UUID_PATTERN.test(id ?? ""))) return fail("Data tidak valid.");

  const { error } = await ctx.supabase.rpc("meeting_transfer_manager", { p_meeting: meetingId, p_from: fromId, p_to: toId });

  if (error) return fail(error.code === "PGRST202" || error.code === "42883" ? MANAGERS_OFF : mapMeetingDbError(error));

  refresh();
  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true };
}
