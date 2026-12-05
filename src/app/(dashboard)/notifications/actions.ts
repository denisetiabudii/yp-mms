"use server";

import { revalidatePath } from "next/cache";

import { getSessionState } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

/** Status baca notifikasi milik pengguna yang sedang masuk (`notifications_set_read`; identitas dari sesi di database). */
export async function setNotificationsReadAction(ids: string[], read: boolean): Promise<{ ok: true; changed: number } | { ok: false; error: string }> {
  const session = await getSessionState();

  if (session.status !== "ok") return { ok: false, error: "Anda tidak berwenang melakukan ini." };
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500 || !ids.every((id) => typeof id === "string" && id.length <= 100) || typeof read !== "boolean") {
    return { ok: false, error: "Data tidak valid." };
  }

  const { data, error } = await (await createClient()).rpc("notifications_set_read", { p_keys: ids, p_read: read });

  if (error) return { ok: false, error: "Gagal memperbarui status notifikasi. Coba lagi." };

  revalidatePath("/", "layout"); // angka pada lonceng header
  revalidatePath("/notifications");

  return { ok: true, changed: Number(data) };
}
