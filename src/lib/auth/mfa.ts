import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Verifikasi 2 langkah (aplikasi authenticator). Penegaknya database: is_session_valid() menolak sesi yang belum memasukkan
 * kode bila akunnya punya faktor terverifikasi. Fungsi di sini hanya menentukan ke halaman mana pengguna diarahkan.
 * `null` = fitur belum diaktifkan di database ini (migrasi belum diterapkan); UI tidak menawarkannya.
 */
export async function mfaPending(supabase: SupabaseClient): Promise<boolean | null> {
  const { data, error } = await supabase.rpc("my_mfa_pending");

  if (!error) return data === true;
  if (error.code !== "PGRST202" && error.code !== "42883") console.error("[2 langkah] pemeriksaan gagal:", error.code ?? "tanpa kode");

  return null;
}

export const MFA_CODE_PATTERN = /^\d{6}$/;
