"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, ChevronUp, CircleHelp, X } from "lucide-react";

import { HelpView } from "@/app/(dashboard)/bantuan/help-view";
import type { GuideSection } from "@/lib/help/guide";

/** Nama peristiwa tombol "?" di header. */
export const HELP_TOGGLE_EVENT = "yp:help-toggle";

/** Halaman yang dibuka → bagian panduan yang langsung dibuka. Aturan yang lebih khusus ditulis lebih dulu. */
const SECTION_BY_PATH: readonly [RegExp, string][] = [
  [/^\/meetings\/(new|[^/]+\/edit)/, "buat-rapat"],
  [/^\/meetings/, "ikut-rapat"],
  [/^\/pengajuan-rapat/, "pengajuan-rapat"],
  [/^\/(minutes|decisions)/, "notulen"],
  [/^\/action-items/, "tindak-lanjut"],
  [/^\/(approvals|persetujuan-admin)/, "persetujuan"],
  [/^\/(dashboard|reports|archive)/, "laporan"],
  [/^\/users/, "admin-pengguna"],
  [/^\/(organization|audit-log)/, "admin-organisasi"],
  [/^\/account/, "akun"],
];

/** Tinggi header aplikasi dan bilah judul panel: batas geser supaya panel selalu dapat diambil lagi. */
const HEADER_PX = 64;
/** Sedikit lebih besar dari tinggi bilah judul supaya bilahnya tidak terpotong saat digeser ke paling bawah. */
const BAR_PX = 56;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Bantuan sebagai panel mengambang yang TIDAK mengunci halaman: pengguna dapat membacanya sambil mengisi formulir.
 * Dipasang di kerangka aplikasi, jadi tetap terbuka saat berpindah halaman. Bilah judulnya dapat digeser (mouse atau jari);
 * klik ganda mengembalikannya ke tempat semula.
 */
export function HelpPanel({ sections, assistant }: { sections: GuideSection[]; assistant: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const [small, setSmall] = React.useState(false);
  /** null = tempat bawaan (pojok kanan bawah); terisi = posisi hasil geser. */
  const [position, setPosition] = React.useState<{ left: number; top: number; width: number } | null>(null);
  const panel = React.useRef<HTMLElement>(null);
  const drag = React.useRef<{ x: number; y: number; left: number; top: number; width: number } | null>(null);

  function startDrag(event: React.PointerEvent<HTMLDivElement>) {
    // Tombol perkecil/tutup di bilah judul tetap berfungsi sebagai tombol.
    if (event.button !== 0 || (event.target as HTMLElement).closest("button") || !panel.current) return;

    const rect = panel.current.getBoundingClientRect();

    drag.current = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, width: rect.width };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: React.PointerEvent<HTMLDivElement>) {
    const from = drag.current;

    if (!from) return;
    setPosition({
      left: clamp(from.left + event.clientX - from.x, 0, window.innerWidth - from.width),
      top: clamp(from.top + event.clientY - from.y, HEADER_PX, window.innerHeight - BAR_PX),
      width: from.width,
    });
  }

  const endDrag = () => {
    drag.current = null;
  };

  // Layar diputar atau diubah ukurannya: kembali ke tempat bawaan supaya panel tidak tertinggal di luar layar.
  React.useEffect(() => {
    const reset = () => setPosition(null);

    window.addEventListener("resize", reset);

    return () => window.removeEventListener("resize", reset);
  }, []);

  React.useEffect(() => {
    const toggle = () => {
      setSmall(false);
      setOpen((v) => !v);
    };

    window.addEventListener(HELP_TOGGLE_EVENT, toggle);

    return () => window.removeEventListener(HELP_TOGGLE_EVENT, toggle);
  }, []);

  if (!open) return null;

  const openId = SECTION_BY_PATH.find(([re]) => re.test(pathname))?.[1] ?? "navigasi";
  const iconButton = "flex size-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600";

  return (
    <aside
      ref={panel}
      style={position ? { left: position.left, top: position.top, width: position.width, right: "auto", bottom: "auto", maxHeight: small ? undefined : `min(${window.innerWidth < 1024 ? 45 : 70}dvh, calc(100dvh - ${position.top}px - 8px))` } : undefined}
      role="dialog"
      aria-modal="false"
      aria-label="Bantuan"
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
      className={`fixed inset-x-2 bottom-[5.5rem] z-[55] flex flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl sm:left-auto sm:w-[24rem] lg:right-4 lg:bottom-4 print:hidden ${small ? "" : "max-h-[45vh] lg:max-h-[70vh]"}`}
    >
      <div
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => setPosition(null)}
        title="Geser untuk memindahkan; klik ganda untuk mengembalikan"
        className="flex cursor-move touch-none items-center gap-2 border-b border-slate-200 bg-slate-50 py-1 pr-1 pl-3 select-none"
      >
        <CircleHelp className="size-4 text-blue-700" aria-hidden="true" />
        <p className="flex-1 text-sm font-semibold text-slate-800">Bantuan</p>
        <button type="button" className={iconButton} aria-label={small ? "Perbesar bantuan" : "Perkecil bantuan"} aria-expanded={!small} onClick={() => setSmall((v) => !v)}>
          {small ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
        <button type="button" className={iconButton} aria-label="Tutup bantuan" onClick={() => setOpen(false)}>
          <X className="size-4" />
        </button>
      </div>
      {/* Disembunyikan, bukan dibuang, supaya pencarian dan bagian yang terbuka tidak hilang saat diperkecil. */}
      <div className={`min-h-0 flex-1 overflow-y-auto p-3 ${small ? "hidden" : ""}`}>
        <HelpView sections={sections} assistant={assistant} compact openId={openId} />
      </div>
    </aside>
  );
}
