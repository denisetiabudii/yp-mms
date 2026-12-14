import { requireWorkflow } from "@/lib/auth/guards";
import { getFeatureAccess } from "@/lib/auth/workflow-access";
import { loadMeetingDirectory, type DirectoryClient } from "@/lib/meeting-data/directory";
import { loadMeetingRequests } from "@/lib/meeting-requests";
import { createClient } from "@/lib/supabase/server";

import { RequestsView } from "./requests-view";

export const metadata = { title: "Pengajuan Rapat | YP-MMS" };

export default async function MeetingRequestsPage() {
  await requireWorkflow();

  const loaded = await loadMeetingRequests();

  if (!loaded) {
    return <p role="status" className="mx-auto max-w-3xl rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Fitur pengajuan rapat belum diaktifkan di database ini.</p>;
  }

  // Siapa boleh mengajukan: yang boleh membuat rapat, atas nama node yang dapat ia buatkan rapat (bukan grup).
  const supabase = await createClient();
  const directory = (await getFeatureAccess()).createMeeting ? await loadMeetingDirectory(supabase as unknown as DirectoryClient) : null;
  const units = directory?.ok ? directory.directory.units : [];
  const creatable = directory?.ok ? (directory.directory.creatableNodes ?? []) : [];
  const allowed = (id: string) => creatable.length === 0 || creatable.includes(id);
  const nodes = units.flatMap((u) => [
    ...(allowed(u.id) ? [{ id: u.id, name: u.name, unitId: u.id }] : []),
    ...u.sub.filter((x) => allowed(x.id)).map((x) => ({ id: x.id, name: `${x.name} (${u.name})`, unitId: u.id })),
  ]);

  return (
    <RequestsView
      requests={loaded.requests}
      processor={loaded.processor}
      // Hanya yang dapat membuat rapat tingkat grup yang bisa menjadwalkan.
      canSchedule={!!(directory?.ok && directory.directory.group)}
      nodes={nodes}
      units={units.map((u) => ({ id: u.id, name: u.name }))}
    />
  );
}
