import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { CLASSIFICATION_LABEL, MEETING_MODE_LABEL, MEETING_STATUS_LABEL, MINUTE_STATUS_LABEL } from "@/domain/labels";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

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
    supabase.from("meeting_minutes").select("status, content, approved_at").eq("meeting_id", id).maybeSingle<{ status: keyof typeof MINUTE_STATUS_LABEL; content: Content; approved_at: string | null }>(),
    supabase.from("org_nodes").select("name").eq("id", meeting.org_node_id).maybeSingle<{ name: string }>(),
  ]);
  const people = [meeting.leader_id, meeting.notetaker_id, ...(participants.data ?? []).map((p) => p.user_id as string)].filter((x): x is string => !!x);
  const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", people);
  const name = (uid: string | null) => (uid ? ((profiles ?? []).find((p) => p.id === uid)?.full_name as string | undefined) ?? "—" : "—");
  const content = minute.data?.content ?? {};
  const topics = new Map((agendas.data ?? []).map((a) => [a.position as number, a.topic as string]));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-3">
        <Link href="/shared-meetings" className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-blue-700"><ArrowLeft className="size-4" />Kembali ke Rapat Dibagikan</Link>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-600">Hanya baca · dibagikan oleh pengelola rapat</p>
          <h1 className="text-2xl font-bold tracking-tight">{meeting.title}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge variant="outline">{meeting.meeting_number ?? "Tanpa nomor"}</Badge>
            <Badge variant="outline">{CLASSIFICATION_LABEL[meeting.classification] ?? meeting.classification}</Badge>
            <Badge variant="outline">{MEETING_STATUS_LABEL[meeting.status] ?? meeting.status}</Badge>
          </div>
        </div>
      </div>

      <section aria-labelledby="info" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 id="info" className="mb-3 text-base font-semibold">Informasi rapat</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {[
            ["Waktu", `${formatDateTime(meeting.starts_at)} – ${formatDateTime(meeting.ends_at)}`],
            ["Unit", unit.data?.name ?? "—"],
            ["Bentuk", `${MEETING_MODE_LABEL[meeting.mode] ?? meeting.mode}${meeting.location ? ` · ${meeting.location}` : ""}`],
            ["Pimpinan rapat", name(meeting.leader_id)],
            ["Notulis", name(meeting.notetaker_id)],
            ["Tujuan", meeting.purpose || "—"],
          ].map(([k, v]) => (
            <div key={k}><dt className="text-xs text-slate-600">{k}</dt><dd className="whitespace-pre-line">{v}</dd></div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="peserta" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 id="peserta" className="mb-3 text-base font-semibold">Peserta ({participants.data?.length ?? 0})</h2>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {(participants.data ?? []).map((p) => (
            <li key={p.user_id as string}>{name(p.user_id as string)} <span className="text-slate-600">· {p.attendance_status as string}</span></li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="notulen" className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
        <h2 id="notulen" className="text-base font-semibold">
          Notulen {minute.data ? <Badge variant="outline" className="ml-2">{MINUTE_STATUS_LABEL[minute.data.status] ?? minute.data.status}</Badge> : null}
        </h2>
        {!minute.data ? (
          <p className="text-sm text-slate-600">Notulen belum dibuat.</p>
        ) : (
          <>
            {(content.agendaNotes ?? []).map((n, i) => (
              <div key={i}>
                <h3 className="text-sm font-semibold">{topics.get(n.agendaOrder ?? 0) ?? `Agenda ${n.agendaOrder ?? i + 1}`}</h3>
                <p className="whitespace-pre-line text-sm">{n.discussion || "—"}</p>
              </div>
            ))}
            {([["Kesimpulan", content.conclusion], ["Kendala", content.obstacles], ["Rekomendasi", content.recommendations]] as const).map(([k, v]) =>
              v ? (
                <div key={k}><h3 className="text-sm font-semibold">{k}</h3><p className="whitespace-pre-line text-sm">{v}</p></div>
              ) : null,
            )}
            <div>
              <h3 className="text-sm font-semibold">Keputusan ({content.decisions?.length ?? 0})</h3>
              <ol className="ml-5 list-decimal space-y-1 text-sm">
                {(content.decisions ?? []).map((d, i) => (
                  <li key={d.id ?? i}>
                    {d.text}
                    {d.basis ? <span className="text-slate-600"> — {d.basis}</span> : null}
                    {d.needsAction ? <span className="ml-1 text-xs text-slate-600">(memerlukan tindak lanjut)</span> : null}
                  </li>
                ))}
              </ol>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
