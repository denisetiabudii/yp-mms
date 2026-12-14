"use client";

import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/minutes";
import type { Notification } from "@/lib/notifications";
import type { NotificationTarget } from "@/lib/notification-target";

/**
 * Rincian satu notifikasi, ditampilkan SEJAJAR di dalam kartunya saat kartu dibuka (bukan dialog modal).
 * Membuka atau menutup rincian TIDAK menandai dibaca dan TIDAK berpindah halaman (juga tidak mengubah status insiden
 * keamanan apa pun): pengguna memilih sendiri "Tandai Sudah Dibaca"/"Tandai Belum Dibaca", tombol tindakan bernama (hanya bila
 * penerima memang dapat melakukannya sekarang; notifikasi informasi tidak punya tombol), atau "Ciutkan".
 */
export function NotificationDetail({
  id,
  labelledBy,
  notification,
  read,
  target,
  showTarget = true,
  action,
  onCollapse,
  onToggleRead,
  onAct,
}: {
  id: string;
  labelledBy: string;
  notification: Notification;
  read: boolean;
  target: NotificationTarget;
  /** false bila notifikasi sudah punya tombol tujuan sendiri di kartunya. */
  showTarget?: boolean;
  /** Label tindakan spesifik; kosong = notifikasi informasi (tanpa tombol tindakan). */
  action?: string | null;
  onCollapse: () => void;
  onToggleRead: () => void;
  onAct: () => void;
}) {
  return (
    <div id={id} role="region" aria-labelledby={labelledBy} data-notification-detail="" className="min-w-0 border-t border-slate-100 px-4 pb-4 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">{notification.category}</Badge>
        {notification.urgent && <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700">Penting</Badge>}
        <Badge variant="outline" className={read ? "border-slate-200 bg-slate-50 text-slate-600" : "border-blue-300 bg-blue-100 text-blue-800"}>{read ? "Sudah dibaca" : "Belum dibaca"}</Badge>
      </div>

      <p className="mt-3 break-words text-sm leading-6 text-slate-700">{notification.body}</p>
      <p className="mt-2 text-xs text-slate-500">{formatDateTime(notification.at)}</p>
      {notification.note && <p role="note" className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">{notification.note}</p>}

      {showTarget && <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm" aria-label="Informasi terkait">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Informasi terkait</p>
        {target.ok ? (
          <>
            <p className="mt-1 break-words font-medium text-slate-900">{target.typeLabel}: {target.label}</p>
            {target.context && <p className="mt-0.5 break-words text-xs text-slate-600">{target.context}</p>}
          </>
        ) : (
          <p role="note" className="mt-1 text-slate-700">{target.message}</p>
        )}
      </div>}

      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCollapse} className="inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-medium btn-neutral">
          Ciutkan
        </button>
        <button type="button" onClick={onToggleRead} className="inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-medium btn-info">
          {read ? "Tandai Belum Dibaca" : "Tandai Sudah Dibaca"}
        </button>
        {target.ok && action && (
          <button type="button" onClick={onAct} className="inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-medium btn-primary">
            {action}
          </button>
        )}
      </div>
      {showTarget && target.ok && !action && (
        <p className="mt-3 text-right text-xs text-slate-600">
          {notification.note ? "" : "Notifikasi ini hanya informasi; tidak ada tindakan yang diminta dari Anda. "}
          <button type="button" onClick={onAct} className="font-medium text-blue-700 underline-offset-2 hover:underline">Lihat {target.typeLabel}</button>
        </p>
      )}
      {showTarget && !target.ok && notification.note && (
        <p className="mt-3 text-right text-xs">
          <button type="button" onClick={onAct} className="font-medium text-blue-700 underline-offset-2 hover:underline">Buka daftarnya</button>
        </p>
      )}
    </div>
  );
}
