import { WorkflowSource } from "@/components/auth/workflow-source";

import ActionItemsView from "./action-items-view";

export default function ActionItemsPage() {
  return (
    <WorkflowSource actionsNotice>
      <ActionItemsView />
    </WorkflowSource>
  );
}
