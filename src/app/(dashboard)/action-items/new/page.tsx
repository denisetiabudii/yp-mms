import { getMeetingQueries } from "@/lib/meeting-data/server";

import { NewActionItemView } from "./new-action-item-view";

export default async function NewActionItemPage() {
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();

  return <NewActionItemView meetings={meetings} />;
}
