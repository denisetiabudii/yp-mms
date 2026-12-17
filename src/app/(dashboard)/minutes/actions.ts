"use server";

import { revalidatePath } from "next/cache";

import { allowRequest } from "@/lib/rate-limit";
import { getSessionState } from "@/lib/auth/session";
import { scheduleDispatch } from "@/lib/integrations/dispatch";
import { mapMinuteDbError, type MinuteContent } from "@/lib/minute-data/model";
import { getMeetingQueries } from "@/lib/meeting-data/server";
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
  void scheduleDispatch(); // salinan notifikasi ke e-mail/WhatsApp (PRD §16)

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

/**
 * Asisten AI (FR-020, opsional): draf kesimpulan dari notulen YANG SUDAH TERSIMPAN. Hanya notulis rapat, hanya bila dikonfigurasi,
 * dan tidak untuk rapat Rahasia. Hasil hanya ditampilkan; notulis memutuskan memakai atau tidak, lalu menyimpan sendiri.
 */
export async function draftConclusionAction(meetingId: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const session = await getSessionState();

  if (session.status !== "ok" || !UUID_PATTERN.test(meetingId ?? "")) return { ok: false, error: "Data tidak valid." };

  const { aiConfigured, draftConclusion } = await import("@/lib/integrations/ai");

  if (!aiConfigured()) return { ok: false, error: "Asisten AI belum diaktifkan di lingkungan ini." };
  if (!allowRequest(`ai:${session.user.id}`, 5, 10 * 60_000)) return { ok: false, error: "Terlalu banyak permintaan draf AI. Coba lagi beberapa menit lagi." };

  const detail = await (await getMeetingQueries()).getById(meetingId);

  const { data: mayWrite } = await (await createClient()).rpc("can_write_minute", { p_meeting: meetingId });

  if (!detail || !(typeof mayWrite === "boolean" ? mayWrite : detail.meeting.notetakerId === session.user.id)) return { ok: false, error: "Hanya notulis rapat yang dapat memakai asisten ini." };

  const { data } = await (await createClient()).from("meeting_minutes").select("content").eq("meeting_id", meetingId).maybeSingle();
  const content = (data?.content ?? {}) as Partial<MinuteContent>;
  const m = detail.meeting;
  const result = await draftConclusion({
    classification: m.classification,
    title: m.title,
    agenda: (content.agendaNotes ?? []).map((n) => ({ topic: m.agenda.find((a) => a.order === n.agendaOrder)?.topic ?? `Agenda ${n.agendaOrder}`, discussion: String(n.discussion ?? "") })),
    decisions: (content.decisions ?? []).map((d) => ({ text: String(d.text ?? ""), basis: String(d.basis ?? "") })),
    obstacles: String(content.obstacles ?? ""),
    recommendations: String(content.recommendations ?? ""),
  });

  if (result.ok) return result;

  const reason = {
    not_configured: "Asisten AI belum diaktifkan di lingkungan ini.",
    confidential: "Isi rapat Rahasia tidak dikirim ke layanan AI.",
    empty: "Simpan draf notulen (pembahasan atau keputusan) lebih dahulu.",
    refused: "Asisten AI tidak dapat membuat draf untuk isi ini.",
    failed: "Draf AI belum berhasil dibuat. Coba lagi nanti.",
  }[result.reason];

  return { ok: false, error: reason };
}
