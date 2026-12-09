import { WorkflowSource } from "@/components/auth/workflow-source";
import { requireWorkflow } from "@/lib/auth/guards";
import { getMeetingQueries } from "@/lib/meeting-data/server";

import { CalendarView } from "./calendar-view";
import { ListWindowNotice } from "@/components/work/list-window-notice";

export const metadata = { title: "Kalender Rapat | YP-MMS" };

export default async function CalendarPage() {
  await requireWorkflow();
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return (
    <WorkflowSource>
      <ListWindowNotice />
      <CalendarView meetings={meetings} />
    </WorkflowSource>
  );
}
