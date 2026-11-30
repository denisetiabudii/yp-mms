"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";

import { DecisionsView } from "@/app/(dashboard)/decisions/decisions-view";
import { useDataSource } from "@/components/auth/data-source";

/** Kata kunci awal dari pencarian global (?q=); keputusan tidak punya halaman detail, jadi menuju daftar yang sudah tersaring. */
function DecisionsWithQuery() {
  const q = useSearchParams().get("q") ?? "";

  return <DecisionsView key={q} meetings={useDataSource()?.meetings ?? []} initialQuery={q} />;
}

export default function DemoDecisionsPage() {
  return (
    <React.Suspense fallback={null}>
      <DecisionsWithQuery />
    </React.Suspense>
  );
}
