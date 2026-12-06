"use server";

import { isAppRole, ROLE_LABELS } from "@/lib/auth/roles";
import { getSessionState } from "@/lib/auth/session";
import { buildSearchIndex, type SearchEntry } from "@/lib/global-search";
import { createClient } from "@/lib/supabase/server";
import { loadWorkflowData } from "@/lib/workflow-data/server";

/**
 * Indeks pencarian header untuk pengguna yang sedang masuk. Hak akses diputuskan DI SINI dan di basis data, bukan di klien:
 * - Super Admin hanya memperoleh pengguna (fungsi `admin_list_users` menolak role lain); tidak pernah rapat, notulen, atau tugas.
 * - Role lain memperoleh rapat, notulen, keputusan, dan tugas yang boleh dilihatnya (RLS), tidak pernah daftar pengguna.
 * Tanpa sesi atau tanpa modul database hasilnya null.
 */
export async function loadSearchIndexAction(): Promise<SearchEntry[] | null> {
  const session = await getSessionState();

  if (session.status !== "ok") return null;

  if (session.user.role === "super_admin") {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("admin_list_users");

    if (error) throw new Error("Pencarian pengguna gagal dimuat.");

    return ((data ?? []) as { id: string; full_name: string; email: string | null; role: string }[]).map((u): SearchEntry => ({
      key: `pengguna:${u.id}`,
      kind: "pengguna",
      title: u.full_name,
      subtitle: `${isAppRole(u.role) ? ROLE_LABELS[u.role] : u.role}${u.email ? ` · ${u.email}` : ""}`,
      href: `/users?q=${encodeURIComponent(u.full_name)}`,
      text: u.email ?? "",
    }));
  }

  const data = await loadWorkflowData();

  return data ? buildSearchIndex(data.value) : null;
}
