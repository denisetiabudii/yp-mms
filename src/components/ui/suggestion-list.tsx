"use client";

import { highlightParts } from "@/domain/global-search";
import type { SuggestItem } from "@/lib/suggest";

/**
 * Daftar saran (pola ARIA listbox) untuk semua pencarian: header Desktop, lembar pencarian ponsel, dan kolom cari halaman.
 * Tombol mouse tidak merebut fokus dari kolom cari. Status ditulis sebagai teks (warna bukan satu-satunya penanda).
 */
export function SuggestionList({
  id,
  query,
  items,
  active,
  loading = false,
  failed = false,
  onHover,
  onPick,
  emptyHint,
  className = "",
}: {
  id: string;
  query: string;
  items: readonly SuggestItem[];
  active: number;
  loading?: boolean;
  failed?: boolean;
  onHover: (index: number) => void;
  onPick: (index: number) => void;
  /** Teks tambahan pada keadaan kosong (mis. petunjuk Enter). */
  emptyHint?: string;
  className?: string;
}) {
  if (loading) return <div className={className}><p role="status" aria-live="polite" className="px-4 py-5 text-sm text-slate-700">Memuat saran pencarian…</p></div>;
  if (failed) return <div className={className}><p role="alert" className="px-4 py-5 text-sm text-red-800">Saran pencarian tidak dapat dimuat. Coba lagi beberapa saat.</p></div>;

  if (items.length === 0) {
    return (
      <div className={className}>
        <p role="status" aria-live="polite" className="px-4 py-5 text-sm text-slate-700">
          Tidak ada hasil untuk &ldquo;{query}&rdquo; pada data yang dapat Anda akses.{emptyHint ? ` ${emptyHint}` : ""}
        </p>
      </div>
    );
  }

  return (
    <div className={className}>
      <ul id={id} role="listbox" aria-label="Saran pencarian" className="max-h-[min(24rem,60dvh)] overflow-y-auto overscroll-contain py-1">
        {items.map((item, index) => {
          const first = index === 0 || items[index - 1].group !== item.group;

          return (
            <li key={item.key} role="presentation">
              {first && item.group && <p className="px-4 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-600">{item.group}</p>}
              <div
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => onHover(index)}
                onClick={() => onPick(index)}
                className={`min-h-11 cursor-pointer px-4 py-2 ${index === active ? "bg-blue-50 outline outline-1 -outline-offset-1 outline-blue-500" : "hover:bg-slate-50"}`}
              >
                <p className="truncate text-sm font-medium text-slate-900">
                  {highlightParts(item.title, query).map((part, i) => (part.match ? <mark key={i} className="rounded bg-yellow-200 px-0.5 text-slate-900">{part.text}</mark> : <span key={i}>{part.text}</span>))}
                </p>
                {(item.subtitle || item.status) && (
                  <p className="flex items-center gap-2 text-xs text-slate-700">
                    {item.subtitle && <span className="truncate">{item.subtitle}</span>}
                    {item.status && <span className="shrink-0 rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-800">{item.status}</span>}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
