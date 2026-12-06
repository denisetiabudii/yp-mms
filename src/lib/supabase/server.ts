import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { getAuditContextHeader } from "@/lib/audit-context";

import { getSupabaseEnv } from "./env";

/**
 * Klien untuk Server Component, Server Action, dan Route Handler.
 * Buat instans baru di setiap pemanggilan (jangan disimpan global).
 */
export async function createClient() {
  const cookieStore = await cookies();
  const { url, key } = getSupabaseEnv();
  // Konteks perangkat/lokasi yang ditandatangani server, dibaca basis data untuk audit log (lihat lib/audit-context).
  const context = await getAuditContextHeader();

  return createServerClient(url, key, {
    global: context ? { headers: { "x-yp-context": context } } : undefined,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Dipanggil dari Server Component: cookie tidak bisa ditulis di sini.
          // Aman diabaikan karena proxy.ts yang menyegarkan sesi.
        }
      },
    },
  });
}
