"use server";

import { rpcGated } from "@/lib/admin-rpc";
import { revalidatePath } from "next/cache";

import { getSessionState } from "@/lib/auth/session";
import { UUID_PATTERN } from "@/lib/org-validation";
import { createClient } from "@/lib/supabase/server";

/**
 * Koordinasi rapat tanpa penanggung jawab utama (migrasi 20261230000000). Hanya Super Admin; database memeriksa ulang dan hanya
 * mengizinkannya selama rapat itu memang tidak punya penanggung jawab utama yang layak. Tidak pernah membuka isi rapat.
 */
type Result = { ok: true } | { ok: false; error: string };

const fail = (error: string): Result => ({ ok: false, error });

async function run(fn: string, meetingId: string, userId: string, note: string, extra: Record<string, unknown> = {}): Promise<Result> {
  const session = await getSessionState();

  if (session.status !== "ok" || session.user.role !== "super_admin") return fail("Anda tidak berwenang melakukan ini.");
  if (!UUID_PATTERN.test(meetingId) || !UUID_PATTERN.test(userId)) return fail("Data tidak valid.");
  if (note.trim().length < 5 || note.trim().length > 300) return fail("Catatan koordinasi wajib diisi (5 sampai 300 karakter).");

  const { error } = await rpcGated(await createClient(), fn, { p_meeting: meetingId, p_user: userId, p_note: note.trim(), ...extra });

  if (error) return fail(["22023", "P0002", "42501", "YP403"].includes(error.code ?? "") ? (error.message ?? "Belum tersimpan.") : "Belum tersimpan. Coba lagi.");

  revalidatePath("/users/coordination");

  return { ok: true };
}

/** Batas hari "tidak aktif" (1-90). Database memeriksa ulang wewenang dan nilainya. */
export async function saveIdleDaysAction(days: number): Promise<Result> {
  const session = await getSessionState();

  if (session.status !== "ok" || session.user.role !== "super_admin") return fail("Anda tidak berwenang melakukan ini.");
  if (!Number.isInteger(days) || days < 1 || days > 90) return fail("Batas harus 1 sampai 90 hari.");

  const { error } = await (await createClient()).rpc("admin_set_primary_idle_days", { p_days: days });

  if (error) return fail("Belum tersimpan. Coba lagi.");

  revalidatePath("/users/coordination");

  return { ok: true };
}

export async function coordinatePrimaryAction(meetingId: string, userId: string, note: string): Promise<Result> {
  return run("admin_set_meeting_primary", meetingId, userId, note);
}

export async function coordinateAccessAction(meetingId: string, userId: string, note: string, canEdit: boolean): Promise<Result> {
  return run("admin_grant_meeting_access", meetingId, userId, note, { p_can_edit: canEdit === true });
}
