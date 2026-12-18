"use server";

import { redirect } from "next/navigation";

import { validatePassword } from "@/lib/auth/password";
import { isPwnedPassword, PWNED_MESSAGE } from "@/lib/auth/pwned";
import { revokeOtherSessions } from "@/lib/auth/sessions";
import { recordSecurityEvent } from "@/lib/auth/security-events";
import { createClient } from "@/lib/supabase/server";

export type ResetState = { error?: string };

export async function updatePasswordAction(
  _previous: ResetState,
  formData: FormData,
): Promise<ResetState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  const problem = validatePassword(password);
  if (problem) return { error: problem };
  if (password !== confirm) return { error: "Konfirmasi kata sandi tidak sama." };
  if (await isPwnedPassword(password)) return { error: PWNED_MESSAGE };

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();

  if (!data?.claims) {
    return { error: "Sesi tidak valid atau sudah berakhir. Minta tautan baru melalui Lupa Kata Sandi." };
  }

  const { error } = await supabase.auth.updateUser({ password });

  if (error) {
    if (error.code === "same_password") {
      return { error: "Kata sandi baru tidak boleh sama dengan kata sandi lama." };
    }
    if (error.code === "weak_password") {
      return { error: "Kata sandi terlalu lemah. Gunakan kombinasi yang lebih sulit ditebak." };
    }

    console.error("[reset-password] gagal memperbarui kata sandi:", error.code ?? error.message);
    return { error: "Gagal memperbarui kata sandi. Coba lagi atau minta tautan baru." };
  }

  // Kata sandi diatur ulang: sesi lama di perangkat mana pun diputus (kegagalannya dicatat, kata sandi sudah berganti).
  await revokeOtherSessions(supabase);

  // Akun undangan membuat kata sandi pertamanya; selain itu pemulihan kata sandi. Hanya dua nilai ini yang dikenal.
  const invited = formData.get("flow") === "invite";

  await recordSecurityEvent(supabase, invited ? "Sandi diatur" : "Sandi direset", data.claims.sub);

  // Sesi sementara dari tautan hanya untuk mengganti kata sandi: diakhiri SEKARANG (di database dan di layanan masuk), jadi
  // pengguna tidak masuk ke dasbor. Ia masuk sendiri dengan kata sandi barunya.
  const ended = await supabase.rpc("session_end_current");

  if (ended.error) console.error("[reset-password] sesi sementara tidak tercatat berakhir:", ended.error.code ?? "tanpa kode");
  await supabase.auth.signOut({ scope: "local" });

  redirect(`/login?reason=${invited ? "password-created" : "reset-success"}`);
}

/** Batal membuat kata sandi: sesi tautan diakhiri supaya peramban tidak terus kembali ke halaman ini. */
export async function cancelPasswordAction() {
  const supabase = await createClient();

  await supabase.rpc("session_end_current");
  await supabase.auth.signOut({ scope: "local" });

  redirect("/login");
}
