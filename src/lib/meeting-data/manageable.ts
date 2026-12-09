import "server-only";

import type { createClient } from "@/lib/supabase/server";

/**
 * Rapat yang dapat dikelola pengguna: SATU panggilan massal (can_manage_meetings, migrasi 20261226000000). Bila fungsi itu belum
 * ada di database (migrasi belum diterapkan), kembali ke pemeriksaan per rapat seperti sebelumnya. Hanya petunjuk tampilan:
 * setiap penyimpanan tetap diotorisasi ulang oleh database.
 */
export async function manageableIds(supabase: Awaited<ReturnType<typeof createClient>>, ids: string[]): Promise<(string | null)[]> {
  if (ids.length === 0) return [];

  const bulk = await supabase.rpc("can_manage_meetings", { p_ids: ids });

  if (!bulk.error) return (bulk.data ?? []) as string[];
  if (!["PGRST202", "42883"].includes(bulk.error.code ?? "")) return [];

  return Promise.all(ids.map(async (id) => ((await supabase.rpc("can_manage_meeting", { p_meeting: id })).data === true ? id : null)));
}
