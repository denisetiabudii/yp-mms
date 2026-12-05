import { WorkflowSource } from "@/components/auth/workflow-source";
import { getMeetingQueries } from "@/lib/meeting-data/server";

import { DecisionsView } from "./decisions-view";

export default async function DecisionsPage() {
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return (
    <WorkflowSource actionsNotice>
      <DecisionsView meetings={meetings} />
    </WorkflowSource>
  );
}
