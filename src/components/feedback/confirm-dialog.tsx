"use client";

import * as React from "react";
import { AlertTriangle } from "lucide-react";

import { createConfirmFlow } from "@/components/feedback/confirm-flow";
import { acquireScrollLock } from "@/components/feedback/scroll-lock";

/**
 * Dialog konfirmasi aksi merusak (Mode Demo dan Produksi): menyebut rekaman yang terdampak, peringatan, tombol "Batal" (abu-abu) dan
 * tombol aksi (merah). Esc atau klik latar = batal; fokus awal pada "Batal" agar Enter tidak menjalankan aksi tanpa sengaja.
 */
export function ConfirmDialog({
  open,
  title,
  itemLabel,
  warning,
  confirmLabel,
  blocked = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  itemLabel: string;
  warning: string;
  confirmLabel: string;
  /** Hanya penjelasan: satu tombol "Mengerti", tanpa tombol aksi. */
  blocked?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  const descId = React.useId();

  React.useEffect(() => {
    if (!open) return;

    const unlockScroll = acquireScrollLock();

    cancelRef.current?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();

      // Fokus tetap di dalam dialog: Tab berputar di antara Batal dan tombol aksi.
      if (event.key === "Tab") {
        const buttons = Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);

        if (buttons.length === 0) return;

        const first = buttons[0];
        const last = buttons[buttons.length - 1];

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        } else if (!panelRef.current?.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
      unlockScroll();
    };
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex touch-none items-center justify-center overscroll-contain bg-slate-900/60 p-4" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <div ref={panelRef} data-modal-scroll="" role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descId} className="max-h-[90dvh] w-full max-w-md touch-pan-y overflow-y-auto overscroll-contain rounded-2xl border border-red-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700">
            <AlertTriangle className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold text-slate-900">{title}</h2>
            <p className="mt-1 break-words text-sm font-medium text-slate-800">{itemLabel}</p>
            <p id={descId} className="mt-2 text-sm leading-6 text-slate-600">{warning}</p>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button ref={cancelRef} type="button" onClick={onCancel} className="inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-medium btn-neutral">
            {blocked ? "Mengerti" : "Batal"}
          </button>
          {!blocked && (
            <button type="button" onClick={onConfirm} className="inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-medium btn-danger">
              {confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Hook: satu dialog konfirmasi per halaman; `ask` menyiapkan spesifikasi, aksi hanya berjalan lewat `confirm`. */
export function useConfirmDialog() {
  const [store] = React.useState(() => {
    let changed = () => {};
    const flow = createConfirmFlow(() => changed());

    return {
      flow,
      subscribe: (listener: () => void) => {
        changed = listener;

        return () => {
          changed = () => {};
        };
      },
    };
  });
  // Alur menutup dialog sebelum menjalankan aksi, sehingga klik ganda tidak menjalankannya dua kali.
  const spec = React.useSyncExternalStore(store.subscribe, store.flow.pending, () => null);

  const dialog = (
    <ConfirmDialog
      open={!!spec}
      title={spec?.title ?? ""}
      itemLabel={spec?.itemLabel ?? ""}
      warning={spec?.warning ?? ""}
      confirmLabel={spec?.confirmLabel ?? ""}
      blocked={spec?.blocked ?? false}
      onCancel={store.flow.cancel}
      onConfirm={store.flow.confirm}
    />
  );

  return { ask: store.flow.request, dialog };
}
