import { WorkflowSource } from "@/components/auth/workflow-source";
import { requireWorkflow } from "@/lib/auth/guards";
import { getMeetingQueries } from "@/lib/meeting-data/server";

import { NotulenView } from "./minutes-view";
import { ListWindowNotice } from "@/components/work/list-window-notice";

export const metadata = { title: "Notulen Rapat | YP-MMS" };

export default async function MinutesPage() {
  await requireWorkflow();
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return (
    <WorkflowSource>
      <ListWindowNotice />
      <NotulenView meetings={meetings} />
    </WorkflowSource>
  );
}
