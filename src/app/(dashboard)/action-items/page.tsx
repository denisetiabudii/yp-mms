import { WorkflowSource } from "@/components/auth/workflow-source";

import { requireWorkflow } from "@/lib/auth/guards";
import ActionItemsView from "./action-items-view";

export const metadata = { title: "Tindak Lanjut | YP-MMS" };

export default async function ActionItemsPage() {
  await requireWorkflow();
  return (
    <WorkflowSource actionsNotice>
      <ActionItemsView />
    </WorkflowSource>
  );
}
