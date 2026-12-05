import { WorkflowSource } from "@/components/auth/workflow-source";
import { getMeetingQueries } from "@/lib/meeting-data/server";

import { ArchiveView } from "./archive-view";

export default async function ArchivePage() {
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return (
    <WorkflowSource>
      <ArchiveView meetings={meetings} />
    </WorkflowSource>
  );
}
