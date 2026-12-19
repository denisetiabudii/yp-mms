import { WorkflowSource } from "@/components/auth/workflow-source";
import { prefetchWorkflowData, type WorkflowNeed } from "@/lib/workflow-data/server";

import { requireWorkflow } from "@/lib/auth/guards";
import { loadActionRows } from "@/lib/action-data/server";
import { getSessionState } from "@/lib/auth/session";
import { manageableIds } from "@/lib/meeting-data/manageable";
import { createClient } from "@/lib/supabase/server";
import ActionItemsView from "./action-items-view";

/** Hanya data yang dipakai layar ini. */
const NEED: WorkflowNeed = { actions: true, names: true, selectable: true };

export const metadata = { title: "Tindak Lanjut | YP-MMS" };

export default async function ActionItemsPage() {
  await requireWorkflow();
  prefetchWorkflowData(NEED);

  // Lencana peran di daftar: rapat yang dikelola pengguna (satu panggilan massal) dan, untuk instruksi langsung, apakah ia CEO atau Direktur unit.
  // Hanya petunjuk tampilan; database yang menentukan hak.
  let managedMeetingIds: string[] = [];
  let manageDirect = false;
  const session = await getSessionState();

  if (session.status === "ok") {
    try {
      const rows = await loadActionRows();
      const ids = [...new Set((rows ?? []).map((r) => r.meeting_id).filter((id): id is string => !!id))];

      managedMeetingIds = (await manageableIds(await createClient(), ids)).filter((id): id is string => !!id);
      manageDirect = session.user.role === "ceo" || session.user.role === "direktur_unit";
    } catch {
      // Tanpa lencana bila gagal; daftar tetap tampil.
    }
  }

  return (
    <WorkflowSource need={NEED} actionsNotice>
      <ActionItemsView managedMeetingIds={managedMeetingIds} manageDirect={manageDirect} />
    </WorkflowSource>
  );
}
