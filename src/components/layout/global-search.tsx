"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

import { useAppHref } from "@/components/app-path";
import { isNavItemAllowed, managementItems, workspaceItems } from "@/components/layout/app-sidebar";
import { useDebouncedValue } from "@/components/layout/search-suggestions";
import { SuggestionList } from "@/components/ui/suggestion-list";
import { SEARCH_KIND_LABEL, type SearchSuggestion } from "@/domain/global-search";
import type { AppRole } from "@/lib/auth/roles";
import { MIN_SUGGEST_LENGTH, rankSuggestions, type SuggestItem } from "@/lib/suggest";

/**
 * Pencarian global header: SATU implementasi untuk Desktop (kolom di header) dan ponsel/tablet (lembar layar penuh).
 * - Membuka pencarian tidak pernah berpindah halaman. Berpindah hanya setelah pengguna memilih saran (atau menekan Enter).
 * - Saran = halaman yang boleh dibuka peran ini (menu yang sama dengan sidebar) + rekaman yang boleh dilihatnya
 *   (penyedia `records` sudah menerapkan hak akses di server/RLS atau selektor demo). Tidak ada saran untuk yang tidak boleh.
 */

const PAGE_LIMIT = 3;
/** Halaman yang selalu ada bagi pengguna yang masuk. */
const COMMON_PAGES = [
  { title: "Akun Saya", url: "/account" },
  { title: "Notifikasi", url: "/notifications" },
] as const;

export type GlobalSearchProps = {
  role: AppRole;
  workflowHidden: boolean;
  /** Menu yang dibuka penugasan khusus (mis. Auditor untuk Audit Log); sama dengan sidebar. */
  granted?: readonly string[];
  demo: boolean;
  /** Saran rekaman (rapat, notulen, keputusan, tugas, pengguna). Tanpa ini hanya halaman yang disarankan. */
  records?: (query: string) => SearchSuggestion[];
  loading?: boolean;
  failed?: boolean;
  /** Dipanggil saat pencarian pertama kali dibuka (produksi memuat indeksnya). */
  onActivate?: () => void;
  /** Tujuan Enter bila tidak ada saran yang dipilih. */
  fallbackRoute: string;
  label: string;
};

export function GlobalSearch({ role, workflowHidden, granted, demo, records, loading = false, failed = false, onActivate, fallbackRoute, label }: GlobalSearchProps) {
  const router = useRouter();
  const href = useAppHref();
  const [text, setText] = useState("");
  const [desktopOpen, setDesktopOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const desktopInput = useRef<HTMLInputElement>(null);
  const sheetInput = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const desktopBox = useRef<HTMLFormElement>(null);
  const debounced = useDebouncedValue(text, 120);

  // Halaman yang boleh dibuka peran ini: sumber yang sama dengan sidebar (satu model hak akses).
  const pages = useMemo<SuggestItem[]>(
    () => [
      ...[...workspaceItems, ...managementItems].filter((item) => isNavItemAllowed(item, role, { workflowHidden, demo, granted })).map((item) => ({ key: `halaman:${item.url}`, title: item.title, href: item.url })),
      ...COMMON_PAGES.map((p) => ({ key: `halaman:${p.url}`, title: p.title, href: p.url })),
    ],
    [role, workflowHidden, demo, granted],
  );

  const items = useMemo<SuggestItem[]>(() => {
    if (debounced.trim().length < MIN_SUGGEST_LENGTH) return [];

    const pageHits = rankSuggestions(pages, debounced, (p) => ({ ...p, group: "Halaman" }), PAGE_LIMIT);
    const recordHits = (records?.(debounced) ?? []).map((r): SuggestItem => ({ key: r.key, title: r.title, subtitle: r.subtitle, status: r.status, group: SEARCH_KIND_LABEL[r.kind], href: r.href }));

    return [...pageHits, ...recordHits];
  }, [pages, records, debounced]);

  // Saat kolom kosong, lembar ponsel menawarkan pintasan halaman yang boleh dibuka (tidak berpindah sendiri).
  const shortcuts = useMemo<SuggestItem[]>(() => pages.filter((p) => p.href !== "/account" && p.href !== "/notifications").slice(0, 8).map((p) => ({ ...p, group: "Pintasan halaman" })), [pages]);

  const query = debounced.trim();
  const settled = debounced === text;
  const wantsRecords = text.trim().length >= MIN_SUGGEST_LENGTH;
  const stillLoading = wantsRecords && loading && !failed;

  function activate() {
    onActivate?.();
  }

  function closeSheet() {
    setSheetOpen(false);
    setActive(-1);
    // Fokus kembali ke tombol pembuka agar pengguna papan ketik/pembaca layar tidak kehilangan tempat.
    requestAnimationFrame(() => trigger.current?.focus());
  }

  function go(item: SuggestItem | undefined, close: () => void) {
    if (!item?.href) return;

    close();
    setText("");
    setActive(-1);
    router.push(href(item.href));
  }

  function submit(event: React.FormEvent, list: SuggestItem[], close: () => void) {
    event.preventDefault();

    const trimmed = text.trim();

    if (list.length > 0 && (active >= 0 || trimmed)) {
      go(list[active >= 0 ? active : 0], close);

      return;
    }

    if (!trimmed) return;

    // Tidak ada saran: Enter (tindakan eksplisit) membuka daftar yang dapat disaring pada halaman pencarian bawaan.
    close();
    setText("");
    router.push(href(`${fallbackRoute}?q=${encodeURIComponent(trimmed)}`));
  }

  function keyNav(event: React.KeyboardEvent<HTMLInputElement>, list: SuggestItem[], close: () => void) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown" && list.length > 0) {
      event.preventDefault();
      setActive((i) => (i + 1) % list.length);
    } else if (event.key === "ArrowUp" && list.length > 0) {
      event.preventDefault();
      setActive((i) => (i <= 0 ? list.length - 1 : i - 1));
    }
  }

  // Ctrl/Cmd+K: desktop memfokus kolom; ponsel/tablet membuka lembar pencarian (tidak berpindah halaman).
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k")) return;

      event.preventDefault();
      activate();

      if (window.matchMedia("(min-width: 1024px)").matches) {
        desktopInput.current?.focus();
        desktopInput.current?.select();
      } else {
        setSheetOpen(true);
      }
    }

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onActivate]);

  useEffect(() => {
    function outside(event: MouseEvent) {
      if (!desktopBox.current?.contains(event.target as Node)) setDesktopOpen(false);
    }

    document.addEventListener("mousedown", outside);

    return () => document.removeEventListener("mousedown", outside);
  }, []);

  // Lembar ponsel: fokus ke kolom saat dibuka; tutup bila layar melebar ke Desktop.
  useEffect(() => {
    if (!sheetOpen) return;

    sheetInput.current?.focus();

    const media = window.matchMedia("(min-width: 1024px)");
    const onChange = () => media.matches && setSheetOpen(false);

    media.addEventListener("change", onChange);

    return () => media.removeEventListener("change", onChange);
  }, [sheetOpen]);

  const listId = "global-search-list";
  const sheetListId = "global-search-sheet-list";
  const showDesktop = desktopOpen && wantsRecords && settled;
  const sheetItems = wantsRecords ? items : shortcuts;

  return (
    <>
      {/* DESKTOP */}
      <form
        ref={desktopBox}
        role="search"
        onSubmit={(event) => submit(event, items, () => { setDesktopOpen(false); desktopInput.current?.blur(); })}
        className="relative hidden h-9 w-72 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-slate-600 shadow-sm transition-all hover:border-blue-400 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/25 lg:flex"
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
        <input
          ref={desktopInput}
          type="text"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setDesktopOpen(true);
            setActive(-1);
          }}
          onFocus={() => {
            setDesktopOpen(true);
            activate();
          }}
          role="combobox"
          aria-expanded={showDesktop}
          aria-controls={listId}
          aria-activedescendant={showDesktop && active >= 0 ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          onKeyDown={(event) => keyNav(event, items, () => { setDesktopOpen(false); if (!desktopOpen) desktopInput.current?.blur(); })}
          placeholder={`${label}...`}
          aria-label={label}
          enterKeyHint="search"
          maxLength={100}
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-600"
        />
        {text && (
          <button type="button" aria-label="Hapus pencarian" title="Hapus pencarian" onClick={() => { setText(""); setActive(-1); desktopInput.current?.focus(); }} className="shrink-0 rounded p-0.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600">
            <X className="size-3.5" />
          </button>
        )}
        <kbd className="shrink-0 rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">Ctrl K</kbd>
        {showDesktop && (
          <SuggestionList
            id={listId}
            query={query}
            items={items}
            active={active}
            loading={stillLoading}
            failed={failed}
            onHover={setActive}
            onPick={(index) => go(items[index], () => setDesktopOpen(false))}
            className="absolute left-0 top-full z-[80] mt-2 w-[min(32rem,90vw)] overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-900 shadow-xl"
          />
        )}
      </form>

      {/* PONSEL DAN TABLET: tombol hanya MEMBUKA lembar pencarian; tidak berpindah halaman */}
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={sheetOpen}
        onClick={() => {
          activate();
          setSheetOpen(true);
        }}
        className="flex size-11 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-[#EFF6FF] hover:text-[#0865ed] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0865ed]/40 lg:hidden"
      >
        <Search className="h-5 w-5" aria-hidden="true" />
      </button>

      {sheetOpen && (
        <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[90] flex flex-col bg-white text-slate-900 lg:hidden">
          <form onSubmit={(event) => submit(event, sheetItems, closeSheet)} role="search" className="flex items-center gap-2 border-b border-slate-200 p-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-600" aria-hidden="true" />
              <input
                ref={sheetInput}
                type="text"
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setActive(-1);
                }}
                onKeyDown={(event) => keyNav(event, sheetItems, closeSheet)}
                role="combobox"
                aria-expanded="true"
                aria-controls={sheetListId}
                aria-activedescendant={active >= 0 ? `${sheetListId}-${active}` : undefined}
                aria-autocomplete="list"
                aria-label={label}
                placeholder={`${label}...`}
                enterKeyHint="search"
                maxLength={100}
                autoComplete="off"
                autoCapitalize="none"
                className="h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-10 text-base text-slate-900 outline-none placeholder:text-slate-600 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/25"
              />
              {text && (
                <button type="button" aria-label="Hapus pencarian" onClick={() => { setText(""); setActive(-1); sheetInput.current?.focus(); }} className="absolute right-0.5 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded text-slate-600 hover:text-slate-900">
                  <X className="size-4" />
                </button>
              )}
            </div>
            <button type="button" onClick={closeSheet} className="h-11 shrink-0 rounded-lg px-3 text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600">
              Tutup
            </button>
          </form>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-live="polite">
            {wantsRecords && !settled ? (
              <p role="status" className="px-4 py-5 text-sm text-slate-700">Mencari…</p>
            ) : (
              <SuggestionList id={sheetListId} query={query} items={sheetItems} active={active} loading={stillLoading} failed={failed && wantsRecords} onHover={setActive} onPick={(index) => go(sheetItems[index], closeSheet)} />
            )}
            {!wantsRecords && <p className="px-4 pb-6 text-xs text-slate-700">Ketik minimal {MIN_SUGGEST_LENGTH} huruf untuk mencari rapat, notulen, keputusan, tugas, atau halaman yang dapat Anda buka.</p>}
          </div>
        </div>
      )}
    </>
  );
}
