"use client";

import * as React from "react";

import { loadNotificationPreviewAction, setNotificationsReadAction } from "@/app/(dashboard)/notifications/actions";
import { loadSearchIndexAction } from "@/app/(dashboard)/search-actions";
import { AppHeader } from "@/components/layout/app-header";
import type { AppRole } from "@/lib/auth/roles";
import { searchIndex, type SearchEntry } from "@/lib/global-search";

/** Masa pakai indeks; sesudahnya pembukaan pencarian berikutnya memuat ulang (hak akses dapat berubah). */
const FRESH_MS = 60_000;

/** Header produksi: indeks pencarian dimuat dari server saat pencarian pertama dibuka dan tidak pernah dibuat di klien. */
export function ProductionHeader({ user, role, unreadCount, workflowHidden, granted }: { user: { name: string; role: string }; role: AppRole; unreadCount: number; workflowHidden: boolean; granted?: readonly string[] }) {
  const [index, setIndex] = React.useState<SearchEntry[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [requested, setRequested] = React.useState(false);
  const loadedAt = React.useRef(0);

  const load = React.useCallback(() => {
    if (Date.now() - loadedAt.current < FRESH_MS) return;

    loadedAt.current = Date.now();
    setRequested(true);
    loadSearchIndexAction().then(
      (entries) => {
        setIndex(entries ?? []);
        setFailed(false);
      },
      () => {
        loadedAt.current = 0;
        setFailed(true);
      },
    );
  }, []);

  const records = React.useCallback((query: string) => (index ? searchIndex(index, query).map((entry) => ({ ...entry, score: 0 })) : []), [index]);

  return <AppHeader helpButton user={user} role={role} unreadCount={unreadCount} workflowHidden={workflowHidden} granted={granted} searchSuggest={records} searchLoading={requested && index === null && !failed} searchFailed={failed} onSearchFocus={load} loadPreview={loadNotificationPreviewAction} onRead={setNotificationsReadAction} bottomNav />;
}
