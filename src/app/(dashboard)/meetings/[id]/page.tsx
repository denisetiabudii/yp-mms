import { notFound } from "next/navigation";

import { requireWorkflow } from "@/lib/auth/guards";
import { WorkflowSource } from "@/components/auth/workflow-source";
import { loadActionPeople, loadActionRows } from "@/lib/action-data/server";
import { ACTION_ITEMS, isOpen } from "@/lib/actions";
import { getSessionState } from "@/lib/auth/session";
import { labelPeople, loadMeetingDirectory, type DirectoryClient } from "@/lib/meeting-data/directory";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { createClient } from "@/lib/supabase/server";

import { DatabaseMeetingControls } from "./database-meeting-controls";
import { DatabaseMeetingDetail } from "./database-meeting-detail";
import { DatabaseActionNotes } from "./database-action-notes";
import { MeetingDetailView } from "./meeting-detail-view";
import { MeetingShare } from "@/components/meetings/meeting-share";

export const metadata = { title: "Detail Rapat | YP-MMS" };

type Props = {
  // Next.js 15+: params berupa Promise.
  params: Promise<{ id: string }>;
};

export default async function MeetingDetailPage({ params }: Props) {
  await requireWorkflow();
  const { id } = await params;
  const queries = await getMeetingQueries();
  const detail = await queries.getById(id);

  // Netral: tidak membedakan "tidak ada" dari "tidak boleh dilihat" (cegah IDOR). Penyaringan
  // dilakukan sumber data (dummy sekarang; nanti RLS can_view_meeting() yang menentukan).
  if (!detail) notFound();

  const { meeting, canManage, canManageAccess = false } = detail;
  const stored = meeting.source === "database" ? await loadActionRows() : null;
  const openActionItems = meeting.source === "database"
    ? (stored ?? []).filter((a) => a.meeting_id === meeting.id && a.status !== "selesai" && a.status !== "dibatalkan").length
    : ACTION_ITEMS.filter((a) => a.meetingId === meeting.id && isOpen(a.status)).length;

  // Rapat dari database: tambahkan kontrol tulis (mulai/selesai, notulis, kehadiran sendiri, batalkan). Identitas dari sesi, bukan dari klien.
  const session = meeting.source === "database" ? await getSessionState() : null;

  // Daftar orang untuk menetapkan notulis: hanya untuk pengelola (database menolaknya bagi yang lain).
  const supabase = session && (canManage || canManageAccess) ? await createClient() : null;
  const directory = supabase ? await loadMeetingDirectory(supabase as unknown as DirectoryClient) : null;
  const staffPeople = directory?.ok ? labelPeople(directory.directory.people) : [];
  // PRD §5: pengelola dapat membagikan rapat kepada Super Admin untuk DIBACA (bukan peserta). Hanya untuk daftar izin akses.
  const admins = supabase && canManageAccess ? await supabase.rpc("shareable_super_admins") : null;
  const adminPeople = ((admins?.data ?? []) as { id: string; full_name: string }[]).map((p) => ({ id: p.id, label: `${p.full_name} (Super Admin, hanya baca)` }));
  const people = staffPeople;
  // Izin akses dan penanggung jawab: hanya penanggung jawab yang mengaturnya (RLS membatasi daftarnya).
  const nameOf = (id: string) => [...people, ...adminPeople].find((p) => p.id === id)?.label ?? "(nama tidak tersedia)";
  const grants = supabase && canManageAccess ? await supabase.from("meeting_access").select("user_id, note").eq("meeting_id", meeting.id) : null;
  const access = ((grants?.data ?? []) as { user_id: string; note: string | null }[]).map((g) => ({ userId: g.user_id, name: nameOf(g.user_id), note: g.note }));
  const listed = supabase && canManageAccess ? await supabase.from("meeting_managers").select("user_id").eq("meeting_id", meeting.id) : null;
  const managers = ((listed?.data ?? []) as { user_id: string }[]).map((m) => ({ userId: m.user_id, name: nameOf(m.user_id) }));

  // Catatan tanpa penugasan: pihak yang boleh membuat tindak lanjut dari rapat ini (database memeriksa ulang).
  const notesClient = stored && session?.status === "ok" ? await createClient() : null;
  const canNote = notesClient ? (await notesClient.rpc("can_create_action", { p_meeting: meeting.id })).data === true : false;
  const noteRows = notesClient ? await notesClient.from("action_notes").select("id, text, decision_id, created_by, created_at").eq("meeting_id", meeting.id).order("created_at", { ascending: true }) : null;
  const noteList = (noteRows?.data ?? []) as { id: string; text: string; decision_id: string | null; created_by: string }[];
  const authors = noteList.length ? new Map((await loadActionPeople()).map((p) => [p.id, p.full_name])) : new Map<string, string>();

  return (
    <WorkflowSource>
      {session?.status !== "ok" && <MeetingDetailView meeting={meeting} canManage={canManage} openActionItems={openActionItems} />}
      {session?.status === "ok" && (
        <DatabaseMeetingDetail meeting={meeting} canManage={canManage} openActionItems={openActionItems}>
      <MeetingShare meeting={meeting} />
      {session?.status === "ok" && <DatabaseMeetingControls meeting={meeting} canManage={canManage} currentUserId={session.user.id} people={people} sharePeople={adminPeople} access={access} canManageAccess={canManageAccess} managers={managers} />}
      {notesClient && (canNote || noteList.length > 0) && (
        <DatabaseActionNotes meetingId={meeting.id} canNote={canNote} notes={noteList.map((n) => ({ id: n.id, text: n.text, decisionId: n.decision_id, author: authors.get(n.created_by) ?? "" }))} />
      )}
        </DatabaseMeetingDetail>
      )}
    </WorkflowSource>
  );
}
