"use server";

import { revalidatePath } from "next/cache";

import { APPROVAL_CODE, CHANGE_ASKED } from "@/lib/meeting-data/approval";
import { UUID_PATTERN } from "@/lib/org-validation";
import { createClient } from "@/lib/supabase/server";

/** Node turunan yang disertakan rapat (Tahap E). Fungsi database memeriksa wewenang pengelola, node turunan, dan klasifikasi. */
export async function saveMeetingScopeAction(meetingId: string, nodeIds: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!UUID_PATTERN.test(meetingId) || !Array.isArray(nodeIds) || nodeIds.length > 50 || nodeIds.some((n) => typeof n !== "string" || !UUID_PATTERN.test(n))) return { ok: false, error: "Data tidak valid." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("meeting_set_scope_nodes", { p_meeting: meetingId, p_nodes: nodeIds });

  if (error?.code === APPROVAL_CODE) {
    const asked = await supabase.rpc("meeting_change_request", { p_meeting: meetingId, p_action: "ubah_cakupan", p_args: { nodes: nodeIds } });

    revalidatePath(`/meetings/${meetingId}`);

    return { ok: false, error: asked.error ? "Perubahan ini perlu persetujuan penanggung jawab utama, tetapi permintaannya belum terkirim. Coba lagi." : CHANGE_ASKED };
  }

  if (error) {
    if (["22023", "P0002", "42501"].includes(error.code ?? "")) return { ok: false, error: error.message };

    console.error("[cakupan rapat] gagal:", error.code ?? "tanpa kode");

    return { ok: false, error: "Cakupan belum tersimpan. Coba lagi." };
  }

  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true };
}
