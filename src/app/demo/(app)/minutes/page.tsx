"use client";

import { NotulenView } from "@/app/(dashboard)/minutes/minutes-view";
import { useDataSource } from "@/components/auth/data-source";

export default function DemoMinutesPage() {
  return <NotulenView meetings={useDataSource()?.meetings ?? []} />;
}
