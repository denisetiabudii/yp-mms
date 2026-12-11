/**
 * Browser menerima balasan yang bukan balasan Server Action: tab lama dipakai setelah aplikasi diperbarui, atau permintaan
 * dialihkan (sesi berakhir/berganti di tab lain). Memuat ulang halaman menyelesaikannya, jadi dilakukan otomatis sekali.
 */
const PATTERN = /unexpected response was received from the server|failed to find server action|server action .* was not found/i;
const KEY = "yp-stale-reload";

export const isStaleActionError = (error: { message?: string } | null | undefined) => PATTERN.test(error?.message ?? "");

/** Muat ulang paling sering sekali per 30 detik, agar galat yang menetap tidak berputar tanpa henti. */
export function reloadOnceForStaleAction(error: { message?: string }, now = Date.now()): boolean {
  if (!isStaleActionError(error) || typeof window === "undefined") return false;

  const last = Number(window.sessionStorage.getItem(KEY) ?? 0);

  if (now - last < 30_000) return false;

  window.sessionStorage.setItem(KEY, String(now));
  window.location.reload();

  return true;
}
