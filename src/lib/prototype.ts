/**
 * Honesty guard for prototype-only flows.
 *
 * Several screens still keep their data in browser memory because the matching backend
 * (Supabase tables and server actions) is built in a later phase. Until then they must not
 * tell the user that something was saved. Wrap the message with `unsavedNotice()` so the
 * user is told the truth. Remove each call when its Server Action lands.
 */
export function unsavedNotice(message: string) {
  return `${message} (Prototipe: perubahan ini belum disimpan di server dan akan hilang saat halaman dimuat ulang.)`;
}
