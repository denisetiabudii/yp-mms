import { WorkflowSource } from "@/components/auth/workflow-source";
import { requireWorkflow } from "@/lib/auth/guards";
import { getMeetingQueries } from "@/lib/meeting-data/server";

import { DecisionsView } from "./decisions-view";
import { ListWindowNotice } from "@/components/work/list-window-notice";

export const metadata = { title: "Keputusan Rapat | YP-MMS" };

export default async function DecisionsPage() {
  await requireWorkflow();
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return (
    <WorkflowSource actionsNotice>
      <ListWindowNotice />
      <DecisionsView meetings={meetings} />
    </WorkflowSource>
  );
}
