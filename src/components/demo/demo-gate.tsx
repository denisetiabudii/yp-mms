"use client";

import * as React from "react";

import { DEMO_STORAGE_KEY } from "@/data/demo/storage";
import { demoStore } from "@/data/demo/store";
import { useDemoHydrated } from "@/components/demo/use-demo";

/**
 * Hidrasi store dari LocalStorage SETELAH mount (skipHydration), supaya HTML server dan render klien pertama
 * identik (kerangka). Juga menyinkronkan antar tab lewat event `storage` (hanya tab pada origin yang sama).
 */
export function DemoHydrate() {
  React.useEffect(() => {
    demoStore.getState().hydrate();

    const onStorage = (event: StorageEvent) => {
      if (event.key === DEMO_STORAGE_KEY) demoStore.getState().hydrate();
    };

    window.addEventListener("storage", onStorage);

    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return null;
}

export function DemoSkeleton() {
  return (
    <div role="status" aria-busy="true" className="mx-auto max-w-md space-y-3 py-16">
      <span className="sr-only">Memuat lingkungan demo…</span>
      <div className="h-6 w-48 animate-pulse rounded bg-slate-200" />
      <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
    </div>
  );
}

/** Tampilkan anak hanya setelah store terhidrasi; sebelum itu kerangka (tanpa ketidakcocokan hidrasi). */
export function WhenDemoHydrated({ children }: { children: React.ReactNode }) {
  const hydrated = useDemoHydrated();

  return hydrated ? <>{children}</> : <DemoSkeleton />;
}
