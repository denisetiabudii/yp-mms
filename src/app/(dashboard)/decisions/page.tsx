import { WorkflowSource } from "@/components/auth/workflow-source";
import { prefetchWorkflowData, type WorkflowNeed } from "@/lib/workflow-data/server";
import { requireWorkflow } from "@/lib/auth/guards";
import { getMeetingQueries } from "@/lib/meeting-data/server";

import { DecisionsView } from "./decisions-view";
import { ListWindowNotice } from "@/components/work/list-window-notice";

/** Hanya data yang dipakai layar ini. */
const NEED: WorkflowNeed = { minutes: true, actions: true, names: true, selectable: true };

export const metadata = { title: "Keputusan Rapat | YP-MMS" };

export default async function DecisionsPage() {
  await requireWorkflow();
  prefetchWorkflowData(NEED);
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return (
    <WorkflowSource need={NEED} actionsNotice>
      <ListWindowNotice />
      <DecisionsView meetings={meetings} />
    </WorkflowSource>
  );
}
