"use server";

import { buildSearchIndex, type SearchEntry } from "@/lib/global-search";
import { loadWorkflowData } from "@/lib/workflow-data/server";

/**
 * Indeks pencarian header untuk pengguna yang sedang masuk. Dibangun hanya dari data yang boleh dilihatnya (RLS);
 * tanpa sesi atau tanpa modul database hasilnya null dan pencarian lama (halaman Notulen) yang dipakai.
 */
export async function loadSearchIndexAction(): Promise<SearchEntry[] | null> {
  const data = await loadWorkflowData();

  return data ? buildSearchIndex(data.value) : null;
}
