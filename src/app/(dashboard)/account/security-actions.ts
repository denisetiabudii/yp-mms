"use server";

import { revalidatePath } from "next/cache";

import { MFA_CODE_PATTERN, mfaPending } from "@/lib/auth/mfa";
import { getSessionState } from "@/lib/auth/session";
import { getLockSeconds, lockedMessage, recordFailedAttempt, resetFailedAttempts, throttleKey } from "@/lib/auth/throttle";
import { UUID_PATTERN } from "@/lib/org-validation";
import { createClient } from "@/lib/supabase/server";

import type { FormState } from "./actions";

export type Enrollment = { ok: true; factorId: string; qr: string; secret: string } | { ok: false; error: string };

const ENDED = "Sesi berakhir. Silakan masuk lagi.";
const FAILED = "Verifikasi 2 langkah belum berhasil diproses. Coba lagi.";

async function context() {
  const session = await getSessionState();

  if (session.status !== "ok") return null;

  const supabase = await createClient();

  // Database belum punya penegaknya: jangan memasang faktor yang tidak ditegakkan.
  return (await mfaPending(supabase)) === false ? { supabase, userId: session.user.id } : null;
}

/** Periksa kode 6 angka untuk satu faktor, dengan batas percobaan. */
async function verify(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, factorId: string, code: string): Promise<string | null> {
  if (!MFA_CODE_PATTERN.test(code)) return "Kode terdiri dari 6 angka.";

  const key = throttleKey(`mfa:${userId}`);
  const lockedFor = await getLockSeconds(key);

  if (lockedFor > 0) return lockedMessage(lockedFor);

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });

  if (error) {
    const locked = await recordFailedAttempt(key, 5);

    return locked > 0 ? lockedMessage(locked) : "Kode salah atau sudah kedaluwarsa.";
  }

  await resetFailedAttempts(key);

  return null;
}

export async function startEnrollmentAction(): Promise<Enrollment> {
  const ctx = await context();

  if (!ctx) return { ok: false, error: FAILED };

  // Sisa pendaftaran yang tidak diselesaikan dibersihkan supaya tidak menumpuk.
  const listed = await ctx.supabase.auth.mfa.listFactors();

  if (listed.error) return { ok: false, error: FAILED };
  if (listed.data.totp.some((f) => f.status === "verified")) return { ok: false, error: "Verifikasi 2 langkah sudah aktif." };

  for (const factor of listed.data.all.filter((f) => f.status !== "verified")) await ctx.supabase.auth.mfa.unenroll({ factorId: factor.id });

  const { data, error } = await ctx.supabase.auth.mfa.enroll({ factorType: "totp", issuer: "YP-MMS", friendlyName: "Authenticator" });

  if (error) {
    console.error("[2 langkah] pendaftaran gagal:", error.code ?? "tanpa kode");

    return { ok: false, error: FAILED };
  }

  return { ok: true, factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

export async function confirmEnrollmentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context();
  const factorId = String(formData.get("factorId") ?? "");

  if (!ctx) return { error: ENDED };
  if (!UUID_PATTERN.test(factorId)) return { error: FAILED };

  const problem = await verify(ctx.supabase, ctx.userId, factorId, String(formData.get("code") ?? "").replace(/\s/g, ""));

  if (problem) return { error: problem };

  await ctx.supabase.rpc("audit_mfa", { p_event: "aktif" });
  revalidatePath("/account");

  return { success: "Verifikasi 2 langkah aktif. Mulai sekarang setiap masuk akan meminta kode." };
}

/** Mematikan butuh kode yang benar, supaya perangkat yang ditinggal terbuka tidak cukup untuk melepasnya. */
export async function disableMfaAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context();

  if (!ctx) return { error: ENDED };

  const listed = await ctx.supabase.auth.mfa.listFactors();
  const factor = listed.data?.totp.find((f) => f.status === "verified");

  if (!factor) return { error: FAILED };

  const problem = await verify(ctx.supabase, ctx.userId, factor.id, String(formData.get("code") ?? "").replace(/\s/g, ""));

  if (problem) return { error: problem };

  const { error } = await ctx.supabase.auth.mfa.unenroll({ factorId: factor.id });

  if (error) return { error: FAILED };

  await ctx.supabase.rpc("audit_mfa", { p_event: "mati" });
  revalidatePath("/account");

  return { success: "Verifikasi 2 langkah dimatikan." };
}

/** Akhiri satu perangkat tertentu milik sendiri. */
export async function endDeviceAction(sessionId: string): Promise<FormState> {
  const session = await getSessionState();

  if (session.status !== "ok") return { error: ENDED };
  if (!UUID_PATTERN.test(sessionId)) return { error: "Data tidak valid." };

  const { error } = await (await createClient()).rpc("my_device_end", { p_session: sessionId });

  if (error) return { error: "Perangkat belum berhasil dikeluarkan. Coba lagi." };

  revalidatePath("/account");

  return { success: "Perangkat tersebut sudah dikeluarkan." };
}
