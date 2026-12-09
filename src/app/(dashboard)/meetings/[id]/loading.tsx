/** Tampilan sementara detail rapat: data dibaca dari server dulu, jadi pengguna diberi tahu bahwa halaman sedang dimuat. */
export default function MeetingDetailLoading() {
  return (
    <div role="status" aria-busy="true" className="space-y-6">
      <p className="text-sm font-medium text-blue-800">Memuat detail rapat… mohon tunggu sebentar.</p>
      <div className="space-y-2">
        <div className="h-8 w-2/3 animate-pulse rounded-lg bg-slate-200" />
        <div className="h-4 w-1/3 animate-pulse rounded bg-slate-100" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-100" />)}
      </div>
      <div className="h-64 animate-pulse rounded-xl bg-slate-100" />
    </div>
  );
}
