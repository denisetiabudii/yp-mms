"use client";

import "@bprogress/core/css";

import * as React from "react";
import { BProgress } from "@bprogress/core";
import { usePathname } from "next/navigation";

import { actionKind, busyMessage, labelOfControl } from "@/lib/busy-label";

/**
 * Penanda "sedang memuat" untuk semua penantian yang menunggu server, tanpa mengubah tiap tombol:
 *  1. Berpindah halaman, baik lewat tautan maupun lewat kode (hasil pencarian, notifikasi, dst.): garis di atas layar
 *     dan keterangan, hilang saat halaman tujuan tampil.
 *  2. Aksi simpan/kirim (Server Action) yang dipicu pengguna: keterangan sesuai tombol ("Menyimpan nama…") bila server
 *     belum menjawab setelah sebentar. Penyimpanan otomatis (draf) tidak ikut, supaya tidak berkedip saat mengetik.
 */

const ACTION_DELAY_MS = 400;
/** Server benar-benar lambat: selain keterangan di atas, tampilkan layar tunggu di tengah (mencegah klik ulang). */
const SLOW_MS = 1200;
/** Aksi dianggap dipicu pengguna bila terjadi tak lama setelah klik atau kirim formulir. */
const USER_TRIGGER_MS = 3000;

export function NavigationProgress() {
  const pathname = usePathname();
  const [target, setTarget] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const lastControl = React.useRef<{ label: string | null; at: number; button: HTMLElement | null }>({ label: null, at: 0, button: null });
  const navigating = target !== null && target !== pathname;
  const [slow, setSlow] = React.useState(false);
  const working = busy !== null;
  const loading = navigating || working;

  React.useEffect(() => {
    if (!loading) return;

    BProgress.configure({ showSpinner: false });
    BProgress.start();

    return () => {
      BProgress.done();
    };
  }, [loading]);

  React.useEffect(() => {
    if (!working) return;

    const timer = window.setTimeout(() => setSlow(true), SLOW_MS - ACTION_DELAY_MS);

    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [working]);

  React.useEffect(() => {
    const remember = (control: Element | null) => {
      const button = (control?.closest("button, [role='button'], input[type='submit']") as HTMLElement | null) ?? null;

      lastControl.current = { label: labelOfControl(control), at: Date.now(), button };
    };

    function onClick(event: MouseEvent) {
      remember(event.target as Element | null);

      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const anchor = (event.target as Element | null)?.closest("a[href]") as HTMLAnchorElement | null;

      if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;

      const url = new URL(anchor.href, window.location.href);

      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;

      setTarget(url.pathname);
    }

    // Formulir yang dikirim dengan Enter: ambil tulisan tombol kirimnya.
    function onSubmit(event: SubmitEvent) {
      remember((event.submitter as Element | null) ?? (event.target as Element | null));
    }

    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit, true);

    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, []);

  // Dua jenis permintaan Next.js dipantau lewat fetch: Server Action (header Next-Action) dan perpindahan halaman
  // (header RSC tanpa Next-Router-Prefetch, ke alamat yang berbeda dari halaman sekarang).
  React.useEffect(() => {
    const original = window.fetch;
    let actionsInFlight = 0;
    let actionTimer: number | undefined;
    const animated = new Set<HTMLElement>();

    // Tombol pemicu beranimasi sesuai jenis aksinya sampai server menjawab (gaya di globals.css).
    function animate(button: HTMLElement | null, label: string | null) {
      if (!button?.isConnected) return;

      button.setAttribute("data-loading", actionKind(label));
      button.setAttribute("aria-busy", "true");
      animated.add(button);
    }

    function actionSettled() {
      actionsInFlight = Math.max(0, actionsInFlight - 1);

      if (actionsInFlight === 0) {
        window.clearTimeout(actionTimer);
        setBusy(null);

        for (const button of animated) {
          button.removeAttribute("data-loading");
          button.removeAttribute("aria-busy");
        }
        animated.clear();
      }
    }

    window.fetch = function patched(input: RequestInfo | URL, init?: RequestInit) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));

      if (headers.has("Next-Action")) {
        const recent = lastControl.current;
        const triggered = Date.now() - recent.at < USER_TRIGGER_MS;

        if (!triggered) return original.call(window, input, init);

        actionsInFlight += 1;
        animate(recent.button, recent.label);
        if (actionsInFlight === 1) actionTimer = window.setTimeout(() => setBusy(busyMessage(recent.label)), ACTION_DELAY_MS);

        return original.call(window, input, init).finally(actionSettled);
      }

      if (headers.get("RSC") === "1" && !headers.has("Next-Router-Prefetch")) {
        try {
          const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);

          if (url.origin === window.location.origin && url.pathname !== window.location.pathname) setTarget(url.pathname);
        } catch {
          /* alamat tidak dapat dibaca: abaikan */
        }
      }

      // Unggahan berkas langsung dari peramban ke penyimpanan (bukan Server Action).
      const address = input instanceof Request ? input.url : String(input);
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      const last = lastControl.current;

      if (method !== "GET" && address.includes("/storage/v1/") && Date.now() - last.at < USER_TRIGGER_MS) {
        actionsInFlight += 1;
        animate(last.button, "Unggah");
        if (actionsInFlight === 1) actionTimer = window.setTimeout(() => setBusy(busyMessage(last.label)), ACTION_DELAY_MS);

        return original.call(window, input, init).finally(actionSettled);
      }

      return original.call(window, input, init);
    };

    return () => {
      window.fetch = original;
      window.clearTimeout(actionTimer);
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
      <div className="mx-auto mt-2 w-fit max-w-[90vw] rounded-full border border-blue-200 bg-white px-4 py-1.5 text-center text-xs font-medium text-blue-800 shadow">
        {navigating ? "Memuat halaman… mohon tunggu" : busy}
      </div>
      {!navigating && slow && (
        <div className="pointer-events-auto fixed inset-0 -z-10 flex items-center justify-center bg-slate-900/30 p-4">
          <div className="flex max-w-sm items-center gap-3 rounded-xl bg-white px-5 py-4 text-sm font-medium text-slate-800 shadow-xl">
            <span className="size-5 shrink-0 animate-spin rounded-full border-2 border-blue-200 border-t-blue-600" aria-hidden />
            <span>{busy}<span className="mt-0.5 block text-xs font-normal text-slate-500">Server sedang lambat. Jangan tutup halaman ini.</span></span>
          </div>
        </div>
      )}
    </div>
  );
}
