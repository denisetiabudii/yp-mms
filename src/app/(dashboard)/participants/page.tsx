import { redirect } from "next/navigation";

import { requireWorkflow } from "@/lib/auth/guards";
import { uniqueLabels } from "@/lib/action-data/model";
import { getSessionState } from "@/lib/auth/session";
import { detectMeetingModule, type ProbeClient } from "@/lib/meeting-data/availability";
import { loadMeetingDirectory, type DirectoryClient } from "@/lib/meeting-data/directory";
import { getMeetingQueries, MODULE_UNAVAILABLE_PATH } from "@/lib/meeting-data/server";
import { createClient } from "@/lib/supabase/server";

import { participantScope } from "@/lib/participant-scope";

import { DatabaseRoster } from "./database-roster";
import { manageableIds } from "@/lib/meeting-data/manageable";

export const metadata = { title: "Manajemen Peserta Rapat | YP-MMS" };

type Props = {
  searchParams: Promise<{ meeting?: string | string[] }>;
};

export default async function ParticipantsPage({ searchParams }: Props) {
  await requireWorkflow();
  const queries = await getMeetingQueries();
  const meetings = await queries.listVisible();
  const supabase = await createClient();

  // Modul rapat database belum diterapkan: dinyatakan terang-terangan, tidak pernah memakai tampilan prototipe.
  if ((await detectMeetingModule(supabase as unknown as ProbeClient)) === "not_enabled") redirect(MODULE_UNAVAILABLE_PATH);

  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  const { meeting } = await searchParams;
  const [rights, directory, notes] = await Promise.all([
    manageableIds(supabase, meetings.map((m) => m.id)),
    loadMeetingDirectory(supabase as unknown as DirectoryClient),
    supabase.rpc("attendance_note_supported"),
  ]);
  const managed = rights.filter((id): id is string => !!id);

  // Satu label unik per orang untuk seluruh layar (daftar hadir, rekap, dan pilihan tambah).
  const known = new Map<string, { id: string; full_name: string; position_label: string }>();

  for (const m of meetings) (m.participantIds ?? []).forEach((id, i) => known.set(id, { id, full_name: m.participants[i]?.name ?? "", position_label: m.participants[i]?.position ?? "" }));
  const candidates = directory.ok && managed.length ? directory.directory.people : [];

  for (const p of candidates) if (!known.has(p.id)) known.set(p.id, { id: p.id, full_name: p.name, position_label: p.position });

  const labels = uniqueLabels([...known.values()]);
  const named = meetings.map((m) => ({
    ...m,
    leader: (m.leaderId && labels.get(m.leaderId)) || m.leader,
    notetaker: (m.notetakerId && labels.get(m.notetakerId)) || m.notetaker,
    moderator: (m.moderatorId && labels.get(m.moderatorId)) || m.moderator,
    participants: m.participants.map((p, i) => ({ ...p, name: labels.get(m.participantIds?.[i] ?? "") ?? p.name })),
  }));

  // Penambahan peserta dibatasi pada lingkup unit penyelenggara tiap rapat (sama dengan formulir rapat).
  const allowed = directory.ok
    ? Object.fromEntries(meetings.filter((m) => managed.includes(m.id) && m.orgNodeId).map((m) => [m.id, [...participantScope(directory.directory, m.orgNodeId!)].map((id) => labels.get(id) ?? "").filter(Boolean)]))
    : undefined;

  return (
    <DatabaseRoster
      allowed={allowed}
      meetings={named}
      currentUserId={session.user.id}
      selfName={labels.get(session.user.id) ?? session.user.fullName}
      people={candidates.map((p) => ({ id: p.id, name: labels.get(p.id) ?? p.name, position: p.position, unitId: "", orgNodeIds: [] }))}
      userIds={Object.fromEntries([...labels].map(([id, label]) => [label, id]))}
      managed={managed}
      notesSupported={notes.data === true}
      initialMeetingId={typeof meeting === "string" ? meeting : undefined}
    />
  );
}
