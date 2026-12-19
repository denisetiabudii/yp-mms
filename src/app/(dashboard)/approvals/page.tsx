import { WorkflowSource } from "@/components/auth/workflow-source";
import { prefetchWorkflowData, type WorkflowNeed } from "@/lib/workflow-data/server";
import { requireWorkflow } from "@/lib/auth/guards";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { createClient } from "@/lib/supabase/server";
import { reviewSlaDays } from "@/lib/workflow-settings";

import { ApprovalsView } from "./approvals-view";

/** Hanya data yang dipakai layar ini. */
const NEED: WorkflowNeed = { minutes: true, names: true };

export const metadata = { title: "Persetujuan Notulen | YP-MMS" };

export default async function ApprovalsPage() {
  await requireWorkflow();
  prefetchWorkflowData(NEED);
  const queries = await getMeetingQueries();
  const supabase = await createClient();
  const [meetings, sla] = await Promise.all([queries.listVisible(), supabase.from("app_settings").select("value").eq("key", "minute_review_sla_days").maybeSingle()]);

  return (
    <WorkflowSource need={NEED}>
      <ApprovalsView meetings={meetings} slaDays={reviewSlaDays(sla.data?.value)} smartDefault />
    </WorkflowSource>
  );
}
