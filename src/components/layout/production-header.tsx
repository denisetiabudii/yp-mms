"use client";

import * as React from "react";

import { loadSearchIndexAction } from "@/app/(dashboard)/search-actions";
import { AppHeader } from "@/components/layout/app-header";
import { searchIndex, type SearchEntry } from "@/lib/global-search";

/** Masa pakai indeks; sesudahnya fokus berikutnya memuat ulang. */
const FRESH_MS = 60_000;

/** Header produksi: indeks pencarian lintas modul dimuat saat kolom cari pertama dipakai. */
export function ProductionHeader({ user, unreadCount, workflowHidden }: { user: { name: string; role: string }; unreadCount: number; workflowHidden: boolean }) {
  const [index, setIndex] = React.useState<SearchEntry[] | null>(null);
  const loadedAt = React.useRef(0);

  const load = React.useCallback(() => {
    // Akun administrasi mencari pengguna lewat halaman Pengguna, bukan data rapat.
    if (workflowHidden || Date.now() - loadedAt.current < FRESH_MS) return;

    loadedAt.current = Date.now();
    loadSearchIndexAction().then(setIndex, () => {
      loadedAt.current = 0;
    });
  }, [workflowHidden]);

  const suggest = React.useMemo(() => (index ? (query: string) => searchIndex(index, query).map((entry) => ({ ...entry, score: 0 })) : undefined), [index]);

  return <AppHeader user={user} unreadCount={unreadCount} workflowHidden={workflowHidden} searchSuggest={suggest} onSearchFocus={load} />;
}
