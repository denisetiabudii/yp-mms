import { WorkflowSource } from "@/components/auth/workflow-source";
import { getMeetingQueries } from "@/lib/meeting-data/server";

import { MeetingsView } from "./meetings-view";

export default async function MeetingsPage() {
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return (
    <WorkflowSource>
      <MeetingsView meetings={meetings} />
    </WorkflowSource>
  );
}
