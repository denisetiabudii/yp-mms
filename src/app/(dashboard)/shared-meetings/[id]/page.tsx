import { notFound } from "next/navigation";

import { SharedMeetingDetailView } from "@/components/meetings/shared-meeting-view";
import { CLASSIFICATION_LABEL, MEETING_MODE_LABEL, MEETING_STATUS_LABEL, MINUTE_STATUS_LABEL } from "@/domain/labels";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { AccessWatcher } from "@/components/auth/access-watcher";

export const metadata = { title: "Rapat Dibagikan | YP-MMS" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Meeting = {
  id: string; meeting_number: string | null; title: string; purpose: string | null; classification: keyof typeof CLASSIFICATION_LABEL;
  status: keyof typeof MEETING_STATUS_LABEL; mode: keyof typeof MEETING_MODE_LABEL; location: string | null; starts_at: string; ends_at: string;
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

  const [agendas, participants, minute, unit] = await Promise.all([
    supabase.from("meeting_agendas").select("position, topic").eq("meeting_id", id).order("position"),
    supabase.from("meeting_participants").select("user_id, attendance_status").eq("meeting_id", id),
    supabase.from("meeting_minutes").select("status, content").eq("meeting_id", id).maybeSingle<{ status: keyof typeof MINUTE_STATUS_LABEL; content: Content }>(),
    supabase.from("org_nodes").select("name").eq("id", meeting.org_node_id).maybeSingle<{ name: string }>(),
  ]);
  const rows = (participants.data ?? []) as { user_id: string; attendance_status: string }[];
  const people = [meeting.leader_id, meeting.notetaker_id, ...rows.map((p) => p.user_id)].filter((x): x is string => !!x);
  const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", people);
  const name = (uid: string | null) => (uid ? ((profiles ?? []).find((p) => p.id === uid)?.full_name as string | undefined) ?? "—" : "—");
  const content = minute.data?.content ?? {};
  const topics = new Map(((agendas.data ?? []) as { position: number; topic: string }[]).map((a) => [a.position, a.topic]));

  return (
    <>
    <AccessWatcher target={{ kind: "meeting", id }} home="/shared-meetings" />
    <SharedMeetingDetailView
      backHref="/shared-meetings"
      meeting={{
        title: meeting.title,
        number: meeting.meeting_number,
        classification: CLASSIFICATION_LABEL[meeting.classification] ?? meeting.classification,
        status: MEETING_STATUS_LABEL[meeting.status] ?? meeting.status,
        info: [
          ["Waktu", `${formatDateTime(meeting.starts_at)} – ${formatDateTime(meeting.ends_at)}`],
          ["Unit", unit.data?.name ?? "—"],
          ["Bentuk", `${MEETING_MODE_LABEL[meeting.mode] ?? meeting.mode}${meeting.location ? ` · ${meeting.location}` : ""}`],
          ["Pimpinan rapat", name(meeting.leader_id)],
          ["Notulis", name(meeting.notetaker_id)],
          ["Tujuan", meeting.purpose || "—"],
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
    </>
  );
}
