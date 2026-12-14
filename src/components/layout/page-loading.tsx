"use client";

import "ldrs/react/Ring.css";

import * as React from "react";
import { BProgress } from "@bprogress/core";
import { Ring } from "ldrs/react";

/**
 * Layar tunggu halaman: animasi dari ldrs (MIT), penjelasan apa yang sedang diambil, dan garis di atas layar selama isi belum tiba.
 * `children` = kerangka abu-abu yang menjaga tata letak supaya tidak melompat saat isinya tiba.
 */
export function PageLoading({ title, detail, children }: { title: string; detail: string; children: React.ReactNode }) {
  React.useEffect(() => {
    BProgress.configure({ showSpinner: false });
    BProgress.start();

    return () => {
      BProgress.done();
    };
  }, []);

  return (
    <div role="status" aria-busy="true" className="space-y-6">
      <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white px-4 py-4 text-blue-600 shadow-sm">
        <Ring size="36" stroke="4" bgOpacity="0.15" speed="1.6" color="currentColor" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900">{title}</p>
          <p className="text-xs text-slate-600">{detail}</p>
        </div>
      </div>
      <div aria-hidden="true" className="space-y-6">{children}</div>
    </div>
  );
}
