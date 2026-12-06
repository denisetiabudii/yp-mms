"use server";

import { revalidatePath } from "next/cache";

import { getSessionState } from "@/lib/auth/session";
import { UUID_PATTERN } from "@/lib/org-validation";
import { handoffRejectInput, handoffSubmitInput, invalid, tempAccessDecisionInput, tempAccessRequestInput } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";
import { DRAFT_LABEL, type DraftKind } from "@/lib/work-drafts/model";

export type DraftSaveResult = { ok: true; id: string; version: number } | { ok: false; error: string; conflict?: boolean; ended?: boolean };
type Result = { ok: true } | { ok: false; error: string };

const NOT_ALLOWED = "Anda tidak berwenang melakukan ini.";
const CONFLICT_CODE = "YP001";

async function actor() {
  const session = await getSessionState();

  return session.status === "ok" ? { supabase: await createClient(), id: session.user.id, role: session.user.role } : null;
}

/** Penyimpanan otomatis draf. Dipanggil sering; tidak memuat ulang halaman. Sesi yang sudah berakhir dilaporkan sebagai `ended`. */
export async function saveWorkDraftAction(input: { id: string | null; kind: DraftKind; subjectId: string | null; version: number | null; payload: Record<string, unknown> }): Promise<DraftSaveResult> {
  const ctx = await actor();

  if (!ctx) return { ok: false, error: "Sesi Anda sudah berakhir.", ended: true };
  if (input.kind !== "meeting_new" && input.kind !== "meeting_edit") return { ok: false, error: "Jenis draf tidak valid." };
  if (input.id !== null && !UUID_PATTERN.test(input.id)) return { ok: false, error: "Draf tidak valid." };
  if (input.subjectId !== null && !UUID_PATTERN.test(input.subjectId)) return { ok: false, error: "Draf tidak valid." };

  const { data, error } = await ctx.supabase.rpc("work_draft_save", { p_id: input.id, p_kind: input.kind, p_subject: input.subjectId, p_label: DRAFT_LABEL[input.kind], p_payload: input.payload, p_expected_version: input.version });

  if (error) {
    if (error.code === CONFLICT_CODE) return { ok: false, conflict: true, error: "Draf ini berubah di tab atau perangkat lain; salinan di sini tidak lagi disimpan otomatis." };
    if (error.code === "42501") return { ok: false, ended: true, error: "Draf tidak dapat disimpan karena hak akses Anda berubah." };

    return { ok: false, error: "Draf belum tersimpan. Coba lagi." };
  }

  const row = (Array.isArray(data) ? data[0] : data) as { id: string; row_version: number } | null;

  return row ? { ok: true, id: row.id, version: row.row_version } : { ok: false, error: "Draf belum tersimpan. Coba lagi." };
}

/** Menutup draf: selesai dipakai ('resumed') atau dibuang ('discarded'). Isinya dikosongkan di server. */
export async function closeWorkDraftAction(id: string, outcome: "resumed" | "discarded"): Promise<Result> {
  const ctx = await actor();

  if (!ctx) return { ok: false, error: NOT_ALLOWED };
  if (!UUID_PATTERN.test(id) || (outcome !== "resumed" && outcome !== "discarded")) return { ok: false, error: "Data tidak valid." };

  const { error } = await ctx.supabase.rpc("work_draft_close", { p_id: id, p_outcome: outcome });

  if (error) return { ok: false, error: "Draf belum dapat ditutup. Coba lagi." };
  revalidatePath("/dashboard");

  return { ok: true };
}

export async function markNoticesReadAction(ids: string[]): Promise<Result> {
  const ctx = await actor();

  if (!ctx) return { ok: false, error: NOT_ALLOWED };

  const clean = ids.filter((id) => UUID_PATTERN.test(id)).slice(0, 20);

  await ctx.supabase.rpc("account_notices_mark_read", { p_ids: clean });
  revalidatePath("/dashboard");

  return { ok: true };
}

const ACCESS_ERRORS: Record<string, string> = {
  "42501": "Tidak ada pekerjaan tertunda Anda untuk rapat ini, sehingga akses tidak dapat diminta.",
  "22023": "Periksa isian Anda (alasan 5 sampai 500 karakter) atau Anda sudah memiliki akses.",
  "23505": "Permintaan akses untuk rapat ini sudah ada.",
  P0002: "Rapat tidak ditemukan.",
};

/** Pemohon: akses sementara hanya untuk rapat yang menjadi pokok pekerjaan tertundanya. */
export async function requestTempAccessAction(meetingId: string, reason: string): Promise<Result> {
  const ctx = await actor();

  if (!ctx) return { ok: false, error: NOT_ALLOWED };
  const bad = invalid(tempAccessRequestInput.safeParse({ meetingId, reason }));

  if (bad) return { ok: false, error: bad };

  const { error } = await ctx.supabase.rpc("temp_access_request", { p_meeting: meetingId, p_reason: reason });

  if (error) return { ok: false, error: ACCESS_ERRORS[error.code ?? ""] ?? "Permintaan belum dapat diajukan. Coba lagi." };
  revalidatePath("/dashboard");

  return { ok: true };
}

/** Super Admin: setuju (1 sampai 72 jam) atau tolak. Dua keputusan serentak: yang kedua ditolak database. */
export async function decideTempAccessAction(id: string, approve: boolean, hours: number): Promise<Result> {
  const ctx = await actor();

  if (!ctx || ctx.role !== "super_admin") return { ok: false, error: NOT_ALLOWED };
  const bad = invalid(tempAccessDecisionInput.safeParse({ id, approve, hours }));

  if (bad) return { ok: false, error: bad };

  const { error } = await ctx.supabase.rpc("temp_access_decide", { p_id: id, p_approve: approve, p_hours: hours });

  if (error) return { ok: false, error: error.code === CONFLICT_CODE ? "Permintaan ini sudah diputuskan." : error.code === "22023" ? "Durasi harus 1 sampai 72 jam." : "Keputusan belum dapat disimpan. Coba lagi." };
  revalidatePath("/users/access-requests");

  return { ok: true };
}

export async function revokeTempAccessAction(id: string): Promise<Result> {
  const ctx = await actor();

  if (!ctx || ctx.role !== "super_admin") return { ok: false, error: NOT_ALLOWED };
  if (!UUID_PATTERN.test(id)) return { ok: false, error: "Data tidak valid." };

  const { error } = await ctx.supabase.rpc("temp_access_revoke", { p_id: id });

  if (error) return { ok: false, error: error.code === CONFLICT_CODE ? "Akses ini tidak lagi aktif." : "Akses belum dapat dicabut. Coba lagi." };
  revalidatePath("/users/access-requests");

  return { ok: true };
}

const HANDOFF_ERRORS: Record<string, string> = {
  "42501": "Anda tidak berwenang melakukan ini.",
  P0002: "Draf atau rapat tidak ditemukan.",
  "22023": "Catatan maksimal 300 karakter.",
  YP001: "Penyerahan ini sudah diputuskan, ditarik, atau sudah ada.",
};

/** Pengirim: menyerahkan salinan draf perubahan rapat miliknya ke pengelola rapat. */
export async function submitHandoffAction(draftId: string, note: string): Promise<Result> {
  const ctx = await actor();

  if (!ctx) return { ok: false, error: NOT_ALLOWED };
  const bad = invalid(handoffSubmitInput.safeParse({ draftId, note }));

  if (bad) return { ok: false, error: bad };

  const { error } = await ctx.supabase.rpc("handoff_submit", { p_draft: draftId, p_note: note.trim() ? note.trim().slice(0, 300) : null });

  if (error) return { ok: false, error: HANDOFF_ERRORS[error.code ?? ""] ?? "Draf belum dapat diserahkan. Coba lagi." };
  revalidatePath("/dashboard");

  return { ok: true };
}

export async function withdrawHandoffAction(id: string): Promise<Result> {
  const ctx = await actor();

  if (!ctx) return { ok: false, error: NOT_ALLOWED };
  if (!UUID_PATTERN.test(id)) return { ok: false, error: "Data tidak valid." };

  const { error } = await ctx.supabase.rpc("handoff_withdraw", { p_id: id });

  if (error) return { ok: false, error: HANDOFF_ERRORS[error.code ?? ""] ?? "Penyerahan belum dapat ditarik. Coba lagi." };
  revalidatePath("/dashboard");

  return { ok: true };
}

/** Pengelola: menerima salinan sebagai DRAF MILIKNYA; menyimpan perubahan tetap lewat formulir ubah rapat dengan wewenangnya sendiri. */
export async function acceptHandoffAction(id: string): Promise<{ ok: true; draftId: string } | { ok: false; error: string }> {
  const ctx = await actor();

  if (!ctx) return { ok: false, error: NOT_ALLOWED };
  if (!UUID_PATTERN.test(id)) return { ok: false, error: "Data tidak valid." };

  const { data, error } = await ctx.supabase.rpc("handoff_accept", { p_id: id });

  if (error || typeof data !== "string") {
    return { ok: false, error: error?.code === "YP001" && /draf perubahan/.test(error.message) ? "Anda sudah memiliki draf perubahan untuk rapat ini. Selesaikan atau buang lebih dulu." : (HANDOFF_ERRORS[error?.code ?? ""] ?? "Penyerahan belum dapat diterima. Coba lagi.") };
  }

  revalidatePath("/dashboard");

  return { ok: true, draftId: data };
}

export async function rejectHandoffAction(id: string, note: string): Promise<Result> {
  const ctx = await actor();

  if (!ctx) return { ok: false, error: NOT_ALLOWED };
  const bad = invalid(handoffRejectInput.safeParse({ id, note }));

  if (bad) return { ok: false, error: bad };

  const { error } = await ctx.supabase.rpc("handoff_reject", { p_id: id, p_note: note.trim() ? note.trim().slice(0, 300) : null });

  if (error) return { ok: false, error: HANDOFF_ERRORS[error.code ?? ""] ?? "Penyerahan belum dapat ditolak. Coba lagi." };
  revalidatePath("/dashboard");

  return { ok: true };
}
