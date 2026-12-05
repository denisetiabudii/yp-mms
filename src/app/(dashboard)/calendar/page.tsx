import { WorkflowSource } from "@/components/auth/workflow-source";
import { getMeetingQueries } from "@/lib/meeting-data/server";

import { CalendarView } from "./calendar-view";

export default async function CalendarPage() {
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return (
    <WorkflowSource>
      <CalendarView meetings={meetings} />
    </WorkflowSource>
  );
}
