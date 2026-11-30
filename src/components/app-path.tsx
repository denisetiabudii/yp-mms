"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

/**
 * Awalan rute aplikasi. Produksi memakai "" (tautan tidak berubah); Mode Demo memakai "/demo" sehingga
 * komponen layar yang SAMA dapat dipakai di kedua pohon rute tanpa menggandakan kode.
 */
const BasePathContext = React.createContext("");

export function AppPathProvider({ basePath, children }: { basePath: string; children: React.ReactNode }) {
  return <BasePathContext.Provider value={basePath}>{children}</BasePathContext.Provider>;
}

export function useBasePath() {
  return React.useContext(BasePathContext);
}

/** Tambahkan awalan pada path internal ("/meetings/x?y=1"). Tautan eksternal dan non-path tidak diubah. */
export function prefixPath(basePath: string, path: string): string {
  return basePath && path.startsWith("/") && !path.startsWith("//") ? `${basePath}${path}` : path;
}

export function useAppHref(): (path: string) => string {
  const basePath = useBasePath();

  return React.useCallback((path: string) => prefixPath(basePath, path), [basePath]);
}

/** Path saat ini tanpa awalan, supaya pencocokan menu aktif sama di produksi dan demo. */
export function useAppPathname(): string {
  const basePath = useBasePath();
  const pathname = usePathname();

  if (basePath && (pathname === basePath || pathname.startsWith(`${basePath}/`))) return pathname.slice(basePath.length) || "/";

  return pathname;
}
