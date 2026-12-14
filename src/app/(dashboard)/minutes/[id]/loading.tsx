import { PageLoading } from "@/components/layout/page-loading";

/** Tampilan sementara detail notulen: data notulen, versi, dan riwayat dibaca dari server dulu. */
export default function MinuteDetailLoading() {
  return (
    <PageLoading title="Memuat notulen…" detail="Mengambil isi notulen, versi, dan riwayat tinjauannya.">
      <div className="space-y-2">
        <div className="h-4 w-32 animate-pulse rounded bg-slate-100" />
        <div className="h-8 w-2/3 animate-pulse rounded-lg bg-slate-200" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <div className="h-48 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-64 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-40 animate-pulse rounded-xl bg-slate-100" />
        </div>
        <div className="space-y-6">
          <div className="h-32 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-40 animate-pulse rounded-xl bg-slate-100" />
        </div>
      </div>
    </PageLoading>
  );
}
