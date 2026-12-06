import "server-only";

import { createClient } from "@/lib/supabase/server";

import { DEFAULT_LIMITS, type AttachmentItem, type AttachmentKind, type AttachmentLimits } from "./model";

type Row = { id: string; kind: "lampiran" | "bukti"; file_name: string; mime_type: string; size_bytes: number; uploaded_by_name: string; created_at: string; can_remove: boolean };

/** Daftar berkas satu rapat atau tugas. RLS dan fungsi basis data memastikan hanya yang berhak melihatnya yang mendapat baris. */
export async function listAttachments(kind: AttachmentKind, targetId: string): Promise<AttachmentItem[]> {
  const { data, error } = await (await createClient()).rpc("attachment_list", { p_kind: kind, p_target: targetId });

  if (error) return [];

  return ((data ?? []) as Row[]).map((r) => ({ id: r.id, kind: r.kind, fileName: r.file_name, mimeType: r.mime_type, sizeBytes: Number(r.size_bytes), uploadedBy: r.uploaded_by_name, createdAt: r.created_at, canRemove: r.can_remove }));
}

export async function canAddAttachment(kind: AttachmentKind, targetId: string): Promise<boolean> {
  const { data } = await (await createClient()).rpc("attachment_can_add", { p_kind: kind, p_target: targetId });

  return data === true;
}

export async function loadAttachmentLimits(): Promise<AttachmentLimits> {
  const { data, error } = await (await createClient()).rpc("attachment_limits");
  const row = (Array.isArray(data) ? data[0] : data) as { max_mb: number; allowed: string[] } | null;

  return !error && row && Array.isArray(row.allowed) ? { maxMb: Number(row.max_mb), allowed: row.allowed } : DEFAULT_LIMITS;
}
