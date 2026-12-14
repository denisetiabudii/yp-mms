/** Urut dan pembagian halaman tabel (murni; dipakai tabel Pengguna, dapat dipakai tabel lain). */
export type SortState<K extends string> = { key: K; desc: boolean } | null;

/** Klik kepala kolom: naik, lalu turun, lalu kembali ke urutan asal. */
export function nextSort<K extends string>(current: SortState<K>, key: K): SortState<K> {
  if (!current || current.key !== key) return { key, desc: false };

  return current.desc ? null : { key, desc: true };
}

/** Nilai kosong selalu di bawah, naik maupun turun. Tanpa `sort`, urutan asal dipertahankan. */
export function sortRows<T, K extends string>(rows: readonly T[], sort: SortState<K>, value: (row: T, key: K) => string | number | null): T[] {
  if (!sort) return [...rows];

  return [...rows].sort((a, b) => {
    const x = value(a, sort.key);
    const y = value(b, sort.key);

    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;

    const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "id", { numeric: true });

    return sort.desc ? -order : order;
  });
}

/** Halaman di luar rentang (mis. sesudah saringan menyusutkan daftar) dijepit ke halaman terakhir. */
export function paginate<T>(rows: readonly T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, page), pages);
  const start = (current - 1) * size;

  return { page: current, pages, rows: rows.slice(start, start + size), from: rows.length ? start + 1 : 0, to: Math.min(start + size, rows.length), total: rows.length };
}
