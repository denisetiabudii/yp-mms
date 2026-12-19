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

/** Peran dengan hak luas yang diingatkan memasang verifikasi 2 langkah (belum diwajibkan). */
export const TWO_STEP_REMINDER_ROLES: readonly string[] = ["ceo", "super_admin"];

/**
 * Perlukah spanduk pengingat verifikasi 2 langkah? Hanya untuk peran berhak luas, hanya bila fitur aktif di database
 * (`featureActive`), dan hanya bila belum ada faktor yang terverifikasi.
 */
export function needsTwoStepReminder(input: { role: string; featureActive: boolean; hasVerifiedFactor: boolean }): boolean {
  return TWO_STEP_REMINDER_ROLES.includes(input.role) && input.featureActive && !input.hasVerifiedFactor;
}
