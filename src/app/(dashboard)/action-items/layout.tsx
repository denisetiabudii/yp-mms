import type { ReactNode } from "react";

import { WorkflowGate } from "@/components/auth/workflow-gate";

export default function ActionItemsLayout({ children }: { children: ReactNode }) {
  return <WorkflowGate>{children}</WorkflowGate>;
}
