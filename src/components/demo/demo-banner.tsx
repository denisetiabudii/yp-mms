"use client";

import { FlaskConical } from "lucide-react";

import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { formatDate } from "@/lib/meetings";

/** Penanda tetap bahwa aplikasi berjalan di lingkungan demo lokal, beserta identitas dan tanggal simulasi. */
export function DemoBanner() {
  const db = useDemoDb();
  const session = useDemoSession();

  return (
    <div role="note" className="fixed right-3 top-[4.25rem] z-[55] flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center justify-center gap-x-3 gap-y-0.5 rounded-2xl bg-amber-500 px-3 py-1 text-center text-[11px] font-semibold text-white shadow print:hidden">
      <span className="inline-flex items-center gap-1"><FlaskConical className="size-3.5" />MODE DEMO · data lokal di browser ini</span>
      {session && <span>Peran simulasi: {session.profile.fullName} ({ROLE_LABELS[session.profile.role]})</span>}
      {db && <span className="hidden sm:inline">Tanggal simulasi: {formatDate(db.settings.referenceDate, { day: "numeric", month: "short", year: "numeric" })}</span>}
      <span className="hidden sm:inline">Bukan keamanan produksi</span>
    </div>
  );
}
