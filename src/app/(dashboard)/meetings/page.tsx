import { WorkflowSource } from "@/components/auth/workflow-source";
import { requireWorkflow } from "@/lib/auth/guards";
import { getMeetingQueries } from "@/lib/meeting-data/server";

import { MeetingsView } from "./meetings-view";

export const metadata = { title: "Rapat | YP-MMS" };

export default async function MeetingsPage() {
  await requireWorkflow();
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return (
    <WorkflowSource>
      <MeetingsView meetings={meetings} />
    </WorkflowSource>
  );
}
