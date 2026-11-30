import { getMeetingQueries } from "@/lib/meeting-data/server";

import { ParticipantsPageView } from "./participants-view";

export default async function ParticipantsPage() {
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return <ParticipantsPageView meetings={meetings} />;
}
