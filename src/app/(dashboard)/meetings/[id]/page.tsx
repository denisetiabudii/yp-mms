import { notFound } from "next/navigation";

import { requireWorkflow } from "@/lib/auth/guards";
import { WorkflowSource } from "@/components/auth/workflow-source";
import { loadActionPeople } from "@/lib/action-data/server";
import { ACTION_ITEMS, isOpen } from "@/lib/actions";
import { getSessionState } from "@/lib/auth/session";
import { labelPeople, loadMeetingDirectory, type DirectoryClient } from "@/lib/meeting-data/directory";
import { participantScope } from "@/lib/participant-scope";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { loadAccessRows, loadManagerRows } from "@/lib/meeting-data/access-rows";
import { createClient } from "@/lib/supabase/server";

import { DatabaseMeetingControls } from "./database-meeting-controls";
import { DatabaseMeetingDetail } from "./database-meeting-detail";
import { DatabaseActionNotes } from "./database-action-notes";
import { MeetingDetailView } from "./meeting-detail-view";
import { MeetingShare } from "@/components/meetings/meeting-share";
import { MeetingScopeCard } from "@/components/meetings/meeting-scope-card";
import { scopeOptionsBelow, type ScopeNodeOption } from "@/lib/scope-options";

import { saveMeetingScopeAction } from "../scope-actions";
import { loadLockInfo } from "@/lib/meeting-data/lock";
import { ChangeRequests, type ChangeRow } from "./change-requests";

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

  // Membatalkan hanya oleh penanggung jawab utama (migrasi 20261229000000; sebelumnya mengikuti hak kelola).
  const cancelCheck = counter ? await counter.rpc("can_cancel_meeting", { p_meeting: meeting.id }) : null;
  const canCancel = cancelCheck && !cancelCheck.error ? cancelCheck.data === true : canManage;

  // Rapat terkunci (migrasi 20270228000000): tidak ada yang dapat mengubahnya, termasuk penanggung jawab utama.
  const lock = counter ? await loadLockInfo(counter as never, meeting.id) : undefined;
  const frozen = lock?.locked === true;

  // Rapat dari database: tambahkan kontrol tulis. Identitas dari sesi, bukan dari klien.
  const isModerator = session?.status === "ok" && meeting.moderatorId === session.user.id;
  const supabase = session && (canManage || canManageAccess || isModerator) ? await createClient() : null;
  const notesClient = isDb && session?.status === "ok" ? await createClient() : null;
  const [directory, admins, grants, listed, canNoteRes, noteRows, attendanceRes, changesRes] = await Promise.all([
    supabase ? loadMeetingDirectory(supabase as unknown as DirectoryClient) : null,
    // Hanya Super Admin yang cakupannya mencakup unit rapat (migrasi 20270222000000); sebelum migrasi, daftar lama.
    supabase && canManageAccess ? supabase.rpc("meeting_shareable_admins", { p_meeting: meeting.id }).then((r) => (r.error ? supabase.rpc("shareable_super_admins") : r)) : null,
    supabase && canManageAccess ? loadAccessRows(supabase, meeting.id) : null,
    supabase && canManageAccess ? loadManagerRows(supabase, meeting.id) : null,
    notesClient ? notesClient.rpc("can_create_action", { p_meeting: meeting.id }) : null,
    notesClient ? notesClient.from("action_notes").select("id, text, decision_id, created_by, created_at").eq("meeting_id", meeting.id).order("created_at", { ascending: true }) : null,
    supabase && (canManageAccess || isModerator) ? supabase.rpc("attendance_editable", { p_meeting: meeting.id }) : null,
    supabase && (canManageAccess || isModerator) ? supabase.rpc("meeting_change_list", { p_meeting: meeting.id }) : null,
  ]);
  // Permintaan perubahan yang menunggu persetujuan penanggung jawab utama (migrasi 20270301000000); sebelum itu daftarnya kosong.
  const changeRows: ChangeRow[] = changesRes && !changesRes.error
    ? ((changesRes.data ?? []) as { id: string; summary: string; status: string; requested_by_name: string | null; created_at: string; decided_by_name: string | null; decision_note: string | null; mine: boolean; can_decide: boolean }[]).map((r) => ({
        id: r.id, summary: r.summary, status: r.status, requestedBy: r.requested_by_name ?? "", createdAt: r.created_at, decidedBy: r.decided_by_name, note: r.decision_note, mine: r.mine, canDecide: r.can_decide && !frozen,
      }))
    : [];
  // Peserta yang boleh diurus pengguna ini (penanggung jawab utama: semua; penanggung jawab biasa dan moderator: yang bukan penanggung jawab atau moderator).
  const attendanceRows = ((attendanceRes?.data ?? []) as { user_id: string; pending: boolean }[]).map((r) => ({ userId: r.user_id, pending: r.pending }));
  const staffPeople = directory?.ok ? labelPeople(directory.directory.people) : [];
  const adminPeople = ((admins?.data ?? []) as { id: string; full_name: string }[]).map((p) => ({ id: p.id, label: `${p.full_name} (Super Admin, hanya baca)` }));
  const people = staffPeople;
  // Pilihan notulis dan izin akses dibatasi seperti saat membuat rapat: unit penyelenggara beserta turunannya, ditambah tingkat
  // di atasnya sampai grup. `people` yang lengkap tetap dipakai untuk menampilkan nama yang sudah tercatat.
  const inScope = directory?.ok && meeting.orgNodeId ? participantScope(directory.directory, meeting.orgNodeId) : null;
  const scopedPeople = inScope ? people.filter((p) => inScope.has(p.id)) : people;
  // Akun nonaktif tetap disebut namanya; akun yang sudah dihapus dinyatakan begitu (migrasi 20261231000000).
  const known = supabase && canManageAccess ? await supabase.rpc("meeting_people_names", { p_meeting: meeting.id }) : null;
  const namesById = new Map(((known?.data ?? []) as { user_id: string; full_name: string; is_active: boolean }[]).map((p) => [p.user_id, p.is_active ? p.full_name : `${p.full_name} (akun nonaktif)`]));
  const nameOf = (id: string) => [...people, ...adminPeople].find((p) => p.id === id)?.label ?? namesById.get(id) ?? (known && !known.error ? "Akun telah dihapus" : "(nama tidak tersedia)");
  const access = (grants?.rows ?? []).map((g) => ({ userId: g.user_id, name: nameOf(g.user_id), note: g.note, canEdit: !!g.can_edit }));
  // Urutan: akun Anda, lalu penanggung jawab utama, lalu yang lain.
  const me = session?.status === "ok" ? session.user.id : "";
  const managers = (listed?.rows ?? [])
    .map((m) => ({ userId: m.user_id, name: nameOf(m.user_id), isPrimary: !!m.is_primary }))
    .sort((a, b) => Number(b.userId === me) - Number(a.userId === me) || Number(b.isPrimary) - Number(a.isPrimary) || a.name.localeCompare(b.name, "id"));
  // Calon penanggung jawab: hanya yang memang layak (migrasi 20261230000000; sebelumnya semua pengguna).
  const candidates = supabase && canManageAccess ? await supabase.rpc("meeting_manager_candidates", { p_meeting: meeting.id }) : null;
  const managerCandidates = candidates && !candidates.error ? people.filter((p) => ((candidates.data ?? []) as string[]).includes(p.id)) : people;
  // Penanggung jawab utama (hanya tampilan; database memeriksa ulang). Sebelum migrasi 20261228000000: semua penanggung jawab setara.
  const primaryCheck = supabase && canManageAccess ? await supabase.rpc("is_primary_manager", { p_meeting: meeting.id }) : null;
  const hasPrimaryRules = !!primaryCheck && !primaryCheck.error;
  const isPrimary = hasPrimaryRules ? primaryCheck.data === true : canManageAccess;
  const eligible = supabase && isPrimary && hasPrimaryRules ? await supabase.rpc("meeting_eligible_grantees", { p_meeting: meeting.id }) : null;
  const eligibleGrantees = (eligible?.data ?? []) as string[];
  // Cakupan rapat per node (Tahap E): hanya pengelola, bukan rapat Rahasia, dan setelah migrasi diterapkan (kolom scope_nodes ada).
  let scopeCard: { ownerName: string; options: ScopeNodeOption[]; selected: string[] } | null = null;

  if (isDb && canManage && supabase) {
    const ownerQuery = await supabase.from("meetings").select("org_node_id, scope_nodes, classification").eq("id", meeting.id).maybeSingle();
    const owner = ownerQuery.error ? null : ownerQuery.data;

    if (owner && owner.classification !== "rahasia") {
      const nodes = await supabase.from("org_nodes").select("id, parent_id, kind, name, is_active, sort_order");
      const rows = (nodes.data ?? []) as { id: string; parent_id: string | null; kind: string; name: string; is_active: boolean; sort_order: number }[];
      const options = scopeOptionsBelow(rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, parentId: r.parent_id, isActive: r.is_active, sortOrder: r.sort_order })), owner.org_node_id as string);
      scopeCard = { ownerName: rows.find((r) => r.id === owner.org_node_id)?.name ?? "node pemilik", options, selected: (owner.scope_nodes ?? []) as string[] };
    }
  }

  // Nama penanggung jawab terlihat oleh semua yang boleh melihat rapat; sebelum migrasi diterapkan, barisnya tidak ditampilkan.
  const responsibleRes = isDb && session?.status === "ok" ? await (await createClient()).rpc("meeting_responsible_names", { p_meeting: meeting.id }) : null;
  const responsible = responsibleRes && !responsibleRes.error ? ((responsibleRes.data ?? []) as { full_name: string; is_primary: boolean }[]).map((r) => ({ name: r.full_name, primary: r.is_primary })) : undefined;
  const shown = responsible ? { ...meeting, responsible } : meeting;
  const canNote = canNoteRes?.data === true;
  const noteList = (noteRows?.data ?? []) as { id: string; text: string; decision_id: string | null; created_by: string }[];
  const authors = noteList.length ? new Map((await loadActionPeople()).map((p) => [p.id, p.full_name])) : new Map<string, string>();

  return (
    <WorkflowSource>
      {session?.status !== "ok" && <MeetingDetailView meeting={shown} canManage={canManage} openActionItems={openActionItems} />}
      {session?.status === "ok" && (
        <DatabaseMeetingDetail meeting={shown} canManage={canManage && !frozen} canCancel={canCancel && !frozen} openActionItems={openActionItems}>
      <MeetingShare meeting={meeting} />
      {changeRows.length > 0 && <ChangeRequests meetingId={meeting.id} rows={changeRows} />}
      {session?.status === "ok" && <DatabaseMeetingControls ceoIds={directory?.ok ? directory.directory.people.filter((p) => p.isCeo).map((p) => p.id) : []} meeting={meeting} canManage={canManage} currentUserId={session.user.id} people={scopedPeople} sharePeople={adminPeople} access={access} canManageAccess={canManageAccess} attendance={attendanceRows} lock={lock} managers={managers} isPrimary={isPrimary} eligibleGrantees={eligibleGrantees} editGrants={hasPrimaryRules} managerCandidates={managerCandidates} waitingCount={changeRows.filter((r) => r.status === "menunggu").length} />}
      {scopeCard && !frozen && <MeetingScopeCard ownerName={scopeCard.ownerName} options={scopeCard.options} selected={scopeCard.selected} onSave={saveMeetingScopeAction.bind(null, meeting.id)} />}
      {notesClient && (canNote || noteList.length > 0) && (
        <DatabaseActionNotes meetingId={meeting.id} canNote={canNote && !frozen} notes={noteList.map((n) => ({ id: n.id, text: n.text, decisionId: n.decision_id, author: authors.get(n.created_by) ?? "" }))} />
      )}
        </DatabaseMeetingDetail>
      )}
    </WorkflowSource>
  );
}
