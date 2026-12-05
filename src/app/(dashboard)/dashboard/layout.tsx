import type { ReactNode } from "react";

import { WorkflowGate } from "@/components/auth/workflow-gate";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <WorkflowGate landing>{children}</WorkflowGate>;
}
