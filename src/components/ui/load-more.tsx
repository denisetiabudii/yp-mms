"use client";

import * as React from "react";

export const LIST_PAGE_SIZE = 25;

/** Tampilkan daftar bertahap; kembali ke halaman pertama setiap `resetKey` (isi saringan) berubah. */
export function useLoadMore<T>(items: T[], resetKey: string, size = LIST_PAGE_SIZE) {
  const [state, setState] = React.useState({ key: resetKey, visible: size });
  const visible = state.key === resetKey ? state.visible : size;

  return {
    shown: items.slice(0, visible),
    remaining: Math.max(0, items.length - visible),
    more: () => setState({ key: resetKey, visible: visible + size }),
  };
}

export function LoadMoreButton({ remaining, onClick }: { remaining: number; onClick: () => void }) {
  if (remaining <= 0) return null;

  return (
    <div className="flex justify-center border-t border-slate-100 px-5 py-3 print:hidden">
      <button type="button" onClick={onClick} className="h-8 rounded-lg border px-3 text-xs font-medium transition btn-neutral">
        Muat lebih banyak ({remaining} lagi)
      </button>
    </div>
  );
}
