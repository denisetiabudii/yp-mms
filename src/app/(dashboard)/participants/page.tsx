import { redirect } from "next/navigation";

import { getSessionState } from "@/lib/auth/session";
import { detectMeetingModule, type ProbeClient } from "@/lib/meeting-data/availability";
import { DIRECTORY_FAILURE_MESSAGE, loadMeetingDirectory, type DirectoryClient } from "@/lib/meeting-data/directory";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { createClient } from "@/lib/supabase/server";

import { DatabaseRoster } from "./database-roster";
import { ParticipantsPageView } from "./participants-view";

type Props = {
  searchParams: Promise<{ meeting?: string | string[] }>;
};

export default async function ParticipantsPage({ searchParams }: Props) {
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();
  const supabase = await createClient();

  // Modul rapat database belum diterapkan: tampilan prototipe yang ada tidak berubah.
  if ((await detectMeetingModule(supabase as unknown as ProbeClient)) === "not_enabled") {
    return <ParticipantsPageView meetings={meetings} />;
  }

  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  const { meeting } = await searchParams;
  const requested = meetings.find((m) => m.id === meeting);
  const chosen = requested ?? meetings.find((m) => m.status === "Dijadwalkan") ?? meetings[0];
  const selected = chosen ? await queries.getById(chosen.id) : null;

  // Daftar orang hanya diperlukan (dan hanya diizinkan database) untuk pengelola.
  const directory = selected?.canManage ? await loadMeetingDirectory(supabase as unknown as DirectoryClient) : null;

  return (
    <DatabaseRoster
      options={meetings.map((m) => ({ id: m.id, title: m.title, date: m.date, status: m.status }))}
      selected={selected}
      currentUserId={session.user.id}
      people={directory?.ok ? directory.directory.people : []}
      directoryError={directory && !directory.ok ? DIRECTORY_FAILURE_MESSAGE[directory.reason] : undefined}
    />
  );
}
