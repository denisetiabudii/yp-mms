import type { SupabaseClient } from "@supabase/supabase-js";

const missing = (code: string | undefined) => code === "PGRST202" || code === "42883";

/** Catat perangkat sesi ini untuk daftar di Akun Saya. Tidak pernah menggagalkan masuk. */
export async function registerSession(supabase: SupabaseClient) {
  const { error } = await supabase.rpc("session_register");

  if (error && !missing(error.code)) console.error("[sesi] perangkat tidak tercatat:", error.code ?? "tanpa kode");
}

/** Sesudah sesi sah penuh (kata sandi/Google, dan kode 2 langkah bila dipakai): audit masuk dan catat perangkat. */
export async function completeSignIn(supabase: SupabaseClient) {
  const { error } = await supabase.rpc("audit_session", { p_event: "masuk" });

  if (error) console.error("[login] audit masuk gagal:", error.code ?? "tanpa kode");
  await registerSession(supabase);
}
