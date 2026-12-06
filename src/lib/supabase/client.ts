import { createBrowserClient } from "@supabase/ssr";

/**
 * Klien peramban, HANYA untuk berlangganan Realtime (pemberitahuan akun). Memakai kunci publik; semua pembacaan tetap
 * tunduk pada RLS dengan sesi pengguna. Tidak dipakai untuk membaca atau menulis data bisnis.
 */
export function createBrowserSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) return null;

  return createBrowserClient(url, key);
}
