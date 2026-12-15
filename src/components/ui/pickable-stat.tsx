"use client";

import type { ReactNode } from "react";

/**
 * Pembungkus kartu angka agar bisa diklik: menyaring daftar di bawahnya sesuai angka di kartu itu, tanpa menyaring manual. Kartu yang aktif diberi
 * bingkai dan ditandai aria-pressed; menekannya lagi tidak perlu, cukup pilih kartu "Total" untuk kembali ke semua.
 */
export function PickableStat({ active, label, onPick, children }: { active: boolean; label: string; onPick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={`Tampilkan daftar: ${label}`}
      onClick={onPick}
      className={`block w-full cursor-pointer rounded-xl text-left outline-none transition focus-visible:ring-2 focus-visible:ring-blue-500 ${active ? "ring-2 ring-blue-500 ring-offset-1" : ""}`}
    >
      {children}
    </button>
  );
}

/** Gulung halus ke daftar setelah memilih kartu (di ponsel daftar ada di bawah layar). */
export function scrollToList() {
  requestAnimationFrame(() => document.querySelector("[data-stat-list]")?.scrollIntoView({ behavior: "smooth", block: "start" }));
}
