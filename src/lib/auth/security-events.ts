import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Peristiwa keamanan ke audit log lewat fungsi database `audit_security_event` (pelaku = sesi yang terautentikasi, target dan
 * kategori alasan dari daftar putih; tidak pernah kata sandi atau token). Kegagalan pencatatan hanya ditulis ke log server dan
 * tidak menggagalkan operasi pengguna.
 */
export type SecurityEvent = "Sandi diatur" | "Sandi direset" | "Sandi diubah" | "Sesi dicabut" | "Sesi berakhir" | "Masuk gagal";

export async function recordSecurityEvent(supabase: SupabaseClient, event: SecurityEvent, target: string, options: { outcome?: "berhasil" | "gagal"; reason?: string } = {}) {
  try {
    const { error } = await supabase.rpc("audit_security_event", { p_event: event, p_target: target, p_outcome: options.outcome ?? "berhasil", p_reason: options.reason ?? null });

    // Migrasi belum diterapkan di lingkungan ini: bukan galat bagi pengguna.
    if (error && error.code !== "PGRST202" && error.code !== "42883") console.error("[audit] peristiwa keamanan gagal dicatat:", error.code ?? "tanpa kode");
  } catch (error) {
    console.error("[audit] peristiwa keamanan gagal dicatat:", (error as { code?: string }).code ?? "tanpa kode");
  }
}
