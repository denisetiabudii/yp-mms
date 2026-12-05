"use server";

import { revalidatePath } from "next/cache";

import { getSessionState } from "@/lib/auth/session";
import { mapMinuteDbError, type MinuteContent } from "@/lib/minute-data/model";
import { UUID_PATTERN } from "@/lib/org-validation";
import { createClient } from "@/lib/supabase/server";

/**
 * Simpan draf notulen (`minute_save_draft`, migrasi 20261125000000). Identitas dan hak (notulis yang sedang ditugaskan)
 * ditegakkan database dari auth.uid(); versi yang diharapkan mencegah menimpa simpanan yang lebih baru.
 */
export async function saveMinuteDraftAction(meetingId: string, expectedVersion: number, content: MinuteContent): Promise<{ ok: true; version: number } | { ok: false; error: string }> {
  const session = await getSessionState();

  if (session.status !== "ok") return { ok: false, error: "Anda tidak berwenang melakukan ini." };
  if (!UUID_PATTERN.test(meetingId ?? "") || !Number.isInteger(expectedVersion) || expectedVersion < 0 || !content || typeof content !== "object") {
    return { ok: false, error: "Data tidak valid." };
  }

  const { data, error } = await (await createClient()).rpc("minute_save_draft", { p_meeting: meetingId, p_expected_version: expectedVersion, p_content: content });

  if (error) return { ok: false, error: mapMinuteDbError(error) };

  revalidatePath("/minutes");
  revalidatePath(`/minutes/${meetingId}`);
  revalidatePath(`/meetings/${meetingId}`);
  revalidatePath("/meetings");

  return { ok: true, version: Number(data) };
}

/** Alur pengajuan dan persetujuan (migrasi 20261201000000). Hak (notulis, pimpinan) ditegakkan database. */
async function callWorkflow(meetingId: string, expectedVersion: number, fn: string, args: Record<string, unknown>): Promise<{ ok: true; value: number } | { ok: false; error: string }> {
  const session = await getSessionState();

  if (session.status !== "ok") return { ok: false, error: "Anda tidak berwenang melakukan ini." };
  if (!UUID_PATTERN.test(meetingId ?? "") || !Number.isInteger(expectedVersion) || expectedVersion < 0) return { ok: false, error: "Data tidak valid." };

  const { data, error } = await (await createClient()).rpc(fn, { p_meeting: meetingId, p_expected_version: expectedVersion, ...args });

  if (error) return { ok: false, error: mapMinuteDbError(error) };

  revalidatePath("/", "layout"); // status notulen, persetujuan, keputusan, dan lonceng notifikasi

  return { ok: true, value: Number(data) };
}

export async function submitMinuteAction(meetingId: string, expectedVersion: number, content: MinuteContent) {
  if (!content || typeof content !== "object") return { ok: false as const, error: "Data tidak valid." };

  return callWorkflow(meetingId, expectedVersion, "minute_submit", { p_content: content });
}

export async function reviewMinuteAction(meetingId: string, expectedVersion: number, decision: "approve" | "revise" | "reject", note: string) {
  if (!["approve", "revise", "reject"].includes(decision) || typeof note !== "string") return { ok: false as const, error: "Data tidak valid." };

  return callWorkflow(meetingId, expectedVersion, "minute_review", { p_decision: decision, p_note: note });
}

export async function amendMinuteAction(meetingId: string, expectedVersion: number, reason: string) {
  if (typeof reason !== "string") return { ok: false as const, error: "Data tidak valid." };

  return callWorkflow(meetingId, expectedVersion, "minute_amend", { p_reason: reason });
}
