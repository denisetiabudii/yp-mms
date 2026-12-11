/**
 * Batas pemakaian sederhana per kunci, disimpan di memori proses. Di hosting tanpa server (beberapa instans) batasnya per
 * instans, jadi ini peredam penyalahgunaan, bukan jaminan keras; batas belanja tetap dipasang di penyedia layanan.
 */
const hits = new Map<string, number[]>();

export function allowRequest(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);

  if (recent.length >= max) {
    hits.set(key, recent);

    return false;
  }

  hits.set(key, [...recent, now]);
  if (hits.size > 5000) hits.delete(hits.keys().next().value as string);

  return true;
}
