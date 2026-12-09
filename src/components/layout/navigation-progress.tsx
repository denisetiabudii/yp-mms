"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import { busyMessage, labelOfControl } from "@/lib/busy-label";

/**
 * Penanda "sedang memuat" untuk semua penantian yang menunggu server:
 *  1. Berpindah halaman: garis di atas layar dan keterangan, seketika saat tautan internal diklik, hilang saat halaman tujuan tampil.
 *  2. Aksi simpan/kirim (Server Action): keterangan "Memproses…" bila server belum menjawab setelah sebentar (tanpa kedip
 *     untuk jawaban cepat), berlaku untuk semua tombol aksi tanpa perlu mengubah satu per satu.
 * Tanpa ini, penantian terasa seperti tombolnya tidak berfungsi dan pengguna buru-buru mengklik hal lain.
 */

const ACTION_DELAY_MS = 400;

export function NavigationProgress() {
  const pathname = usePathname();
  const [target, setTarget] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const lastControl = React.useRef<{ label: string | null; at: number }>({ label: null, at: 0 });
  const navigating = target !== null && target !== pathname;

  React.useEffect(() => {
    function onClick(event: MouseEvent) {
      // Ingat tombol yang terakhir ditekan: keterangan proses mengikuti tulisannya.
      lastControl.current = { label: labelOfControl(event.target as Element | null), at: Date.now() };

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

  // Server Action = permintaan POST dengan header Next-Action. Dihitung yang sedang berjalan.
  React.useEffect(() => {
    const original = window.fetch;
    let inFlight = 0;
    let timer: number | undefined;

    function settle() {
      inFlight = Math.max(0, inFlight - 1);

      if (inFlight === 0) {
        window.clearTimeout(timer);
        setBusy(null);
      }
    }

    window.fetch = function patched(input: RequestInfo | URL, init?: RequestInit) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));

      if (!headers.has("Next-Action")) return original.call(window, input, init);

      inFlight += 1;
      if (inFlight === 1) {
        // Tombol yang dipicu Enter (kirim formulir) tidak diklik: pakai tombol terakhir bila masih baru, selain itu pesan umum.
        const recent = Date.now() - lastControl.current.at < 15000 ? lastControl.current.label : null;

        timer = window.setTimeout(() => setBusy(busyMessage(recent)), ACTION_DELAY_MS);
      }

      return original.call(window, input, init).finally(settle);
    };

    return () => {
      window.fetch = original;
      window.clearTimeout(timer);
    };
  }, []);

  // Jaring pengaman: bila tujuan tidak pernah tercapai (galat, dibatalkan), penanda hilang sendiri.
  React.useEffect(() => {
    if (!navigating) return;

    const timer = window.setTimeout(() => setTarget(null), 20000);

    return () => window.clearTimeout(timer);
  }, [navigating]);

  if (!navigating && busy === null) return null;

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-0 z-[100]">
      <div className="h-1 w-full overflow-hidden bg-blue-100">
        <div className="h-full w-1/3 animate-[nav-progress_1.1s_ease-in-out_infinite] rounded-r bg-blue-600" />
      </div>
      <div className="mx-auto mt-2 w-fit max-w-[90vw] rounded-full border border-blue-200 bg-white px-4 py-1.5 text-center text-xs font-medium text-blue-800 shadow">
        {navigating ? "Memuat halaman… mohon tunggu" : busy}
      </div>
    </div>
  );
}
