/**
 * Saran untuk kolom cari tingkat halaman: <datalist> bawaan peramban (navigasi papan ketik, Esc, dan pembacaan layar
 * sudah ditangani peramban). Nilai HANYA dari data halaman ini yang sudah disaring menurut hak akses pengguna, jadi
 * tidak ada saran dari modul lain atau rekaman yang tidak boleh dilihat. Memilih saran mengisi kolom cari dan
 * menyaring halaman yang sama (tidak berpindah modul).
 */
export function SuggestDatalist({ id, values }: { id: string; values: readonly (string | null | undefined)[] }) {
  const unique = Array.from(new Set(values.map((v) => (v ?? "").trim()).filter((v) => v.length >= 2))).slice(0, 300);

  return (
    <datalist id={id}>
      {unique.map((value) => (
        <option key={value} value={value} />
      ))}
    </datalist>
  );
}
