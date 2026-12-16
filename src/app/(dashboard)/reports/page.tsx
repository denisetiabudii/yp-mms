import { redirect } from "next/navigation";

import { requireWorkflow } from "@/lib/auth/guards";
import { canViewReports } from "@/lib/auth/capabilities";
import { getSessionState } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { loadWorkflowData } from "@/lib/workflow-data/server";
import { reviewSlaDays } from "@/lib/workflow-settings";

import { ReportsView } from "./reports-view";

export const metadata = { title: "Laporan | YP-MMS" };

export default async function ReportsPage() {
  await requireWorkflow();
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");
  if (!canViewReports(session.user.role)) redirect("/dashboard?info=tanpa-laporan");

  // Data database (sudah dibatasi RLS); tanpa modul database, tampilan prototipe yang ada tidak berubah.
  const data = await loadWorkflowData();
  const supabase = await createClient();
  const sla = await supabase.from("app_settings").select("value").eq("key", "minute_review_sla_days").maybeSingle();

  return (
    <ReportsView
      viewer={{ id: session.user.id, name: data?.selfLabel ?? session.user.fullName, role: session.user.role }}
      data={data ? { meetings: data.value.meetings, actions: data.value.actions, minutes: data.value.minutes, slaDays: reviewSlaDays(sla.data?.value) } : undefined}
    />
  );
}
