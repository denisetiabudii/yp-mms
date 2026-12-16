import Link from "@/components/plain-link";
import { CheckCircle2 } from "lucide-react";

const primary = "inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium disabled:opacity-60 btn-primary";
const secondary = "inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium";

/**
 * Konfirmasi rapat dibuat. Ditampilkan dari URL (?created=<id>) agar tetap ada walaupun halaman dirender ulang server
 * setelah penyimpanan (sebelumnya pesan dapat hilang bila halaman berganti ke pilihan draf atau formulir kosong).
 */
export function MeetingCreated({ id }: { id: string }) {
  return (
    <div role="status" className="mx-auto max-w-3xl space-y-4 rounded-xl border border-emerald-200 bg-emerald-50 p-6">
      <p className="flex items-center gap-2 text-base font-semibold text-emerald-900"><CheckCircle2 className="size-5" />Rapat berhasil dibuat.</p>
      <p className="text-sm text-emerald-900">Rapat tersimpan di database. Peserta ditetapkan dan jejak audit dicatat.</p>
      <div className="flex flex-wrap gap-2">
        <Link href={`/meetings/${id}`} className={primary}>Buka rapat</Link>
        <Link href="/meetings" className={`${secondary} btn-neutral`}>Kembali ke daftar</Link>
        <Link href="/meetings/new" className={`${secondary} btn-create`}>Buat rapat lain</Link>
      </div>
    </div>
  );
}
