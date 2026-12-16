"use client";

import * as React from "react";
import Link from "@/components/plain-link";
import { usePathname, useRouter } from "next/navigation";
import { KeyRound, X } from "lucide-react";

import { createBrowserSupabase } from "@/lib/supabase/client";

/**
 * Super Admin: permintaan akses sementara yang menunggu keputusan. `pending` dihitung server (temp_access_pending) pada
 * setiap render layout; Supabase Realtime (tabel temp_access, RLS: hanya Super Admin yang menerima baris) memicu render ulang
 * saat ada permintaan baru atau keputusan, sehingga angka dan banner selalu mengikuti basis data tanpa memuat ulang halaman.
 * Pesan tidak memuat nama rapat, alasan, atau isi apa pun.
 */
export function AccessRequestAlert({ pending, userId }: { pending: number; userId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [announce, setAnnounce] = React.useState("");
  const [dismissedAt, setDismissedAt] = React.useState(0);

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
        .channel(`access-requests:${userId}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "temp_access" }, () => {
          setAnnounce("Ada permintaan akses sementara baru.");
          setDismissedAt(0);
          router.refresh();
        })
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "temp_access" }, () => router.refresh())
        .subscribe();
    })();

    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [userId, router]);

  const onPage = pathname.startsWith("/users/access-requests");
  const hidden = onPage || pending <= 0 || dismissedAt === pending;

  return (
    <>
      <p aria-live="polite" role="status" className="sr-only">{announce}</p>
      {!hidden && (
        <div className="fixed right-4 bottom-4 z-[150] flex w-[22rem] max-w-[calc(100vw-2rem)] items-start gap-3 rounded-xl border border-amber-200 bg-white p-4 shadow-lg">
          <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-700" />
          <div className="flex-1 space-y-2 text-sm">
            <p className="font-medium text-slate-900">{pending === 1 ? "1 permintaan akses sementara menunggu keputusan" : `${pending} permintaan akses sementara menunggu keputusan`}</p>
            <Link href="/users/access-requests" className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium btn-primary">Tinjau</Link>
          </div>
          <button type="button" aria-label="Tutup pemberitahuan" className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => setDismissedAt(pending)}>
            <X className="size-4" />
          </button>
        </div>
      )}
    </>
  );
}
