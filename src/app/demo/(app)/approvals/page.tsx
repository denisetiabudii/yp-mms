"use client";

import { ApprovalsView } from "@/app/(dashboard)/approvals/approvals-view";
import { useDataSource } from "@/components/auth/data-source";

export default function DemoApprovalsPage() {
  return <ApprovalsView meetings={useDataSource()?.meetings ?? []} />;
}
