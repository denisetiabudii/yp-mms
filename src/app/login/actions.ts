"use server";

import { getAuditContextHeader } from "@/lib/audit-context";
import { redirect } from "next/navigation";

import { isValidEmailFormat } from "@/lib/auth/email";
import { mfaPending } from "@/lib/auth/mfa";
import { safeNextPath } from "@/lib/auth/redirect";
import { completeSignIn } from "@/lib/auth/sign-in";
import { createThrottleClient, getLockSeconds, lockedMessage, recordFailedAttempt, resetFailedAttempts, throttleKey } from "@/lib/auth/throttle";
import { createClient } from "@/lib/supabase/server";

export type LoginField = "email" | "password";

export type LoginState = {
  error?: string;
  /** Email dikembalikan agar kolom tidak kosong setelah gagal. Password tidak pernah. */
  email?: string;
  /**
   * Kolom yang bermasalah, dipakai form untuk aria-invalid. Kosong untuk galat
   * yang bukan salah isian (batas percobaan, gangguan layanan, dsb).
   */
  invalid?: LoginField[];
};

/** Percobaan gagal berturut-turut yang diizinkan sebelum email dikunci sementara. */
const MAX_FAILED_ATTEMPTS = 3;

/** Hanya email dikirim ke fungsi database (tidak disimpan); kata sandi tidak pernah. */
async function auditFailedSignIn(email: string, reason: "kata_sandi_salah" | "akun_nonaktif" | "akun_terkunci" = "kata_sandi_salah") {
  try {
    // Konteks perangkat/lokasi yang ditandatangani server ikut tercatat pada percobaan masuk yang gagal.
    const context = await getAuditContextHeader();
    const client = createThrottleClient(context ? { "x-yp-context": context } : undefined);
    const { error } = await client.rpc("audit_sign_in_failed", { p_email: email, p_reason: reason });

    // Fungsi dengan kategori alasan belum diterapkan: pakai fungsi lama (tanpa kategori), seperti sebelumnya.
    if (error && (error.code === "PGRST202" || error.code === "42883")) {
      const fallback = await client.rpc("audit_sign_in_failed", { p_email: email });

      if (fallback.error) throw fallback.error;

      return;
    }

    if (error) throw error;
  } catch (error) {
    console.error("[login] audit masuk gagal tidak tercatat:", (error as { code?: string }).code ?? "tanpa kode");
  }
}

/* -------------------------------------------------------------------------- */
/* Pesan galat                                                                */
/* -------------------------------------------------------------------------- */

// Pesan salah-kredensial sengaja seragam agar tidak membocorkan apakah email terdaftar.
const MSG_INVALID_CREDENTIALS = "Email atau kata sandi salah.";
const MSG_RATE_LIMIT = "Terlalu banyak percobaan. Coba lagi beberapa menit lagi.";
const MSG_SERVICE_ERROR = "Layanan masuk sedang bermasalah. Coba lagi beberapa saat lagi.";

/** Gangguan di sisi layanan atau jaringan, bukan kesalahan isian pengguna. */
function isServiceError(error: { name?: string; status?: number }) {
  return (
    error.name === "AuthRetryableFetchError" ||
    (typeof error.status === "number" && (error.status === 0 || error.status >= 500))
  );
}

export async function signInAction(
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  // formData.get() bisa mengembalikan File. Tolak apa pun selain string.
  const rawEmail = formData.get("email");
  const rawPassword = formData.get("password");

  if (typeof rawEmail !== "string" || typeof rawPassword !== "string") {
    return { error: "Permintaan tidak valid." };
  }

  const email = rawEmail.trim().toLowerCase();
  const password = rawPassword;
  const next = safeNextPath(formData.get("next"));

  if (!email || !password) {
    const invalid: LoginField[] = [];

    if (!email) invalid.push("email");
    if (!password) invalid.push("password");

    return { error: "Email dan kata sandi wajib diisi.", email, invalid };
  }
  // Batas RFC: total 254 karakter, bagian sebelum @ maksimal 64 karakter.
  if (!isValidEmailFormat(email)) {
    return { error: "Format email tidak valid.", email, invalid: ["email"] };
  }
  if (password.length > 128) {
    return { error: MSG_INVALID_CREDENTIALS, email, invalid: ["email", "password"] };
  }

  // Cek kunci sebelum menyentuh Supabase Auth, supaya percobaan saat terkunci
  // tidak ikut menghabiskan rate limit Supabase dan kata sandi benar pun ditolak.
  const key = throttleKey(email);
  const lockedFor = await getLockSeconds(key);

  if (lockedFor > 0) {
    await auditFailedSignIn(email, "akun_terkunci");

    return { error: lockedMessage(lockedFor), email };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !data.user) {
    if (error?.status === 429 || error?.code === "over_request_rate_limit") {
      return { error: MSG_RATE_LIMIT, email };
    }

    if (error && isServiceError(error)) {
      console.error("[login] Supabase Auth bermasalah:", error.name, error.status);

      return { error: MSG_SERVICE_ERROR, email };
    }

    // Salah kredensial: hitung sebagai percobaan gagal.
    const lockSeconds = await recordFailedAttempt(key, MAX_FAILED_ATTEMPTS);
    // Kategori alasan yang aman (daftar putih di database); tidak pernah mencatat kata sandi atau teks galat.
    await auditFailedSignIn(email, error?.code === "user_banned" ? "akun_nonaktif" : lockSeconds > 0 ? "akun_terkunci" : "kata_sandi_salah");

    if (lockSeconds > 0) {
      return { error: lockedMessage(lockSeconds), email };
    }

    // Akun yang diblokir (dinonaktifkan): pesan netral, karena layanan masuk dapat menolaknya sebelum memeriksa kata sandi.
    if (error?.code === "user_banned") return { error: "Tidak dapat masuk. Periksa email dan kata sandi, atau hubungi administrator.", email };

    return { error: MSG_INVALID_CREDENTIALS, email, invalid: ["email", "password"] };
  }

  // Kredensial benar: hitungan gagal dimulai dari nol lagi.
  await resetFailedAttempts(key);

  // Akun berverifikasi 2 langkah: database menutup semua data sampai kode dimasukkan, jadi profil baru diperiksa sesudahnya.
  if (await mfaPending(supabase)) redirect(`/login/verifikasi?next=${encodeURIComponent(next)}`);

  // FR-001: akun nonaktif tidak boleh masuk.
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_active")
    .eq("id", data.user.id)
    .maybeSingle();

  if (!profile || !profile.is_active) {
    await supabase.auth.signOut({ scope: "local" });

    return {
      error: profile
        ? "Akun Anda dinonaktifkan. Hubungi administrator."
        : "Profil akun belum disiapkan. Hubungi administrator.",
      email,
    };
  }

  await completeSignIn(supabase);

  // redirect() melempar exception khusus Next.js — jangan dibungkus try/catch.
  redirect(next);
}