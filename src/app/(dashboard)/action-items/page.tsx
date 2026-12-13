import { WorkflowSource } from "@/components/auth/workflow-source";
import { prefetchWorkflowData, type WorkflowNeed } from "@/lib/workflow-data/server";

import { requireWorkflow } from "@/lib/auth/guards";
import ActionItemsView from "./action-items-view";

/** Hanya data yang dipakai layar ini. */
const NEED: WorkflowNeed = { actions: true, names: true, selectable: true };

export const metadata = { title: "Tindak Lanjut | YP-MMS" };

export default async function ActionItemsPage() {
  await requireWorkflow();
  prefetchWorkflowData(NEED);
  return (
    <WorkflowSource need={NEED} actionsNotice>
      <ActionItemsView />
    </WorkflowSource>
  );
}
