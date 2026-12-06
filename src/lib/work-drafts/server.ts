import "server-only";

import { cache } from "react";

import { ROLE_LABELS, isAppRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import { parseMeetingDraft, type AccessRequestRow, type AccountNotice, type DraftSummary, type HandoffInboxRow, type HandoffStatus, type MeetingDraftPayload, type MyHandoff } from "./model";

type Row = { id: string; kind: DraftSummary["kind"]; subject_id: string | null; label: string; row_version: number; updated_at: string; expires_at: string; accessible: boolean };

/** Draf aktif milik pemanggil (tanpa isi). Gagal/ belum ada modul: daftar kosong, halaman lain tetap berjalan. */
export const listMyDrafts = cache(async (): Promise<DraftSummary[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("work_draft_list");

  if (error) {
    console.error("[draf] gagal memuat daftar:", error.code ?? "?");

    return [];
  }

  return ((data ?? []) as Row[]).map((r) => ({ id: r.id, kind: r.kind, subjectId: r.subject_id, label: r.label, version: r.row_version, updatedAt: r.updated_at, expiresAt: r.expires_at, accessible: r.accessible }));
});

/** Isi satu draf milik pemanggil (RLS: hanya pemilik). */
export async function loadMyDraft(id: string): Promise<{ summary: DraftSummary; payload: MeetingDraftPayload } | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("work_drafts").select("id, kind, subject_id, label, row_version, updated_at, expires_at, payload").eq("id", id).eq("status", "active").maybeSingle();

  if (!data) return null;

  const payload = parseMeetingDraft(data.payload);

  if (!payload) return null;

  return { summary: { id: data.id, kind: data.kind, subjectId: data.subject_id, label: data.label, version: data.row_version, updatedAt: data.updated_at, expiresAt: data.expires_at, accessible: true }, payload };
}

/** Penyerahan draf yang menunggu pengelola rapat ini (tanpa isi draf). */
export async function listHandoffInbox(): Promise<HandoffInboxRow[]> {
  const { data, error } = await (await createClient()).rpc("handoff_inbox");

  if (error) return [];

  return ((data ?? []) as { id: string; meeting_id: string; meeting_title: string; from_name: string; note: string | null; created_at: string }[]).map((r) => ({ id: r.id, meetingId: r.meeting_id, meetingTitle: r.meeting_title, fromName: r.from_name, note: r.note, createdAt: r.created_at }));
}

/** Status penyerahan milik pemanggil. */
export async function listMyHandoffs(): Promise<MyHandoff[]> {
  const { data, error } = await (await createClient()).rpc("handoff_mine");

  if (error) return [];

  return ((data ?? []) as { id: string; meeting_id: string; status: HandoffStatus; created_at: string; decided_at: string | null; decision_note: string | null }[]).map((r) => ({ id: r.id, meetingId: r.meeting_id, status: r.status, createdAt: r.created_at, decidedAt: r.decided_at, decisionNote: r.decision_note }));
}

/** Pemberitahuan akun yang belum dibaca. Dibaca dengan sesi yang sah (setelah masuk kembali). */
export async function listUnreadNotices(): Promise<AccountNotice[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("account_notices").select("id, kind, message, created_at").is("read_at", null).order("created_at", { ascending: false }).limit(5);

  return (data ?? []).map((n) => ({ id: n.id, kind: n.kind, message: n.message, createdAt: n.created_at }));
}

type AccessRow = { id: string; requester_id: string; meeting_id: string; reason: string; status: AccessRequestRow["status"]; requested_at: string; expires_at: string | null };

/** Permintaan akses sementara. Super Admin melihat semua; pengguna lain hanya miliknya (RLS). */
export async function listAccessRequests(): Promise<AccessRequestRow[]> {
  const supabase = await createClient();

  // Menutup status yang sudah lewat waktu (akses sendiri sudah berhenti tepat pada waktunya) dan mengauditnya.
  await supabase.rpc("temp_access_sweep");

  const { data } = await supabase.from("temp_access").select("id, requester_id, meeting_id, reason, status, requested_at, expires_at").order("requested_at", { ascending: false }).limit(100);
  const rows = (data ?? []) as AccessRow[];
  const ids = [...new Set(rows.map((r) => r.requester_id))];
  const people = ids.length ? (await supabase.from("profiles").select("id, full_name, role").in("id", ids)).data ?? [] : [];
  const byId = new Map(people.map((p) => [p.id as string, p as { full_name: string; role: string }]));

  return rows.map((r) => {
    const person = byId.get(r.requester_id);

    return {
      id: r.id,
      requesterId: r.requester_id,
      requesterName: person?.full_name ?? "Pengguna",
      requesterRole: person && isAppRole(person.role) ? ROLE_LABELS[person.role] : "-",
      meetingRef: r.meeting_id.slice(0, 8),
      reason: r.reason,
      status: r.status,
      requestedAt: r.requested_at,
      expiresAt: r.expires_at,
    };
  });
}
