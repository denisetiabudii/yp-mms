"use client";

import * as React from "react";
import { X } from "lucide-react";

import { acquireScrollLock } from "@/components/feedback/scroll-lock";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/minutes";
import type { Notification } from "@/lib/notifications";
import type { NotificationTarget } from "@/lib/notification-target";

/**
 * Rincian satu notifikasi. Membuka rincian TIDAK menandai dibaca dan TIDAK berpindah halaman: pengguna memilih sendiri
 * "Tandai Sudah Dibaca"/"Tandai Belum Dibaca", "Lakukan Tindakan" (hanya bila tujuan sah dan berwenang), atau "Tutup".
 * Esc atau klik latar menutup; fokus terjebak di dalam dialog dan dikembalikan ke baris pemicu.
 */
export function NotificationDetail({
  notification,
  read,
  target,
  onClose,
  onToggleRead,
  onAct,
}: {
  notification: Notification;
  read: boolean;
  target: NotificationTarget;
  onClose: () => void;
  onToggleRead: () => void;
  onAct: () => void;
}) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const titleId = React.useId();
  const bodyId = React.useId();

  React.useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const unlockScroll = acquireScrollLock();

    closeRef.current?.focus();

    const buttons = () => Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? []);

    const onKey = (event: KeyboardEvent) => {
      // Selama umpan balik modal tampil, hanya ia yang menerima papan ketik.
      if (document.querySelector("[data-feedback-modal]")) return;

      if (event.key === "Escape") {
        onClose();

        return;
      }

      if (event.key !== "Tab") return;

      const list = buttons();

      if (list.length === 0) return;

      const first = list[0];
      const last = list[list.length - 1];

      if (!panelRef.current?.contains(document.activeElement) || (event.shiftKey && document.activeElement === first)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    // Setelah umpan balik ditutup, fokus kembali ke dalam dialog (bukan ke latar).
    const onFocusIn = (event: FocusEvent) => {
      if (document.querySelector("[data-feedback-modal]")) return;
      if (!panelRef.current?.contains(event.target as Node)) closeRef.current?.focus();
    };

    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocusIn);

    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocusIn);
      unlockScroll();
      requestAnimationFrame(() => {
        if (previous && document.contains(previous)) previous.focus();
      });
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[100] flex touch-none items-end justify-center overscroll-contain bg-slate-900/60 p-0 sm:items-center sm:p-4" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={panelRef}
        data-modal-scroll=""
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className="max-h-[90dvh] w-full max-w-lg touch-pan-y overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">{notification.category}</Badge>
              {notification.urgent && <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700">Penting</Badge>}
              <Badge variant="outline" className={read ? "border-slate-200 bg-slate-50 text-slate-600" : "border-blue-300 bg-blue-100 text-blue-800"}>{read ? "Sudah dibaca" : "Belum dibaca"}</Badge>
            </div>
            <h2 id={titleId} className="mt-3 break-words text-lg font-bold text-slate-900">{notification.title}</h2>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Tutup rincian notifikasi" title="Tutup" className="shrink-0 rounded-lg p-1.5 btn-neutral">
            <X className="size-4" />
          </button>
        </div>

        <p id={bodyId} className="mt-3 break-words text-sm leading-6 text-slate-700">{notification.body}</p>
        <p className="mt-2 text-xs text-slate-500">{formatDateTime(notification.at)}</p>

        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm" aria-label="Informasi terkait">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Informasi terkait</p>
          {target.ok ? (
            <>
              <p className="mt-1 break-words font-medium text-slate-900">{target.typeLabel}: {target.label}</p>
              {target.context && <p className="mt-0.5 text-xs text-slate-600">{target.context}</p>}
            </>
          ) : (
            <p role="note" className="mt-1 text-slate-700">{target.message}</p>
          )}
        </div>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-medium btn-neutral">
            Tutup
          </button>
          <button type="button" onClick={onToggleRead} className="inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-medium btn-info">
            {read ? "Tandai Belum Dibaca" : "Tandai Sudah Dibaca"}
          </button>
          {target.ok && (
            <button type="button" onClick={onAct} className="inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-medium btn-primary">
              Lakukan Tindakan
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
