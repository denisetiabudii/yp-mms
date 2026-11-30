import { getMeetingQueries } from "@/lib/meeting-data/server";

import { CalendarView } from "./calendar-view";

export default async function CalendarPage() {
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return <CalendarView meetings={meetings} />;
}
