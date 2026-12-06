import { WorkflowSource } from "@/components/auth/workflow-source";
import { requireWorkflow } from "@/lib/auth/guards";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { PendingWork } from "@/components/work/pending-work";
import { listHandoffInbox, listMyDrafts, listMyHandoffs, listUnreadNotices } from "@/lib/work-drafts/server";

import { DashboardView } from "./dashboard-view";

export const metadata = { title: "Dasbor | YP-MMS" };

export default async function DashboardPage() {
  await requireWorkflow();
  const queries = await getMeetingQueries();
  const [meetings, drafts, notices, handoffs, inbox] = await Promise.all([queries.listVisible(), listMyDrafts(), listUnreadNotices(), listMyHandoffs(), listHandoffInbox()]);

  return (
    <WorkflowSource actionsNotice>
      <PendingWork drafts={drafts} notices={notices} handoffs={handoffs} inbox={inbox} />
      <DashboardView meetings={meetings} />
    </WorkflowSource>
  );
}
