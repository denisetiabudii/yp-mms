"use client";

import type { ReactNode } from "react";

import { useAppPathname } from "@/components/app-path";
import { moduleOf } from "@/lib/module-identity";

/** Menetapkan identitas warna modul untuk seluruh konten halaman berdasarkan rute (produksi dan demo). */
export function ModuleScope({ children }: { children: ReactNode }) {
  const moduleId = moduleOf(useAppPathname());

  return (
    <div data-module={moduleId ?? undefined} className="yp-module contents">
      {children}
    </div>
  );
}
