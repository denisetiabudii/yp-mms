"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { createBrowserSupabase } from "@/lib/supabase/client";

type Notice = { id: string; message: string };

/**
 * Pemberitahuan perubahan akun secara real-time (Supabase Realtime, tabel account_notices, RLS: hanya milik sendiri).
 * Sesi diakhiri di database pada transaksi yang sama dengan perubahan akun, jadi pesan ini ditulis di basis data lebih dulu
 * dan teksnya akurat (peran lama dan baru, jumlah pekerjaan tersimpan). Tidak memuat judul rapat atau isi apa pun.
 * Pengguna menekan tombol untuk masuk kembali; tidak ada pengalihan paksa yang memotong bacaan.
 */
export function AccountNoticeListener({ userId }: { userId: string }) {
  const router = useRouter();
  const [notice, setNotice] = React.useState<Notice | null>(null);
  const button = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    const supabase = createBrowserSupabase();

    if (!supabase) return;

    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    // Token sesi dimuat dari cookie lebih dulu; tanpa ini kanal bergabung sebagai anonim dan RLS menyaring semua baris.
    void (async () => {
      await supabase.auth.getSession();
      await supabase.realtime.setAuth();

      if (cancelled) return;

      channel = supabase
        .channel(`account-notices:${userId}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "account_notices", filter: `recipient_id=eq.${userId}` }, (payload) => {
          const row = payload.new as { id?: unknown; message?: unknown };

          if (typeof row.id === "string" && typeof row.message === "string") setNotice({ id: row.id, message: row.message });
        })
        .subscribe();
    })();

    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [userId]);

  React.useEffect(() => {
    if (notice) button.current?.focus();
  }, [notice]);

  if (!notice) return null;

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/50 p-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="account-notice-title" aria-describedby="account-notice-text" className="w-full max-w-md space-y-4 rounded-xl border border-amber-200 bg-white p-6 shadow-xl">
        <h2 id="account-notice-title" className="text-base font-semibold text-slate-900">Sesi Anda diakhiri</h2>
        <p id="account-notice-text" className="text-sm leading-6 text-slate-700">{notice.message}</p>
        <button ref={button} type="button" className="inline-flex h-9 items-center justify-center rounded-lg px-4 text-sm font-medium btn-primary" onClick={() => router.replace("/login?reason=session-revoked")}>
          Masuk kembali
        </button>
      </div>
    </div>
  );
}
