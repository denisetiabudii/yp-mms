import { redirect } from "next/navigation";

import { requireWorkflow } from "@/lib/auth/guards";
import { DatabaseNewActionItem } from "@/app/(dashboard)/action-items/database-action-views";
import { WorkflowSource } from "@/components/auth/workflow-source";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { loadWorkflowData } from "@/lib/workflow-data/server";

import { NewActionItemView } from "./new-action-item-view";

export const metadata = { title: "Tindak Lanjut Baru | YP-MMS" };

export default async function NewActionItemPage() {
  await requireWorkflow();
  const data = await loadWorkflowData();

  if (data?.actionsEnabled) {
    // Sama dengan Demo: halaman fitur yang pasti ditolak tidak dibuka.
    if (!data.value.permissions?.createAction) redirect("/action-items");

    return (
      <WorkflowSource>
        <DatabaseNewActionItem />
      </WorkflowSource>
    );
  }

  if (data) {
    return (
      <p role="status" className="mx-auto max-w-md rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
        Penyimpanan tindak lanjut belum diaktifkan di lingkungan ini.
      </p>
    );
  }

  const queries = await getMeetingQueries();

  return <NewActionItemView meetings={await queries.listVisible()} />;
}
