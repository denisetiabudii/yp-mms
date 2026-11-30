"use client";

import { DashboardView } from "@/app/(dashboard)/dashboard/dashboard-view";
import { useDataSource } from "@/components/auth/data-source";

export default function DemoDashboardPage() {
  return <DashboardView meetings={useDataSource()?.meetings ?? []} />;
}
