import { PageLoading } from "@/components/layout/page-loading";

/** Tampilan sementara detail rapat: data dibaca dari server dulu, jadi pengguna diberi tahu bahwa halaman sedang dimuat. */
export default function MeetingDetailLoading() {
  return (
    <PageLoading title="Memuat detail rapat…" detail="Mengambil agenda, peserta, kehadiran, dan tindak lanjutnya.">
      <div className="space-y-2">
        <div className="h-8 w-2/3 animate-pulse rounded-lg bg-slate-200" />
        <div className="h-4 w-1/3 animate-pulse rounded bg-slate-100" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-100" />)}
      </div>
      <div className="h-64 animate-pulse rounded-xl bg-slate-100" />
    </PageLoading>
  );
}
