"use client";

import * as React from "react";

import { getProfile } from "@/domain/policy";
import type { Actor, CommandResult, DemoDb, Profile } from "@/domain/types";
import { selectActiveDb, useDemoStore, demoStore } from "@/data/demo/store";

/** Data demo aktif (null bila mode OFF atau belum ada data). Referensi stabil sampai data berubah. */
export function useDemoDb(): DemoDb | null {
  return useDemoStore(selectActiveDb);
}

export function useDemoHydrated(): boolean {
  return useDemoStore((s) => s.hydrated);
}

export function useDemoMode(): "off" | "on" {
  return useDemoStore((s) => s.mode);
}

/** Pengguna demo yang sedang masuk (profil dan pelaku), atau null. */
export function useDemoSession(): { profile: Profile; actor: Actor } | null {
  const db = useDemoDb();
  const userId = useDemoStore((s) => s.session?.userId ?? null);

  return React.useMemo(() => {
    const profile = db && userId ? getProfile(db, userId) : undefined;

    return profile ? { profile, actor: { id: profile.id, role: profile.role } } : null;
  }, [db, userId]);
}

/** Jalankan perintah bisnis atas nama pengguna demo yang sedang masuk. Hasil seragam CommandResult. */
export function useDemoRun() {
  return React.useCallback(<T,>(command: (db: DemoDb, actor: Actor) => CommandResult<T>) => demoStore.getState().run(command), []);
}
