"use server";

import { revalidatePath } from "next/cache";

import { getSessionState } from "@/lib/auth/session";
import { isInlineViewable, SIGNED_URL_SECONDS } from "@/lib/attachments/model";
import { verifyUploadedFile } from "@/lib/attachments/verify";
import { UUID_PATTERN } from "@/lib/org-validation";
import { invalid, registerAttachmentInput } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; error: string };

const ERRORS: Record<string, string> = {
  "42501": "Anda tidak berwenang menambah atau mengubah lampiran di sini (mis. notulen sudah disetujui atau tugas sudah selesai).",
  "22023": "Berkas tidak memenuhi batas ukuran atau jenis yang diizinkan.",
  P0002: "Berkas belum ditemukan di penyimpanan. Coba unggah ulang.",
};

async function actor() {
  const session = await getSessionState();

  return session.status === "ok" ? await createClient() : null;
}

/**
 * Mendaftarkan berkas yang sudah diunggah pengguna ke bucket privat (unggahan langsung dari peramban dengan sesinya sendiri; kebijakan
 * penyimpanan memeriksa wewenang). Basis data memeriksa ulang wewenang, jenis, ukuran, dan keberadaan objek.
 */
export async function registerAttachmentAction(path: string, name: string, mime: string, size: number): Promise<Result> {
  const supabase = await actor();

  if (!supabase) return { ok: false, error: "Sesi Anda sudah berakhir." };
  const bad = invalid(registerAttachmentInput.safeParse({ path, name, mime, size }));

  if (bad) return { ok: false, error: bad };

  // Wewenang diperiksa lebih dulu (dengan sesi pengguna), baru isi berkas diperiksa dengan kunci layanan.
  const target = /^([ma])\/([0-9a-f-]{36})\/[^/]+$/i.exec(path);
  const allowed = target ? await supabase.rpc("attachment_can_add", { p_kind: target[1] === "m" ? "meeting" : "action", p_target: target[2] }) : null;

  if (!target || path.includes("..") || allowed?.data !== true) return { ok: false, error: ERRORS["42501"] };

  const content = await verifyUploadedFile(path, name);

  if (!content.ok) return { ok: false, error: content.reason };

  const { error } = await supabase.rpc("attachment_register", { p_path: path, p_name: name, p_mime: mime.slice(0, 120) || "application/octet-stream", p_size: Math.trunc(size) });

  if (error) return { ok: false, error: ERRORS[error.code ?? ""] ?? "Lampiran belum dapat didaftarkan. Coba lagi." };
  revalidatePath("/minutes");
  revalidatePath("/action-items");

  return { ok: true };
}

/** URL unduhan bertanda tangan berumur pendek, dibuat dengan sesi pengguna; hanya bila ia boleh melihat berkasnya. */
export async function attachmentUrlAction(id: string, inline = false): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const supabase = await actor();

  if (!supabase) return { ok: false, error: "Sesi Anda sudah berakhir." };
  if (!UUID_PATTERN.test(id)) return { ok: false, error: "Data tidak valid." };

  const found = await supabase.rpc("attachment_path", { p_id: id });
  const row = (Array.isArray(found.data) ? found.data[0] : found.data) as { storage_path: string; file_name: string } | null;

  if (found.error || !row) return { ok: false, error: "Berkas tidak ditemukan atau Anda tidak berhak membukanya." };

  // Dibuka langsung (untuk memeriksa lampiran) HANYA untuk gambar dan PDF; selain itu selalu diunduh, tidak pernah dijalankan.
  const view = inline && isInlineViewable(row.file_name);
  const signed = await supabase.storage.from("attachments").createSignedUrl(row.storage_path, SIGNED_URL_SECONDS, view ? undefined : { download: row.file_name });

  if (signed.error || !signed.data?.signedUrl) return { ok: false, error: "Berkas belum dapat dibuka. Coba lagi." };

  return { ok: true, url: signed.data.signedUrl };
}

export async function removeAttachmentAction(id: string): Promise<Result> {
  const supabase = await actor();

  if (!supabase) return { ok: false, error: "Sesi Anda sudah berakhir." };
  if (!UUID_PATTERN.test(id)) return { ok: false, error: "Data tidak valid." };

  const { error } = await supabase.rpc("attachment_remove", { p_id: id });

  if (error) return { ok: false, error: ERRORS[error.code ?? ""] ?? "Lampiran belum dapat dihapus. Coba lagi." };
  revalidatePath("/minutes");
  revalidatePath("/action-items");

  return { ok: true };
}
