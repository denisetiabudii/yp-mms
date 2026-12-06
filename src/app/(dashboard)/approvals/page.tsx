import { WorkflowSource } from "@/components/auth/workflow-source";
import { requireWorkflow } from "@/lib/auth/guards";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { createClient } from "@/lib/supabase/server";
import { reviewSlaDays } from "@/lib/workflow-settings";

import { ApprovalsView } from "./approvals-view";

export const metadata = { title: "Persetujuan Notulen | YP-MMS" };

export default async function ApprovalsPage() {
  await requireWorkflow();
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();
  const supabase = await createClient();
  const sla = await supabase.from("app_settings").select("value").eq("key", "minute_review_sla_days").maybeSingle();

  return (
    <WorkflowSource>
      <ApprovalsView meetings={meetings} slaDays={reviewSlaDays(sla.data?.value)} />
    </WorkflowSource>
  );
}
