"use server";

import { rpcGated } from "@/lib/admin-rpc";
import { revalidatePath } from "next/cache";

import type { SettingsResult } from "@/components/settings/workflow-settings";
import { getSessionState } from "@/lib/auth/session";
import { UUID_PATTERN } from "@/lib/org-validation";
import { attachmentLimitsInput, invalid, minuteTemplateInput, teamInput, teamMembersInput } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";
import type { CompletionRule } from "@/lib/workflow-settings";

/**
 * Pengaturan alur kerja Produksi. Setiap tulis diotorisasi (Super Admin) dan diaudit oleh fungsi database
 * (migrasi 20261210000000); pemeriksaan di sini hanya lapisan pertama.
 */

const fail = (error: string): SettingsResult => ({ ok: false, error });

async function save(fn: string, args: Record<string, unknown>): Promise<SettingsResult> {
  const session = await getSessionState();

  if (session.status !== "ok" || session.user.role !== "super_admin") return fail("Anda tidak berwenang melakukan ini.");

  const supabase = await createClient();
  const { error } = await rpcGated(supabase, fn, args);

  if (error) {
    if (error.code === "YP403") return fail(error.message ?? "Perubahan ini perlu persetujuan pihak berwenang.");
    // YP409: akun masih memegang pekerjaan berjalan (menjadi Super Admin); pesan database menyebut apa saja.
    if (error.code === "22023" || error.code === "P0002" || error.code === "23503" || error.code === "YP409") return fail(error.message ?? "Data tidak valid.");
    if (error.code === "23505") return fail("Jenis rapat dengan nama atau kode ini sudah ada.");
    if (error.code === "42501") return fail("Anda tidak berwenang melakukan ini.");

    console.error("[pengaturan] gagal menyimpan:", error.code ?? "tanpa kode");

    return fail("Pengaturan belum tersimpan. Coba lagi.");
  }

  revalidatePath("/organization");

  return { ok: true };
}

export async function saveMeetingTypeAction(type: { id: string | null; code: string; name: string; isActive: boolean; sortOrder: number }): Promise<SettingsResult> {
  if (type.id !== null && !UUID_PATTERN.test(type.id)) return fail("Data tidak valid.");

  return save("admin_save_meeting_type", { p_id: type.id, p_code: type.code, p_name: type.name, p_active: type.isActive, p_sort: type.sortOrder });
}

export async function saveReviewSlaAction(days: number): Promise<SettingsResult> {
  return save("admin_set_review_sla", { p_days: days });
}

export async function saveCompletionRuleAction(unitId: string, rule: CompletionRule): Promise<SettingsResult> {
  if (!UUID_PATTERN.test(unitId)) return fail("Data tidak valid.");

  return save("admin_set_completion_rule", { p_unit: unitId, p_rule: rule });
}

/** Batas lampiran (PRD §9, §15.2): ukuran maksimum dan jenis berkas yang diizinkan. */
export async function saveAttachmentLimitsAction(maxMb: number, types: string[]): Promise<SettingsResult> {
  if (invalid(attachmentLimitsInput.safeParse({ maxMb, types }))) return fail("Data tidak valid.");

  return save("admin_set_attachment_limits", { p_max_mb: maxMb, p_types: types.map((t) => t.trim().toLowerCase().replace(/^\./, "")).filter(Boolean) });
}

/** Template notulen per jenis rapat (FR-019): petunjuk dan kerangka pembahasan. */
export async function saveMinuteTemplateAction(typeId: string, hint: string, outline: string): Promise<SettingsResult> {
  if (invalid(minuteTemplateInput.safeParse({ typeId, hint, outline }))) return fail("Data tidak valid.");

  const template: Record<string, unknown> = {};

  if (hint.trim()) template.hint = hint.trim();
  if (outline.trim()) template.outline = { discussion: outline.replace(/\r\n/g, "\n") };

  return save("admin_set_minute_template", { p_type: typeId, p_template: template });
}

/** Tim/komite (PRD §6): simpan nama, deskripsi, status. Database memeriksa ulang (Super Admin) dan mengaudit. */
export async function saveTeamAction(team: { id: string | null; name: string; description: string; isActive: boolean }): Promise<SettingsResult> {
  if (invalid(teamInput.safeParse(team))) return fail("Nama tim 3–100 karakter; deskripsi maksimal 300 karakter.");

  return save("admin_save_team", { p_id: team.id, p_name: team.name.trim(), p_description: team.description.trim(), p_active: team.isActive });
}

/** Anggota tim: daftar lengkap pengganti (aktif, bukan Super Admin; diperiksa database). */
export async function setTeamMembersAction(teamId: string, userIds: string[]): Promise<SettingsResult> {
  if (invalid(teamMembersInput.safeParse({ teamId, userIds }))) return fail("Data tidak valid.");

  return save("admin_set_team_members", { p_team: teamId, p_users: userIds });
}

/** Jabatan per node organisasi (Tahap A): fungsi database memeriksa Super Admin, mengaudit, dan menolak penghapusan jabatan yang masih dipegang. */
export async function saveNodePositionAction(nodeId: string, positionId: string, role: string): Promise<SettingsResult> {
  if (!UUID_PATTERN.test(nodeId) || !UUID_PATTERN.test(positionId) || !["ceo", "direktur_unit", "manager", "kepala_divisi", "staff"].includes(role)) return fail("Data tidak valid.");

  return save("admin_save_node_position", { p_node: nodeId, p_position: positionId, p_role: role });
}

export async function removeNodePositionAction(nodeId: string, positionId: string): Promise<SettingsResult> {
  if (!UUID_PATTERN.test(nodeId) || !UUID_PATTERN.test(positionId)) return fail("Data tidak valid.");

  return save("admin_remove_node_position", { p_node: nodeId, p_position: positionId });
}

/** Selaraskan role semua akun dengan jabatannya (Tahap B1); fungsi database memeriksa Super Admin dan mengaudit setiap perubahan. */
export async function realignAccountRolesAction(): Promise<SettingsResult> {
  const result = await save("admin_realign_account_roles", {});

  if (result.ok) revalidatePath("/users");

  return result;
}

/** Batas umur sesi masuk (jam). Fungsi database memeriksa Super Admin dan mengaudit. */
export async function saveSessionMaxHoursAction(hours: number): Promise<SettingsResult> {
  if (!Number.isInteger(hours) || hours < 1 || hours > 72) return fail("Batas sesi harus 1-72 jam.");

  return save("admin_set_session_max_hours", { p_hours: hours });
}

/** Super Admin bertingkat (Tahap C). Fungsi database memeriksa wewenang dan cakupan; mencabut perlu persetujuan CEO (Tahap G). */
function mapAdminError(error: { code?: string; message?: string }): string {
  if (error.code === "YP403") return error.message || "Tindakan ini perlu persetujuan pihak berwenang. Lihat halaman Persetujuan Administrasi.";
  if (error.code === "42501") return "Anda tidak berwenang melakukan ini.";
  if (error.code === "22023" || error.code === "P0002" || error.code === "YP409") return error.message || "Data tidak valid.";

  console.error("[super-admin] gagal:", error.code ?? "tanpa kode");

  return "Belum berhasil. Coba lagi.";
}

async function adminCall(fn: string, args: Record<string, unknown>): Promise<SettingsResult> {
  const session = await getSessionState();

  if (session.status !== "ok" || session.user.role !== "super_admin") return fail("Anda tidak berwenang melakukan ini.");

  const supabase = await createClient();
  const { error } = await rpcGated(supabase, fn, args);

  if (error) return fail(mapAdminError(error));

  revalidatePath("/organization");
  revalidatePath("/users");

  return { ok: true };
}

export async function setNodeAdminAction(userId: string, nodeId: string): Promise<SettingsResult> {
  if (!UUID_PATTERN.test(userId) || !UUID_PATTERN.test(nodeId)) return fail("Data tidak valid.");

  return adminCall("admin_set_node_admin", { p_user: userId, p_node: nodeId });
}

export async function removeNodeAdminAction(userId: string): Promise<SettingsResult> {
  if (!UUID_PATTERN.test(userId)) return fail("Data tidak valid.");

  return adminCall("admin_remove_node_admin", { p_user: userId });
}

export async function setAdminDepthAction(unitId: string, depth: "unit" | "divisi"): Promise<SettingsResult> {
  if (!UUID_PATTERN.test(unitId) || (depth !== "unit" && depth !== "divisi")) return fail("Data tidak valid.");

  return adminCall("admin_set_unit_admin_depth", { p_unit: unitId, p_depth: depth });
}
