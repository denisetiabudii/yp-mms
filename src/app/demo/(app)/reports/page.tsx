"use client";

import { ReportsView } from "@/app/(dashboard)/reports/reports-view";
import { useDataSource } from "@/components/auth/data-source";
import { useDemoSession, useDemoDb } from "@/components/demo/use-demo";
import { canViewReports } from "@/lib/auth/capabilities";

/** Laporan dihitung dari data demo yang sama dengan dasbor (sudah disaring sesuai hak akses pengguna demo). */
export default function DemoReportsPage() {
  const source = useDataSource();
  const session = useDemoSession();
  const db = useDemoDb();

  if (!session || !source) return null;

  if (!canViewReports(session.profile.role)) return <p role="status" className="mx-auto max-w-md py-16 text-center text-sm text-slate-600">Laporan hanya untuk pimpinan sesuai cakupannya.</p>;

  return (
    <ReportsView
      viewer={{ id: session.profile.id, name: session.profile.fullName, role: session.profile.role }}
      data={{ meetings: source.meetings, actions: source.actions, minutes: source.minutes, slaDays: db?.settings.reviewSlaDays }}
    />
  );
}
