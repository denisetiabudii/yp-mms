import * as React from "react";

/**
 * Panel samping halaman detail (340px). Layar lebar (xl): tetap di tepi kanan seperti sidebar kiri, tidak ikut bergeser saat halaman
 * digulir, dan menggulir sendiri bila isinya panjang. Halaman pemakainya WAJIB memberi ruang `xl:pr-[364px]` pada seluruh isinya
 * (judul, banner, dan kisi) supaya tidak ada bagian yang tertutup panel. Layar sempit: mengalir biasa di bawah isi.
 * (sticky tidak dipakai: penggulir halaman ini adalah <main>.)
 */
export function SideRail({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-6 xl:contents">
      <div className="space-y-6 xl:fixed xl:bottom-6 xl:right-6 xl:top-[5.5rem] xl:w-[340px] xl:overflow-y-auto xl:pb-1 xl:pl-1 xl:pr-2">{children}</div>
    </div>
  );
}
