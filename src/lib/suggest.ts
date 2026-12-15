/**
 * Saran pencarian bersama (halaman daftar dan pencarian header). Murni. Masukannya SUDAH dibatasi hak akses pengguna
 * (data halaman dari RLS, menu menurut peran); di sini tidak ada penyaringan akses dan tidak ada data lain.
 */
export type SuggestItem = {
  key: string;
  title: string;
  subtitle?: string;
  status?: string;
  /** Judul kelompok bila daftar bercampur (mis. Rapat, Notulen, Halaman). */
  group?: string;
  /** Tujuan saat dipilih. Tanpa ini, memilih menerapkan `value` (atau judul) sebagai saringan halaman. */
  href?: string;
  value?: string;
};

export const MIN_SUGGEST_LENGTH = 2;

export const normalizeText = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

type Candidate = SuggestItem & { text?: string };

/** Semua kata harus cocok; awalan judul > kata di judul > teks lain. Urutan stabil menurut judul. */
export function rankSuggestions<T>(items: readonly T[], query: string, toCandidate: (item: T) => Candidate, limit = 6): SuggestItem[] {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);

  if (terms.length === 0 || normalizeText(query).length < MIN_SUGGEST_LENGTH) return [];

  const scored: { item: SuggestItem; score: number }[] = [];

  for (const source of items) {
    const { text, ...item } = toCandidate(source);
    const title = normalizeText(item.title);
    const haystack = `${title} ${normalizeText(`${item.subtitle ?? ""} ${text ?? ""}`)}`;

    if (!terms.every((t) => haystack.includes(t))) continue;

    scored.push({ item, score: title.startsWith(terms[0]) ? 3 : terms.every((t) => title.includes(t)) ? 2 : 1 });
  }

  scored.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title, "id"));

  // Judul yang sama tidak diulang (mis. beberapa rapat serupa memberi satu saran bila tujuannya sama).
  const seen = new Set<string>();

  return scored.filter(({ item }) => !seen.has(item.key) && seen.add(item.key)).slice(0, limit).map((s) => s.item);
}

/**
 * Saran yang dibuka saat Enter ditekan di pencarian global; -1 = tetap di halaman. Tanpa kecocokan, saat daftar belum menyusul
 * ketikan, atau saat daftar hanya pintasan (kata kunci terlalu pendek), Enter tidak memindahkan siapa pun.
 */
export function enterTarget(count: number, active: number, text: string, settledText: string): number {
  if (count === 0) return -1;
  if (active >= 0) return active < count ? active : -1;

  return text === settledText && text.trim().length >= MIN_SUGGEST_LENGTH ? 0 : -1;
}
