"use server";

import { revalidatePath } from "next/cache";

import { UUID_PATTERN } from "@/lib/org-validation";
import { createClient } from "@/lib/supabase/server";

/** Node turunan yang disertakan rapat (Tahap E). Fungsi database memeriksa wewenang pengelola, node turunan, dan klasifikasi. */
export async function saveMeetingScopeAction(meetingId: string, nodeIds: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!UUID_PATTERN.test(meetingId) || !Array.isArray(nodeIds) || nodeIds.length > 50 || nodeIds.some((n) => typeof n !== "string" || !UUID_PATTERN.test(n))) return { ok: false, error: "Data tidak valid." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("meeting_set_scope_nodes", { p_meeting: meetingId, p_nodes: nodeIds });

  if (error) {
    if (["22023", "P0002", "42501"].includes(error.code ?? "")) return { ok: false, error: error.message };

    console.error("[cakupan rapat] gagal:", error.code ?? "tanpa kode");

    return { ok: false, error: "Cakupan belum tersimpan. Coba lagi." };
  }

  revalidatePath(`/meetings/${meetingId}`);

  return { ok: true };
}
