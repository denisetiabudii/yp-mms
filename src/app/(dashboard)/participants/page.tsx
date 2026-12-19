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
  // Siapa yang boleh diurus pengguna ini per rapat (migrasi 20270227000000): penanggung jawab utama semua; penanggung jawab biasa dan moderator
  // peserta yang bukan penanggung jawab atau moderator. Database memeriksa ulang setiap perubahan.
  const moderated = meetings.filter((m) => m.moderatorId === session.user.id).map((m) => m.id);
  const editableChecks = await Promise.all([...new Set([...managed, ...moderated])].map(async (id) => ({ id, res: await supabase.rpc("attendance_editable", { p_meeting: id }) })));
  // Peran pengguna pada tiap rapat, untuk mengelompokkan daftar (migrasi 20270228000000); sebelum itu: pengelola atau peserta.
  const rolesRes = await supabase.rpc("my_meeting_roles", { p_ids: meetings.map((m) => m.id) });
  const roles: Record<string, string> = rolesRes.error
    ? Object.fromEntries(meetings.map((m) => [m.id, managed.includes(m.id) ? "pengelola" : "peserta"]))
    : Object.fromEntries(((rolesRes.data ?? []) as { meeting_id: string; role: string }[]).map((r) => [r.meeting_id, r.role]));
  const editable = Object.fromEntries(editableChecks.map((c) => [c.id, ((c.res.data ?? []) as { user_id: string }[]).map((r) => r.user_id)]));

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
      selfName={labels.get(session.user.id) ?? session.user.fullName}
      people={candidates.map((p) => ({ id: p.id, name: labels.get(p.id) ?? p.name, position: p.position, unitId: "", orgNodeIds: [] }))}
      userIds={Object.fromEntries([...labels].map(([id, label]) => [label, id]))}
      managed={managed}
      editable={editable}
      roles={roles}
      notesSupported={notes.data === true}
      initialMeetingId={typeof meeting === "string" ? meeting : undefined}
    />
  );
}
