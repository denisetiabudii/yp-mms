import { WorkflowSource } from "@/components/auth/workflow-source";
import { getMeetingQueries } from "@/lib/meeting-data/server";

import { DashboardView } from "./dashboard-view";

export default async function DashboardPage() {
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return (
    <WorkflowSource actionsNotice>
      <DashboardView meetings={meetings} />
    </WorkflowSource>
  );
}
