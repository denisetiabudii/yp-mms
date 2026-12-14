import "server-only";

import { createHash } from "node:crypto";

import { createClient as createServiceClient } from "@supabase/supabase-js";

/**
 * Batas percobaan yang gagal (kata sandi dan kode verifikasi). Hitungan disimpan di tabel public.login_attempts dan hanya bisa
 * diakses lewat service role dari server, sehingga tidak bisa direset dari browser. Kuncinya di-hash agar tidak tersimpan polos.
 * Jika penyimpanan hitungan gagal, proses tetap berjalan dan kesalahan dicatat di log server. Pantau log itu.
 */

/** Lama kunci setelah batas tercapai. */
const LOCK_MINUTES = 15;
/** Percobaan gagal dihitung dalam jendela waktu ini; lewat dari itu hitungan mulai ulang. */
const ATTEMPT_WINDOW_MINUTES = 15;

export function throttleKey(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function createThrottleClient(extraHeaders?: Record<string, string>) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Nama variabel mengikuti .env proyek (SUPABASE_SECRET_KEY); nama lama tetap diterima.
  const serviceKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL atau SUPABASE_SECRET_KEY belum diisi.");
  }

  return createServiceClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: extraHeaders ? { headers: extraHeaders } : undefined,
  });
}

/** Sisa detik kunci; 0 jika tidak sedang dikunci. */
export async function getLockSeconds(key: string): Promise<number> {
  try {
    const { data, error } = await createThrottleClient().rpc("login_attempt_status", { p_key: key });

    if (error) throw error;

    return typeof data === "number" ? data : 0;
  } catch (error) {
    console.error("[login] Gagal membaca status batas percobaan:", error);
    return 0;
  }
}

/** Catat satu percobaan gagal. Mengembalikan lama kunci (detik) jika batas baru tercapai, selain itu 0. */
export async function recordFailedAttempt(key: string, max: number): Promise<number> {
  try {
    const { data, error } = await createThrottleClient().rpc("login_attempt_fail", {
      p_key: key,
      p_max: max,
      p_lock_minutes: LOCK_MINUTES,
      p_window_minutes: ATTEMPT_WINDOW_MINUTES,
    });

    if (error) throw error;

    return typeof data === "number" ? data : 0;
  } catch (error) {
    console.error("[login] Gagal mencatat percobaan gagal:", error);
    return 0;
  }
}

export async function resetFailedAttempts(key: string) {
  try {
    const { error } = await createThrottleClient().rpc("login_attempt_reset", { p_key: key });

    if (error) throw error;
  } catch (error) {
    console.error("[login] Gagal mereset batas percobaan:", error);
  }
}

export function lockedMessage(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));

  return `Terlalu banyak percobaan gagal. Coba lagi dalam ${minutes} menit.`;
}
