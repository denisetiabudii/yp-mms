"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, Clock, Info, XCircle } from "lucide-react";

import type { FeedbackItem, FeedbackTone } from "@/components/feedback/feedback-queue";
import { lockBackground } from "@/components/feedback/modal-lock";
import { acquireScrollLock } from "@/components/feedback/scroll-lock";

const TONE: Record<FeedbackTone, { title: string; Icon: typeof Info; ring: string; icon: string; chip: string }> = {
  success: { title: "Berhasil", Icon: CheckCircle2, ring: "border-emerald-300", icon: "text-emerald-600", chip: "bg-emerald-100" },
  error: { title: "Tidak berhasil", Icon: XCircle, ring: "border-red-300", icon: "text-red-600", chip: "bg-red-100" },
  warning: { title: "Perhatian", Icon: AlertTriangle, ring: "border-amber-300", icon: "text-amber-600", chip: "bg-amber-100" },
  waiting: { title: "Menunggu persetujuan", Icon: Clock, ring: "border-amber-300", icon: "text-amber-600", chip: "bg-amber-100" },
  info: { title: "Informasi", Icon: Info, ring: "border-blue-300", icon: "text-blue-600", chip: "bg-blue-100" },
};

/**
 * Umpan balik modal di TENGAH layar (Mode Demo). Satu-satunya elemen interaktif selama tampil:
 *  - latar (semua saudara <body>) dibuat `inert` + aria-hidden, gulir dokumen ditahan;
 *  - fokus pindah ke tombol "Mengerti" dan dipulihkan ke elemen sebelumnya setelah ditutup;
 *  - TIDAK menutup sendiri, TIDAK menutup lewat klik latar, TIDAK menutup lewat Escape: hanya tombol "Mengerti".
 */
export function FeedbackModal({ item, pending, onAcknowledge }: { item: FeedbackItem | null; pending: number; onAcknowledge: () => void }) {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const open = !!item;
  const titleId = React.useId();
  const descId = React.useId();

  React.useEffect(() => {
    if (!open) return;

    const host = hostRef.current;
    const previous = document.activeElement as HTMLElement | null;
    const siblings = Array.from(document.body.children).filter((el) => el !== host && el.tagName !== "SCRIPT");
    const unlockBackground = lockBackground(siblings);
    const unlockScroll = acquireScrollLock();

    buttonRef.current?.focus();

    // Papan ketik: hanya modal yang menerima tombol. Escape tidak menutup; Tab tetap di tombol (satu-satunya yang dapat difokus).
    const onKey = (event: KeyboardEvent) => {
      const inside = !!host?.contains(event.target as Node);

      if (event.key === "Tab") {
        event.preventDefault();
        buttonRef.current?.focus();
        return;
      }

      if (event.key === "Escape" || !inside) {
        event.preventDefault();
        event.stopPropagation();
        buttonRef.current?.focus();
      }
    };

    window.addEventListener("keydown", onKey, true);

    return () => {
      window.removeEventListener("keydown", onKey, true);
      unlockBackground();
      unlockScroll();

      // Pulihkan fokus setelah `inert` dilepas (bila elemen sebelumnya masih ada di dokumen).
      requestAnimationFrame(() => {
        if (previous && document.contains(previous)) {
          previous.focus();
          return;
        }

        // Elemen pemicu sudah tidak ada (mis. tombol berganti setelah status berubah): fokus ke area konten utama.
        const main = document.querySelector<HTMLElement>("main");

        if (main) {
          main.tabIndex = -1;
          main.focus({ preventScroll: true });
        }
      });
    };
  }, [open]);

  if (!item || typeof document === "undefined") return null;

  const tone = TONE[item.tone];

  return createPortal(
    <div ref={hostRef} data-feedback-modal="" className="fixed inset-0 z-[300] flex touch-none items-center justify-center overscroll-contain bg-black/60 p-4">
      <div
        role={item.tone === "error" ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-tone={item.tone}
        data-modal-scroll=""
        className={`max-h-[90dvh] w-full max-w-sm touch-pan-y overflow-y-auto overscroll-contain rounded-2xl border-2 bg-white p-6 text-center shadow-2xl ${tone.ring}`}
      >
        <span className={`mx-auto flex size-14 items-center justify-center rounded-full ${tone.chip}`}>
          <tone.Icon className={`size-8 ${tone.icon}`} aria-hidden="true" />
        </span>
        <h2 id={titleId} className="mt-4 text-lg font-bold text-slate-900">
          {tone.title}
        </h2>
        <p id={descId} className="mt-2 break-words text-sm leading-6 text-slate-700">
          {item.message}
        </p>
        {pending > 0 && <p className="mt-2 text-xs text-slate-500">Masih ada {pending} pemberitahuan berikutnya.</p>}
        <button ref={buttonRef} type="button" onClick={onAcknowledge} className="mt-6 inline-flex h-11 w-full items-center justify-center rounded-lg text-sm font-semibold btn-primary">
          Mengerti
        </button>
      </div>
    </div>,
    document.body,
  );
}
