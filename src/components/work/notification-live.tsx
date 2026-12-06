"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";

import { createBrowserSupabase } from "@/lib/supabase/client";

/**
 * Notifikasi masuk secara real-time (Supabase Realtime, tabel notifications, RLS: hanya milik sendiri dan hanya yang masih boleh
 * dilihat). Menyegarkan angka lonceng tanpa memuat ulang halaman dan menampilkan pemberitahuan kecil yang dapat ditutup serta
 * diumumkan ke pembaca layar. Tidak memuat judul rapat atau isi apa pun; isinya dibuka dari pusat notifikasi.
 */
export function NotificationLive({ userId }: { userId: string }) {
  const router = useRouter();
  const [count, setCount] = React.useState(0);

  React.useEffect(() => {
    const supabase = createBrowserSupabase();

    if (!supabase) return;

    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    void (async () => {
      await supabase.auth.getSession();
      await supabase.realtime.setAuth();

      if (cancelled) return;

      channel = supabase
        .channel(`notifications:${userId}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `recipient_id=eq.${userId}` }, () => {
          setCount((n) => n + 1);
          router.refresh();
        })
        .subscribe();
    })();

    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [userId, router]);

  return (
    <>
      <p aria-live="polite" role="status" className="sr-only">{count > 0 ? `${count} notifikasi baru.` : ""}</p>
      {count > 0 && (
        <button type="button" onClick={() => { setCount(0); router.push("/notifications"); }} className="fixed bottom-4 left-4 z-[140] flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 shadow-lg hover:bg-blue-50">
          <Bell className="size-4 text-blue-600" aria-hidden />
          {count === 1 ? "1 notifikasi baru" : `${count} notifikasi baru`}
        </button>
      )}
    </>
  );
}
