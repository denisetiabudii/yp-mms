"use client";

import { ReportsView } from "@/app/(dashboard)/reports/reports-view";
import { useDataSource } from "@/components/auth/data-source";
import { useDemoSession } from "@/components/demo/use-demo";

/** Laporan dihitung dari data demo yang sama dengan dasbor (sudah disaring sesuai hak akses pengguna demo). */
export default function DemoReportsPage() {
  const source = useDataSource();
  const session = useDemoSession();

  if (!session || !source) return null;

  return (
    <ReportsView
      viewer={{ id: session.profile.id, name: session.profile.fullName, role: session.profile.role }}
      data={{ meetings: source.meetings, actions: source.actions, minutes: source.minutes }}
    />
  );
}
