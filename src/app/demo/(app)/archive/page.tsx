"use client";

import { ArchiveView } from "@/app/(dashboard)/archive/archive-view";
import { useDataSource } from "@/components/auth/data-source";

export default function DemoArchivePage() {
  return <ArchiveView meetings={useDataSource()?.meetings ?? []} />;
}
