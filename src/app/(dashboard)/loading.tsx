"use client";

import { usePathname } from "next/navigation";

import { PageLoading } from "@/components/layout/page-loading";
import { loadingText } from "@/lib/loading-text";

/** Tampilan sementara saat berpindah halaman di dalam dashboard; penjelasannya mengikuti halaman tujuan. */
export default function DashboardLoading() {
  const text = loadingText(usePathname());

  return (
    <PageLoading title={text.title} detail={text.detail}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-24 animate-pulse rounded-xl border border-slate-100 bg-slate-100" />
        ))}
      </div>
      <div className="h-80 animate-pulse rounded-xl border border-slate-100 bg-slate-100" />
    </PageLoading>
  );
}
