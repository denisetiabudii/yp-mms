"use server";

import { revalidatePath } from "next/cache";

import { DB_PRIORITY, deadlineToDb, mapActionDbError, type Priority } from "@/lib/action-data/model";
import { getSessionState } from "@/lib/auth/session";
import { UUID_PATTERN } from "@/lib/org-validation";
import { createClient } from "@/lib/supabase/server";

/**
 * Tindak lanjut (migrasi 20261202000000). Identitas dan hak selalu ditegakkan database dari auth.uid(); di sini hanya
 * pemeriksaan bentuk masukan. Berhasil dinyatakan hanya setelah database mengonfirmasi.
 */

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

const INVALID = { ok: false as const, error: "Data tidak valid." };
const DECISION = /^[A-Za-z0-9_-]{1,64}$/;

const isId = (value: unknown): value is string => typeof value === "string" && UUID_PATTERN.test(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.length <= 4000;

async function call<T>(fn: string, args: Record<string, unknown>): Promise<ActionResult<T>> {
  const session = await getSessionState();

  if (session.status !== "ok") return { ok: false, error: "Anda tidak berwenang melakukan ini." };

  const { data, error } = await (await createClient()).rpc(fn, args);

  if (error) return { ok: false, error: mapActionDbError(error) };

  revalidatePath("/", "layout"); // daftar, dasbor, keputusan, laporan, dan lonceng notifikasi

  return { ok: true, data: data as T };
}

export type NewActionPayload = {
  requestId: string;
  title: string;
  meetingId: string | null;
  decisionId: string | null;
  picId: string;
  supporterIds: string[];
  deadline: string;
  deadlineTime: string;
  priority: Priority;
  expectedResult: string;
  verifierId: string;
};

export async function createActionItemAction(p: NewActionPayload): Promise<ActionResult<string>> {
  const deadline = p ? deadlineToDb(p.deadline, p.deadlineTime) : null;

  if (!deadline) return { ok: false, error: "Tanggal dan jam batas waktu wajib diisi." };
  if (!isId(p.requestId) || !isId(p.picId) || !isId(p.verifierId) || !isText(p.title) || !isText(p.expectedResult) || !Object.hasOwn(DB_PRIORITY, p.priority)) return INVALID;
  if (p.meetingId !== null && !isId(p.meetingId)) return INVALID;
  if (p.decisionId !== null && !DECISION.test(p.decisionId)) return INVALID;
  if (!Array.isArray(p.supporterIds) || p.supporterIds.length > 50 || !p.supporterIds.every(isId)) return INVALID;

  return call<string>("action_create", {
    p_request_id: p.requestId,
    p_title: p.title,
    p_meeting: p.meetingId,
    p_decision: p.decisionId,
    p_pic: p.picId,
    p_supporters: p.supporterIds,
    p_deadline: deadline,
    p_priority: DB_PRIORITY[p.priority],
    p_expected: p.expectedResult,
    p_verifier: p.verifierId,
  });
}

const target = (actionId: string, version: number) => isId(actionId) && Number.isInteger(version) && version >= 1;

export async function updateActionProgressAction(actionId: string, version: number, input: { done: boolean; progress: number; note: string; obstacle: string; evidence: string }): Promise<ActionResult<number>> {
  if (!target(actionId, version) || !input || !Number.isFinite(input.progress) || ![input.note, input.obstacle, input.evidence].every(isText)) return INVALID;

  return call<number>("action_progress", {
    p_action: actionId,
    p_expected_version: version,
    p_status: input.done ? "menunggu_verifikasi" : "berjalan",
    p_progress: Math.round(input.progress),
    p_note: input.note,
    p_obstacle: input.obstacle,
    p_evidence: input.evidence,
  });
}

export async function verifyActionItemAction(actionId: string, version: number, decision: "ok" | "rework", note: string): Promise<ActionResult<number>> {
  if (!target(actionId, version) || (decision !== "ok" && decision !== "rework") || !isText(note)) return INVALID;

  return call<number>("action_verify", { p_action: actionId, p_expected_version: version, p_decision: decision, p_note: note });
}

export async function reassignActionItemAction(actionId: string, version: number, change: { deadline?: { date: string; time: string }; picId?: string }, reason: string): Promise<ActionResult<number>> {
  if (!target(actionId, version) || !change || !isText(reason) || (change.picId !== undefined && !isId(change.picId))) return INVALID;

  const deadline = change.deadline ? deadlineToDb(change.deadline.date, change.deadline.time) : null;

  if (change.deadline && !deadline) return { ok: false, error: "Jam batas waktu tidak valid (format JJ:MM)." };

  return call<number>("action_reassign", { p_action: actionId, p_expected_version: version, p_deadline: deadline, p_pic: change.picId ?? null, p_reason: reason });
}

export async function cancelActionItemAction(actionId: string, version: number, reason: string): Promise<ActionResult<number>> {
  if (!target(actionId, version) || !isText(reason)) return INVALID;

  return call<number>("action_cancel", { p_action: actionId, p_expected_version: version, p_reason: reason });
}

export async function addActionNoteAction(meetingId: string, decisionId: string | null, text: string): Promise<ActionResult<string>> {
  if (!isId(meetingId) || (decisionId !== null && !DECISION.test(decisionId)) || !isText(text)) return INVALID;

  return call<string>("action_add_note", { p_meeting: meetingId, p_decision: decisionId, p_text: text });
}
