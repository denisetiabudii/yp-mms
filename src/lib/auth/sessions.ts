import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Pemutusan sesi. Layanan masuk hanya menghentikan perpanjangan sesi; token yang sudah terbit tetap berlaku sampai
 * kedaluwarsa. Karena itu database mencatat pencabutannya (fungsi session_revoke_others / session_end_current), dan
 * is_session_valid() menolak token tersebut pada permintaan berikutnya.
 */

/** Keluar dari perangkat lain: hentikan perpanjangan DAN putus token yang sudah terbit. Sesi ini tetap berjalan. */
export async function revokeOtherSessions(supabase: SupabaseClient): Promise<{ ok: true } | { ok: false; error: string }> {
  // Database lebih dahulu: pemutusan berlaku seketika, dan tetap berlaku walau layanan masuk gagal sesudahnya.
  const cut = await supabase.rpc("session_revoke_others");
  const out = await supabase.auth.signOut({ scope: "others" });

  if (cut.error) {
    console.error("[sesi] pemutusan seketika gagal:", cut.error.code ?? "tanpa kode");

    return {
      ok: false,
      error: cut.error.code === "PGRST202" || cut.error.code === "42883"
        ? "Sesi lain tidak dapat diperpanjang, tetapi pemutusan seketika belum diaktifkan di lingkungan ini."
        : "Sesi lain belum berhasil diputus. Coba lagi.",
    };
  }

  return out.error ? { ok: false, error: "Gagal mengakhiri sesi lain. Coba lagi." } : { ok: true };
}

/** Keluar dari perangkat ini: token sesi ini tidak berlaku lagi, lalu sesinya diakhiri. */
export async function endCurrentSession(supabase: SupabaseClient) {
  // Dicatat selagi sesi masih berlaku; kegagalan audit tidak menahan keluar.
  const logged = await supabase.rpc("audit_session", { p_event: "keluar" });

  if (logged.error) console.error("[sesi] audit keluar gagal:", logged.error.code ?? "tanpa kode");
  const ended = await supabase.rpc("session_end_current");

  if (ended.error) console.error("[sesi] pencatatan keluar gagal:", ended.error.code ?? "tanpa kode");

  await supabase.auth.signOut({ scope: "local" });
}
