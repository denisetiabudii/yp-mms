"use client";

import { useEffect, useState } from "react";

import { highlightParts, SEARCH_KIND_LABEL, type SearchSuggestion } from "@/domain/global-search";

/** Nilai yang tertunda (debounce) agar pencarian tidak berjalan pada setiap ketukan. */
export function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);

    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

/**
 * Daftar saran pencarian global: kelompok per jenis rekaman, judul dengan kata cocok disorot, info tambahan dan status
 * (status ditulis sebagai teks). Pola ARIA listbox; tombol mouse tidak merebut fokus dari kolom cari.
 */
export function SearchSuggestionList({
  id,
  query,
  items,
  active,
  onHover,
  onPick,
}: {
  id: string;
  query: string;
  items: SearchSuggestion[];
  active: number;
  onHover: (index: number) => void;
  onPick: (index: number) => void;
}) {
  return (
    <div className="absolute left-0 top-full z-[80] mt-2 w-[min(32rem,90vw)] overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-900 shadow-xl">
      {items.length === 0 ? (
        <p role="status" className="px-4 py-5 text-sm text-slate-600">
          Tidak ada hasil untuk &ldquo;{query}&rdquo; pada data yang dapat Anda akses.
        </p>
      ) : (
        <ul id={id} role="listbox" aria-label="Saran pencarian" className="max-h-96 overflow-y-auto py-1">
          {items.map((item, index) => {
            const first = index === 0 || items[index - 1].kind !== item.kind;

            return (
              <li key={item.key} role="presentation">
                {first && <p className="px-4 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{SEARCH_KIND_LABEL[item.kind]}</p>}
                <div
                  id={`${id}-${index}`}
                  role="option"
                  aria-selected={index === active}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => onHover(index)}
                  onClick={() => onPick(index)}
                  className={`cursor-pointer px-4 py-2 ${index === active ? "bg-blue-50 outline outline-1 -outline-offset-1 outline-blue-500" : "hover:bg-slate-50"}`}
                >
                  <p className="truncate text-sm font-medium">
                    {highlightParts(item.title, query).map((part, i) => (part.match ? <mark key={i} className="rounded bg-yellow-200 px-0.5 text-slate-900">{part.text}</mark> : <span key={i}>{part.text}</span>))}
                  </p>
                  <p className="flex items-center gap-2 text-xs text-slate-600">
                    <span className="truncate">{item.subtitle}</span>
                    {item.status && <span className="shrink-0 rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">{item.status}</span>}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
