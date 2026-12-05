import * as React from "react";

import { WorkflowDataProvider } from "@/components/auth/workflow-data";
import { loadWorkflowData } from "@/lib/workflow-data/server";

/** Server component: bungkus halaman alur kerja dengan data database. Tanpa modul database, anak dirender apa adanya. */
export async function WorkflowSource({ children, actionsNotice = false }: { children: React.ReactNode; actionsNotice?: boolean }) {
  const data = await loadWorkflowData();

  if (!data) return <>{children}</>;

  return (
    <WorkflowDataProvider value={data.value} selfLabel={data.selfLabel}>
      {actionsNotice && !data.actionsEnabled && (
        <p role="status" className="mb-4 rounded-lg border border-dashed border-slate-300 p-3 text-sm text-slate-600">
          Penyimpanan tindak lanjut belum diaktifkan di lingkungan ini.
        </p>
      )}
      {children}
    </WorkflowDataProvider>
  );
}
