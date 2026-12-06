"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

import { useAppHref } from "@/components/app-path";
import { SuggestionList } from "@/components/ui/suggestion-list";
import { useDebouncedValue } from "@/components/layout/search-suggestions";
import { MIN_SUGGEST_LENGTH, type SuggestItem } from "@/lib/suggest";

/**
 * Kolom cari halaman dengan saran: mengetik hanya menampilkan saran; daftar di halaman baru disaring saat Enter atau saat
 * saran dipilih (saran bertujuan halaman membuka halaman itu). Esc menutup saran; tombol X menghapus pencarian dan saringan.
 * Saran hanya berasal dari data halaman yang sudah disaring hak akses pengguna.
 */
export function SuggestSearch({
  id,
  label,
  placeholder,
  value,
  onSubmit,
  suggest,
  loading = false,
  className = "",
}: {
  id: string;
  label: string;
  placeholder: string;
  /** Saringan yang sedang berlaku pada halaman. */
  value: string;
  onSubmit: (query: string) => void;
  suggest: (query: string) => SuggestItem[];
  loading?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const href = useAppHref();
  const [text, setText] = React.useState(value);
  const [seen, setSeen] = React.useState(value);
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  const box = React.useRef<HTMLFormElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const listId = `${id}-list`;

  // Saringan diubah dari luar (mis. "Reset saringan"): isian ikut berubah.
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }

  const debounced = useDebouncedValue(text, 120);
  const items = React.useMemo(() => (debounced.trim().length >= MIN_SUGGEST_LENGTH ? suggest(debounced) : []), [suggest, debounced]);
  const showPanel = open && text.trim().length >= MIN_SUGGEST_LENGTH && debounced === text;

  React.useEffect(() => {
    function outside(event: MouseEvent) {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    }

    document.addEventListener("mousedown", outside);

    return () => document.removeEventListener("mousedown", outside);
  }, []);

  function apply(query: string) {
    setOpen(false);
    setActive(-1);
    onSubmit(query);
  }

  function pick(index: number) {
    const item = items[index];

    if (!item) return;

    setOpen(false);
    setActive(-1);

    // Memilih saran adalah satu-satunya hal yang berpindah halaman.
    if (item.href) {
      input.current?.blur();
      router.push(href(item.href));

      return;
    }

    const next = item.value ?? item.title;

    setText(next);
    setSeen(next);
    onSubmit(next);
  }

  return (
    <form
      ref={box}
      role="search"
      className={`relative ${className}`}
      onSubmit={(event) => {
        event.preventDefault();

        if (active >= 0 && items[active]) pick(active);
        else apply(text.trim());
      }}
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-600" aria-hidden="true" />
      <input
        ref={input}
        id={id}
        type="text"
        role="combobox"
        value={text}
        maxLength={100}
        autoComplete="off"
        enterKeyHint="search"
        aria-label={label}
        aria-expanded={showPanel}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showPanel && active >= 0 ? `${listId}-${active}` : undefined}
        placeholder={placeholder}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            if (open) setOpen(false);
            else event.currentTarget.blur();
          } else if (event.key === "ArrowDown" && items.length > 0) {
            event.preventDefault();
            setOpen(true);
            setActive((i) => (i + 1) % items.length);
          } else if (event.key === "ArrowUp" && items.length > 0) {
            event.preventDefault();
            setActive((i) => (i <= 0 ? items.length - 1 : i - 1));
          }
        }}
        className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-900 outline-none transition placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
      />
      {text && (
        <button
          type="button"
          aria-label="Hapus pencarian"
          title="Hapus pencarian"
          onClick={() => {
            setText("");
            setActive(-1);
            apply("");
            input.current?.focus();
          }}
          className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          <X className="size-4" />
        </button>
      )}
      {showPanel && (
        <SuggestionList
          id={listId}
          query={debounced}
          items={items}
          active={active}
          loading={loading}
          onHover={setActive}
          onPick={pick}
          emptyHint="Tekan Enter untuk menyaring daftar."
          className="absolute left-0 top-full z-40 mt-2 w-[min(32rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-900 shadow-xl"
        />
      )}
    </form>
  );
}
