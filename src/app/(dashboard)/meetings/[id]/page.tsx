import { notFound } from "next/navigation";

import { requireWorkflow } from "@/lib/auth/guards";
import { WorkflowSource } from "@/components/auth/workflow-source";
import { loadActionPeople } from "@/lib/action-data/server";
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
import { AccessWatcher } from "@/components/auth/access-watcher";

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
  const isDb = meeting.source === "database";
  // Setiap panggilan ke database memakan waktu jaringan; yang tidak saling bergantung dijalankan bersamaan.
  const session = isDb ? await getSessionState() : null;
  const counter = isDb && session?.status === "ok" ? await createClient() : null;
  const open = counter ? await counter.from("action_items").select("id", { count: "exact", head: true }).eq("meeting_id", meeting.id).not("status", "in", "(selesai,dibatalkan)") : null;
  const openActionItems = isDb
    ? (open?.count ?? 0)
    : ACTION_ITEMS.filter((a) => a.meetingId === meeting.id && isOpen(a.status)).length;

  // Rapat dari database: tambahkan kontrol tulis. Identitas dari sesi, bukan dari klien.
  const supabase = session && (canManage || canManageAccess) ? await createClient() : null;
  const notesClient = isDb && session?.status === "ok" ? await createClient() : null;
  const [directory, admins, grants, listed, canNoteRes, noteRows] = await Promise.all([
    supabase ? loadMeetingDirectory(supabase as unknown as DirectoryClient) : null,
    supabase && canManageAccess ? supabase.rpc("shareable_super_admins") : null,
    supabase && canManageAccess ? supabase.from("meeting_access").select("user_id, note").eq("meeting_id", meeting.id) : null,
    supabase && canManageAccess ? supabase.from("meeting_managers").select("user_id").eq("meeting_id", meeting.id) : null,
    notesClient ? notesClient.rpc("can_create_action", { p_meeting: meeting.id }) : null,
    notesClient ? notesClient.from("action_notes").select("id, text, decision_id, created_by, created_at").eq("meeting_id", meeting.id).order("created_at", { ascending: true }) : null,
  ]);
  const staffPeople = directory?.ok ? labelPeople(directory.directory.people) : [];
  const adminPeople = ((admins?.data ?? []) as { id: string; full_name: string }[]).map((p) => ({ id: p.id, label: `${p.full_name} (Super Admin, hanya baca)` }));
  const people = staffPeople;
  const nameOf = (id: string) => [...people, ...adminPeople].find((p) => p.id === id)?.label ?? "(nama tidak tersedia)";
  const access = ((grants?.data ?? []) as { user_id: string; note: string | null }[]).map((g) => ({ userId: g.user_id, name: nameOf(g.user_id), note: g.note }));
  const managers = ((listed?.data ?? []) as { user_id: string }[]).map((m) => ({ userId: m.user_id, name: nameOf(m.user_id) }));
  const canNote = canNoteRes?.data === true;
  const noteList = (noteRows?.data ?? []) as { id: string; text: string; decision_id: string | null; created_by: string }[];
  const authors = noteList.length ? new Map((await loadActionPeople()).map((p) => [p.id, p.full_name])) : new Map<string, string>();

  return (
    <WorkflowSource>
      {session?.status === "ok" && <AccessWatcher target={{ kind: "meeting", id: meeting.id }} />}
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
