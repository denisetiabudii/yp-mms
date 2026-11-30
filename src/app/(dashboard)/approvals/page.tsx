import { getMeetingQueries } from "@/lib/meeting-data/server";

import { ApprovalsView } from "./approvals-view";

export default async function ApprovalsPage() {
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return <ApprovalsView meetings={meetings} />;
}
