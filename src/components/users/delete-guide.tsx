import Link from "@/components/app-link";

export type OpenWork = { kind: string; total: number };

/** Siapa menyelesaikan apa, dan di mana (jenis mengikuti account_open_work di database). */
const HOW: Record<string, string> = {
  "rapat dipimpin": "Buka rapatnya, pilih Ubah, lalu ganti Pemimpin rapat (dilakukan penanggung jawab rapat).",
  "rapat ditanggungjawabi": "Di halaman rapat, pindahkan penanggung jawab utama ke orang lain. Bila pemiliknya tidak bisa, gunakan Koordinasi Rapat.",
  "tindak lanjut sebagai PIC": "Selesaikan tugasnya, atau alihkan PIC di halaman tugas (oleh pemberi tugas atau pimpinan rapat).",
  "tindak lanjut sebagai pemverifikasi": "Verifikasi tugas yang menunggu, atau selesaikan/batalkan tugasnya.",
};

const step = "rounded-lg border border-slate-200 bg-white p-3";

/** Urutan yang harus dilakukan sebelum sebuah akun dapat dihapus. */
export function DeleteGuide({ name, work, pending, onAsk }: { name: string; work: OpenWork[] | null; pending: boolean; onAsk: () => void }) {
  return (
    <ol aria-label={`Langkah menghapus akun ${name}`} className="space-y-2 text-xs leading-5 text-slate-700">
      <li className={step}>
        <p className="font-semibold text-slate-800">1. Selesaikan atau serahkan pekerjaan yang masih berjalan</p>
        {work === null ? (
          <p className="text-slate-500">Memeriksa pekerjaan akun ini…</p>
        ) : work.length === 0 ? (
          <p className="text-emerald-700">✓ Tidak ada pekerjaan berjalan. Lanjut ke langkah 2.</p>
        ) : (
          <>
            <ul className="mt-1 space-y-1">
              {work.map((w) => (
                <li key={w.kind}>
                  <span className="font-medium text-red-700">{w.total} {w.kind}</span> — {HOW[w.kind] ?? "Selesaikan atau serahkan."}
                </li>
              ))}
            </ul>
            <button type="button" disabled={pending} onClick={onAsk} className="mt-2 inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-primary">
              Minta {name} menyelesaikan (dikirim dengan tombol ke tiap pekerjaan)
            </button>
          </>
        )}
      </li>
      <li className={step}>
        <p className="font-semibold text-slate-800">2. Tekan Hapus permanen untuk meminta persetujuan CEO</p>
        <p>Permintaan terkirim otomatis. Pantau di <Link href="/persetujuan-admin" className="font-medium text-blue-700 hover:underline">Persetujuan Admin</Link>. Akun baru yang belum pernah ditugaskan langsung terhapus tanpa persetujuan.</p>
      </li>
      <li className={step}>
        <p className="font-semibold text-slate-800">3. Setelah disetujui, tekan Hapus permanen sekali lagi (dalam 30 menit)</p>
      </li>
    </ol>
  );
}
