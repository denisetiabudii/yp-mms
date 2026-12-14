"use server";

import { redirect } from "next/navigation";

import { MFA_CODE_PATTERN, mfaPending } from "@/lib/auth/mfa";
import { safeNextPath } from "@/lib/auth/redirect";
import { endCurrentSession } from "@/lib/auth/sessions";
import { completeSignIn } from "@/lib/auth/sign-in";
import { getLockSeconds, lockedMessage, recordFailedAttempt, resetFailedAttempts, throttleKey } from "@/lib/auth/throttle";
import { createClient } from "@/lib/supabase/server";

export type VerifyState = { error?: string };

const MAX_CODE_ATTEMPTS = 5;

export async function verifyCodeAction(_previous: VerifyState, formData: FormData): Promise<VerifyState> {
  const code = String(formData.get("code") ?? "").replace(/\s/g, "");
  const requested = formData.get("next");
  const next = requested === "/reset-password?flow=recovery" ? requested : safeNextPath(requested);

  if (!MFA_CODE_PATTERN.test(code)) return { error: "Kode terdiri dari 6 angka." };

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;

  if (!userId) redirect("/login");

  const key = throttleKey(`mfa:${userId}`);
  const lockedFor = await getLockSeconds(key);

  if (lockedFor > 0) return { error: lockedMessage(lockedFor) };

  const factors = await supabase.auth.mfa.listFactors();
  const factor = factors.data?.totp.find((f) => f.status === "verified");

  if (!factor) return { error: "Verifikasi 2 langkah tidak dapat diperiksa. Coba lagi atau hubungi administrator." };

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });

  if (error) {
    if (error.status === 429) return { error: "Terlalu banyak percobaan. Coba lagi beberapa menit lagi." };

    const locked = await recordFailedAttempt(key, MAX_CODE_ATTEMPTS);

    return { error: locked > 0 ? lockedMessage(locked) : "Kode salah atau sudah kedaluwarsa." };
  }

  await resetFailedAttempts(key);
  // Sesi lain yang belum sah tetap ditolak database; bila akun ini nonaktif, proxy mengeluarkannya pada halaman berikutnya.
  if ((await mfaPending(supabase)) === false) await completeSignIn(supabase);

  redirect(next);
}

export async function cancelVerifyAction() {
  await endCurrentSession(await createClient());
  redirect("/login?reason=logout");
}
