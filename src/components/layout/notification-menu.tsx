"use client";

import * as React from "react";
import Link from "@/components/plain-link";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";

import { useAppPathname } from "@/components/app-path";
import { useToast } from "@/components/feedback/toast-provider";
import type { NotificationPreview } from "@/lib/notification-preview";

const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Lonceng notifikasi: menekannya membuka popup, bukan pindah halaman. Tiap baris dibuka untuk melihat rinciannya dan tombol tujuannya;
 * "Lihat semua notifikasi" menuju halaman penuh. Membuka rincian tidak menandai dibaca; menekan tombol tujuan menandainya.
 */
export function NotificationMenu({ unreadCount, active, load, onRead, allHref, toHref, children }: {
  unreadCount: number;
  active: boolean;
  load: () => Promise<NotificationPreview | null>;
  onRead: (ids: string[], read: boolean) => Promise<unknown>;
  allHref: string;
  toHref: (path: string) => string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const toast = useToast();
  const pathname = useAppPathname();
  // Terbuka hanya selama halaman masih sama: berpindah halaman menutupnya tanpa effect.
  const [openedAt, setOpenedAt] = React.useState<string | null>(null);
  const open = openedAt === pathname;
  const [data, setData] = React.useState<NotificationPreview | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const box = React.useRef<HTMLDivElement>(null);
  const button = React.useRef<HTMLButtonElement>(null);

  const toggle = () => {
    if (open) return setOpenedAt(null);

    setOpenedAt(pathname);
    setFailed(false);
    load().then((found) => (found ? setData(found) : setFailed(true)), () => setFailed(true));
  };

  React.useEffect(() => {
    if (!open) return;

    const outside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpenedAt(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenedAt(null);
        button.current?.focus();
      }
    };

    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);

    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const go = (id: string, read: boolean, path: string, note?: string) => {
    if (!read) void onRead([id], true);
    setOpenedAt(null);
    router.push(toHref(path));
    if (note) toast.info(note);
  };

  const unread = data?.unread ?? unreadCount;

  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="notification-menu"
        aria-label={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"}
        className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition-all hover:bg-[#FFFBEB] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ffca55] sm:h-10 sm:w-10 ${open || active ? "bg-[#FFF7DB]" : "bg-transparent"}`}
      >
        {children}
      </button>

      {open && (
        <div id="notification-menu" className="fixed inset-x-2 top-[4.25rem] z-[70] flex max-h-[calc(100svh-5rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_16px_40px_rgba(15,23,42,0.18)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <p className="text-sm font-bold text-slate-900">Notifikasi</p>
            {unread > 0 && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">{unread} belum dibaca</span>}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto" aria-live="polite">
            {failed ? (
              <p className="px-4 py-6 text-sm text-slate-600">Notifikasi belum dapat dimuat. Buka halaman notifikasi.</p>
            ) : !data ? (
              <p className="px-4 py-6 text-sm text-slate-600">Memuat notifikasi…</p>
            ) : data.items.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-600">Belum ada notifikasi.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.items.map((item) => (
                  <li key={item.id}>
                    <button type="button" aria-expanded={expanded === item.id} onClick={() => setExpanded(expanded === item.id ? null : item.id)} className="flex w-full items-start gap-2.5 px-4 py-3 text-left hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50">
                      <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${item.read ? "bg-transparent" : "bg-blue-600"}`} />
                      <span className="min-w-0 flex-1">
                        <span className={`line-clamp-2 text-sm ${item.read ? "font-medium text-slate-700" : "font-bold text-slate-900"}`}>{item.title}</span>
                        <span className="block text-xs text-slate-500">{when(item.at)}{item.read ? "" : " · belum dibaca"}</span>
                      </span>
                      <ChevronDown aria-hidden="true" className={`mt-1 size-4 shrink-0 text-slate-500 transition-transform ${expanded === item.id ? "rotate-180" : ""}`} />
                    </button>
                    {expanded === item.id && (
                      <div className="space-y-2 px-4 pb-3 pl-8">
                        <p className="break-words text-sm text-slate-700">{item.body}</p>
                        {item.note && <p role="note" className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800">{item.note}</p>}
                        <div className="flex flex-wrap gap-2">
                          {item.links.map((link) => (
                            <button key={`${link.href}-${link.label}`} type="button" onClick={() => go(item.id, item.read, link.href, item.note)} className="inline-flex min-h-8 items-center rounded-lg px-3 py-1 text-left text-xs font-medium btn-primary">
                              {link.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link prefetch={false} href={allHref} onClick={() => setOpenedAt(null)} className="border-t border-slate-200 px-4 py-3 text-center text-sm font-semibold text-blue-700 hover:bg-slate-50">
            Lihat semua notifikasi
          </Link>
        </div>
      )}
    </div>
  );
}
