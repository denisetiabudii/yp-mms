/** Mode Demo tidak menyimpan pengajuan; halaman ini hanya menjelaskan alurnya. */
export default function DemoMeetingRequestsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Pengajuan Rapat</h1>
      <p className="text-sm text-slate-600">
        Rapat di dalam sebuah unit dibuat sendiri oleh unit itu. Rapat yang melibatkan unit lain diajukan oleh pengelola unit, lalu dijadwalkan atau ditolak oleh tingkat grup.
      </p>
      <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        Pengajuan rapat belum disimulasikan di Mode Demo. Cobalah di aplikasi asli.
      </p>
    </div>
  );
}
