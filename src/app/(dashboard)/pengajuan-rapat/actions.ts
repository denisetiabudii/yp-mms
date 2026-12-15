"use server";

import { revalidatePath } from "next/cache";

import { getSessionState } from "@/lib/auth/session";
import { UUID_PATTERN } from "@/lib/org-validation";
import { createClient } from "@/lib/supabase/server";

export type RequestState = { error?: string; success?: string };

const ENDED = "Sesi berakhir. Silakan masuk lagi.";

/** Pesan dari aturan database (kode 22023/42501) aman ditampilkan; selain itu pesan umum. */
const message = (error: { code?: string; message: string }) =>
  ["22023", "42501", "P0002"].includes(error.code ?? "") ? error.message : "Belum berhasil diproses. Coba lagi.";

async function client() {
  return (await getSessionState()).status === "ok" ? await createClient() : null;
}

export async function submitRequestAction(_previous: RequestState, formData: FormData): Promise<RequestState> {
  const supabase = await client();

  if (!supabase) return { error: ENDED };

  const node = String(formData.get("node") ?? "");
  const units = formData.getAll("unit").map(String);
  const title = String(formData.get("title") ?? "");
  const purpose = String(formData.get("purpose") ?? "");
  const preferred = String(formData.get("preferred") ?? "");

  if (!UUID_PATTERN.test(node)) return { error: "Pilih unit yang mengajukan." };
  if (units.length < 1 || units.length > 10 || !units.every((u) => UUID_PATTERN.test(u))) return { error: "Pilih 1 sampai 10 unit lain yang akan diajak." };
  if (preferred && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(preferred)) return { error: "Waktu yang diusulkan tidak valid." };

  const { error } = await supabase.rpc("meeting_request_create", { p_node: node, p_units: units, p_title: title, p_purpose: purpose, p_preferred: preferred ? `${preferred}:00+07:00` : null });

  if (error) return { error: message(error) };

  revalidatePath("/pengajuan-rapat");

  return { success: "Pengajuan terkirim ke tingkat grup. Anda akan diberi tahu setelah diputuskan." };
}

export async function rejectRequestAction(id: string, note: string): Promise<RequestState> {
  const supabase = await client();

  if (!supabase) return { error: ENDED };
  if (!UUID_PATTERN.test(id)) return { error: "Data tidak valid." };

  const { error } = await supabase.rpc("meeting_request_decide", { p_id: id, p_status: "ditolak", p_note: note.slice(0, 1000), p_meeting: null });

  if (error) return { error: message(error) };

  revalidatePath("/pengajuan-rapat");

  return { success: "Pengajuan ditolak dan pengajunya diberi tahu." };
}

/** CEO meneruskan pengajuan kepada yang berwenang membuat rapat tingkat grup. */
export async function forwardRequestAction(id: string, note: string): Promise<RequestState> {
  const supabase = await client();

  if (!supabase) return { error: ENDED };
  if (!UUID_PATTERN.test(id)) return { error: "Data tidak valid." };

  const { error } = await supabase.rpc("meeting_request_forward", { p_id: id, p_note: note.slice(0, 1000) });

  if (error) return { error: error.code === "PGRST202" ? "Fitur meneruskan belum diaktifkan di database ini." : message(error) };

  revalidatePath("/pengajuan-rapat");

  return { success: "Pengajuan diteruskan ke pembuat rapat tingkat grup." };
}

export async function cancelRequestAction(id: string): Promise<RequestState> {
  const supabase = await client();

  if (!supabase) return { error: ENDED };
  if (!UUID_PATTERN.test(id)) return { error: "Data tidak valid." };

  const { error } = await supabase.rpc("meeting_request_cancel", { p_id: id });

  if (error) return { error: message(error) };

  revalidatePath("/pengajuan-rapat");

  return { success: "Pengajuan dibatalkan." };
}

/** Dipanggil setelah rapat tingkat grup untuk pengajuan ini tersimpan. */
export async function scheduleRequestAction(id: string, meetingId: string): Promise<RequestState> {
  const supabase = await client();

  if (!supabase) return { error: ENDED };
  if (!UUID_PATTERN.test(id) || !UUID_PATTERN.test(meetingId)) return { error: "Data tidak valid." };

  const { error } = await supabase.rpc("meeting_request_decide", { p_id: id, p_status: "dijadwalkan", p_note: null, p_meeting: meetingId });

  if (error) return { error: message(error) };

  revalidatePath("/pengajuan-rapat");

  return { success: "Pengajuan ditandai sudah dijadwalkan." };
}
