"use client";

import * as React from "react";

/** Daftar ringkas: hanya beberapa baris teratas, sisanya dibuka bila diminta. `children` = baris-baris <li>. */
export function ShortList({ children, limit = 5, className = "divide-y divide-slate-100" }: { children: React.ReactNode; limit?: number; className?: string }) {
  const items = React.Children.toArray(children);
  const [all, setAll] = React.useState(false);

  return (
    <>
      <ul className={className}>{all ? items : items.slice(0, limit)}</ul>
      {items.length > limit && (
        <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className="w-full border-t border-slate-100 px-5 py-2.5 text-center text-xs font-semibold text-blue-700 hover:bg-slate-50">
          {all ? "Ringkas" : `Lihat semua (${items.length})`}
        </button>
      )}
    </>
  );
}
