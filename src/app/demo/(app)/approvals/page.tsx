"use client";

import { ApprovalsView } from "@/app/(dashboard)/approvals/approvals-view";
import { useDataSource } from "@/components/auth/data-source";
import { useDemoDb } from "@/components/demo/use-demo";
import { reviewSlaDays } from "@/lib/workflow-settings";

export default function DemoApprovalsPage() {
  const meetings = useDataSource()?.meetings ?? [];
  const db = useDemoDb();

  return <ApprovalsView meetings={meetings} slaDays={reviewSlaDays(db?.settings.reviewSlaDays)} />;
}
