"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

/**
 * Penanda "sedang memuat" saat berpindah halaman: garis di atas layar dan keterangan singkat, muncul seketika saat
 * tautan internal diklik dan hilang ketika halaman tujuan sudah tampil. Tanpa ini, halaman yang butuh waktu dari server
 * terasa seperti tombolnya tidak berfungsi dan pengguna buru-buru mengklik hal lain.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const [target, setTarget] = React.useState<string | null>(null);
  const loading = target !== null && target !== pathname;

  React.useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const anchor = (event.target as Element | null)?.closest("a[href]") as HTMLAnchorElement | null;

      if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;

      const url = new URL(anchor.href, window.location.href);

      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;

      setTarget(url.pathname);
    }

    document.addEventListener("click", onClick);

    return () => document.removeEventListener("click", onClick);
  }, []);

  // Jaring pengaman: bila tujuan tidak pernah tercapai (galat, dibatalkan), penanda hilang sendiri.
  React.useEffect(() => {
    if (!loading) return;

    const timer = window.setTimeout(() => setTarget(null), 20000);

    return () => window.clearTimeout(timer);
  }, [loading]);

  if (!loading) return null;

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-0 z-[100]">
      <div className="h-1 w-full overflow-hidden bg-blue-100">
        <div className="h-full w-1/3 animate-[nav-progress_1.1s_ease-in-out_infinite] rounded-r bg-blue-600" />
      </div>
      <div className="mx-auto mt-2 w-fit rounded-full border border-blue-200 bg-white px-4 py-1.5 text-xs font-medium text-blue-800 shadow">Memuat halaman… mohon tunggu</div>
    </div>
  );
}
