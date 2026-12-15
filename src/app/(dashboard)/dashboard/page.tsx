import { WorkflowSource } from "@/components/auth/workflow-source";
import { prefetchWorkflowData, type WorkflowNeed } from "@/lib/workflow-data/server";
import { requireWorkflow } from "@/lib/auth/guards";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { PendingWork } from "@/components/work/pending-work";
import { listHandoffInbox, listMyDrafts, listMyHandoffs, listUnreadNotices } from "@/lib/work-drafts/server";

import { DashboardView } from "./dashboard-view";
import { ListWindowNotice } from "@/components/work/list-window-notice";
import { Greeting } from "@/components/dashboard/greeting";
import { TodayCard } from "@/components/dashboard/today-card";
import { loadGreeting } from "@/lib/greeting-data";

/** Hanya data yang dipakai layar ini. */
const NEED: WorkflowNeed = { minutes: true, actions: true, names: true };

export const metadata = { title: "Dasbor | YP-MMS" };

export default async function DashboardPage() {
  await requireWorkflow();
  prefetchWorkflowData(NEED);
  const queries = await getMeetingQueries();
  const [meetings, drafts, notices, handoffs, inbox, greeting] = await Promise.all([queries.listVisible(), listMyDrafts(), listUnreadNotices(), listMyHandoffs(), listHandoffInbox(), loadGreeting()]);

  return (
    <WorkflowSource need={NEED} actionsNotice>
      <DashboardView
        meetings={meetings}
        intro={
          greeting && (
            <>
              <Greeting name={greeting.name} isNew={greeting.isNew} serverHour={greeting.serverHour} />
              <TodayCard meetings={meetings} viewerId={greeting.id} />
            </>
          )
        }
        notices={
          <>
            <ListWindowNotice />
            <PendingWork drafts={drafts} notices={notices} handoffs={handoffs} inbox={inbox} />
          </>
        }
      />
    </WorkflowSource>
  );
}
