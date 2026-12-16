import Link from "@/components/plain-link";

import { LIST_WINDOW_MONTHS, listWindowStart } from "@/lib/meeting-data/window";

/** Keterangan jendela daftar (window.ts): rapat yang lebih lama dicari di Arsip Rapat (berpaginasi di server). */
export function ListWindowNotice() {
  const since = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date(listWindowStart()));

  return (
    <p className="mx-auto max-w-7xl px-1 pb-2 text-xs text-slate-600">
      Menampilkan rapat sejak {since} ({LIST_WINDOW_MONTHS} bulan terakhir) dan yang akan datang. Rapat yang lebih lama:{" "}
      <Link href="/archive" className="font-medium text-blue-700 underline underline-offset-2">Arsip Rapat</Link>.
    </p>
  );
}
