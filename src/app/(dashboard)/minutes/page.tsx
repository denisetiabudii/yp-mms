import { WorkflowSource } from "@/components/auth/workflow-source";
import { prefetchWorkflowData, type WorkflowNeed } from "@/lib/workflow-data/server";
import { requireWorkflow } from "@/lib/auth/guards";
import { getMeetingQueries } from "@/lib/meeting-data/server";

import { NotulenView } from "./minutes-view";
import { ListWindowNotice } from "@/components/work/list-window-notice";

/** Hanya data yang dipakai layar ini. */
const NEED: WorkflowNeed = { minutes: true };

export const metadata = { title: "Notulen Rapat | YP-MMS" };

export default async function MinutesPage() {
  await requireWorkflow();
  prefetchWorkflowData(NEED);
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return (
    <WorkflowSource need={NEED}>
      <ListWindowNotice />
      <NotulenView meetings={meetings} />
    </WorkflowSource>
  );
}
