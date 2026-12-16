"use client";

import * as React from "react";
import NextLink from "next/link";

import { prefixPath, useBasePath } from "@/components/app-path";

/**
 * Pengganti `next/link` untuk layar yang dipakai bersama produksi dan Mode Demo: menambahkan awalan rute
 * ("/demo") hanya di dalam pohon demo. Di produksi awalannya kosong sehingga perilakunya identik dengan Link biasa.
 */
export default function AppLink({ href, ...props }: React.ComponentProps<typeof NextLink>) {
  const basePath = useBasePath();

  // Prefetch mati sebagai bawaan (lihat plain-link.tsx); tautan tertentu dapat menyalakannya dengan `prefetch` eksplisit.
  return <NextLink prefetch={false} href={typeof href === "string" ? prefixPath(basePath, href) : href} {...props} />;
}
