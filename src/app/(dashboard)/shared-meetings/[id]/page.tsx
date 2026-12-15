import { notFound } from "next/navigation";

import { SharedMeetingDetailView } from "@/components/meetings/shared-meeting-view";
import { CLASSIFICATION_LABEL, MEETING_MODE_LABEL, MEETING_STATUS_LABEL, MINUTE_STATUS_LABEL } from "@/domain/labels";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Rapat Dibagikan | YP-MMS" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Meeting = {
  id: string; meeting_number: string | null; title: string; purpose: string | null; classification: keyof typeof CLASSIFICATION_LABEL;
  status: keyof typeof MEETING_STATUS_LABEL; mode: keyof typeof MEETING_MODE_LABEL; location: string | null; starts_at: string; ends_at: string | null;
  leader_id: string; notetaker_id: string | null; org_node_id: string;
};
type Decision = { id?: string; text?: string; basis?: string; needsAction?: boolean };
type Content = { agendaNotes?: { agendaOrder?: number; discussion?: string }[]; conclusion?: string; obstacles?: string; recommendations?: string; decisions?: Decision[] };

/** Rapat yang dibagikan kepada Super Admin: hanya baca (PRD §5). RLS menolak rapat yang tidak dibagikan, jadi hasilnya 404. */
export default async function SharedMeetingPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole(ADMIN_ROLES);
  const { id } = await params;

  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const { data: meeting } = await supabase
    .from("meetings")
    .select("id, meeting_number, title, purpose, classification, status, mode, location, starts_at, ends_at, leader_id, notetaker_id, org_node_id")
    .eq("id", id)
    .maybeSingle<Meeting>();

  if (!meeting) notFound();

  const [agendas, participants, minute, unit, responsibleRes, grantRes, namesRes] = await Promise.all([
    supabase.from("meeting_agendas").select("position, topic").eq("meeting_id", id).order("position"),
    supabase.from("meeting_participants").select("user_id, attendance_status").eq("meeting_id", id),
    supabase.from("meeting_minutes").select("status, content").eq("meeting_id", id).maybeSingle<{ status: keyof typeof MINUTE_STATUS_LABEL; content: Content }>(),
    supabase.from("org_nodes").select("name").eq("id", meeting.org_node_id).maybeSingle<{ name: string }>(),
    // Penanggung jawab rapat dan keterangan pembagian (siapa, kapan, catatan); sebelum migrasi diterapkan, baris penanggung jawab tidak tampil.
    supabase.rpc("meeting_responsible_names", { p_meeting: id }),
    supabase.from("meeting_access").select("granted_by, note, created_at").eq("meeting_id", id).maybeSingle<{ granted_by: string | null; note: string | null; created_at: string }>(),
    // Nama orang di rapat ini, terbaca oleh yang boleh melihat rapat (Super Admin Unit tidak membaca profil di luar unitnya); sebelum migrasi diterapkan: pembacaan profil biasa.
    supabase.rpc("meeting_viewer_names", { p_meeting: id }),
  ]);
  const rows = (participants.data ?? []) as { user_id: string; attendance_status: string }[];
  const grant = grantRes.data;
  const responsible = responsibleRes.error ? [] : ((responsibleRes.data ?? []) as { full_name: string; is_primary: boolean }[]);
  const people = [meeting.leader_id, meeting.notetaker_id, grant?.granted_by, ...rows.map((p) => p.user_id)].filter((x): x is string => !!x);
  const viewerNames = namesRes.error ? null : ((namesRes.data ?? []) as { user_id: string; full_name: string }[]);
  const { data: profileRows } = viewerNames ? { data: null } : await supabase.from("profiles").select("id, full_name").in("id", people);
  const profiles = viewerNames ? viewerNames.map((n) => ({ id: n.user_id, full_name: n.full_name })) : profileRows;
  const name = (uid: string | null) => (uid ? ((profiles ?? []).find((p) => p.id === uid)?.full_name as string | undefined) ?? "—" : "—");
  const content = minute.data?.content ?? {};
  const topics = new Map(((agendas.data ?? []) as { position: number; topic: string }[]).map((a) => [a.position, a.topic]));

  return (
    <SharedMeetingDetailView
      backHref="/shared-meetings"
      meeting={{
        title: meeting.title,
        number: meeting.meeting_number,
        classification: CLASSIFICATION_LABEL[meeting.classification] ?? meeting.classification,
        status: MEETING_STATUS_LABEL[meeting.status] ?? meeting.status,
        info: [
          ["Waktu", `${formatDateTime(meeting.starts_at)} – ${meeting.ends_at ? formatDateTime(meeting.ends_at) : "sampai selesai"}`],
          ["Unit", unit.data?.name ?? "—"],
          ["Bentuk", `${MEETING_MODE_LABEL[meeting.mode] ?? meeting.mode}${meeting.location ? ` · ${meeting.location}` : ""}`],
          ["Pimpinan rapat", name(meeting.leader_id)],
          ["Notulis", name(meeting.notetaker_id)],
          ...(responsible.length ? [["Penanggung jawab rapat", responsible.map((r) => (r.is_primary && responsible.length > 1 ? `${r.full_name} (utama)` : r.full_name)).join(", ")] as [string, string]] : []),
          ["Tujuan", meeting.purpose || "—"],
          ...(grant ? [["Dibagikan oleh", `${name(grant.granted_by)}, ${formatDateTime(grant.created_at)}`] as [string, string], ...(grant.note ? [["Catatan pembagian", grant.note] as [string, string]] : [])] : []),
        ],
        participants: rows.map((p) => ({ id: p.user_id, name: name(p.user_id), attendance: p.attendance_status })),
        minute: minute.data
          ? {
              status: MINUTE_STATUS_LABEL[minute.data.status] ?? minute.data.status,
              agenda: (content.agendaNotes ?? []).map((n, i) => ({ topic: topics.get(n.agendaOrder ?? 0) ?? `Agenda ${n.agendaOrder ?? i + 1}`, discussion: String(n.discussion ?? "") })),
              sections: ([["Kesimpulan", content.conclusion], ["Kendala", content.obstacles], ["Rekomendasi", content.recommendations]] as [string, string | undefined][])
                .filter((s): s is [string, string] => !!s[1]),
              decisions: (content.decisions ?? []).map((d, i) => ({ id: d.id ?? String(i), text: d.text ?? "", basis: d.basis ?? "", needsAction: !!d.needsAction })),
            }
          : null,
      }}
    />
  );
}
