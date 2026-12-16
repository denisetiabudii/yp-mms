"use client";

import * as React from "react";
import Link from "@/components/plain-link";

import { DemoAdminOnly } from "@/components/demo/admin-guard";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { SharedMeetingDetailView } from "@/components/meetings/shared-meeting-view";
import { CLASSIFICATION_LABEL, MEETING_MODE_LABEL, MEETING_STATUS_LABEL, MINUTE_STATUS_LABEL } from "@/domain/labels";
import { canReadSharedMeeting, responsibleManagers } from "@/domain/policy";
import { formatDateTime } from "@/lib/dates";

/** Mode Demo: rincian rapat yang dibagikan kepada Super Admin (hanya baca). Tidak dibagikan = tampil sama dengan tidak ada. */
export default function DemoSharedMeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const db = useDemoDb();
  const session = useDemoSession();

  if (!db || !session) return null;

  const meeting = db.meetings.find((m) => m.id === id);

  if (!meeting || !canReadSharedMeeting(db, session.actor, meeting)) {
    return (
      <DemoAdminOnly>
        <div className="mx-auto max-w-md py-16 text-center">
          <h1 className="text-xl font-bold text-slate-800">Rapat tidak ditemukan</h1>
          <p className="mt-2 text-sm text-slate-600">Rapat ini tidak ada atau tidak dibagikan kepada Anda.</p>
          <Link href="/demo/shared-meetings" className="mt-6 inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium btn-neutral">Kembali ke Rapat Dibagikan</Link>
        </div>
      </DemoAdminOnly>
    );
  }

  const name = (uid: string | null | undefined) => (uid ? db.profiles.find((p) => p.id === uid)?.fullName ?? "—" : "—");
  const unit = db.orgNodes.find((n) => n.id === meeting.orgNodeId)?.name ?? "—";
  const topics = new Map(db.agendas.filter((a) => a.meetingId === id).map((a) => [a.position, a.topic]));
  const minute = db.minutes.find((m) => m.meetingId === id);
  const c = minute?.content;
  const managers = responsibleManagers(db, meeting);
  const primaryId = (db.meetingManagers ?? []).find((m) => m.meetingId === id && m.isPrimary)?.userId;
  const grant = db.accessGrants.find((g) => g.meetingId === id && g.userId === session.actor.id);

  return (
    <DemoAdminOnly>
      <SharedMeetingDetailView
        backHref="/demo/shared-meetings"
        meeting={{
          title: meeting.title,
          number: meeting.number,
          classification: CLASSIFICATION_LABEL[meeting.classification],
          status: MEETING_STATUS_LABEL[meeting.status],
          info: [
            ["Waktu", `${formatDateTime(meeting.startsAt)}${meeting.endsAt ? ` – ${formatDateTime(meeting.endsAt)}` : " – selesai"}`],
            ["Unit", unit],
            ["Bentuk", `${MEETING_MODE_LABEL[meeting.mode]}${meeting.location ? ` · ${meeting.location}` : ""}`],
            ["Pimpinan rapat", name(meeting.leaderId)],
            ["Notulis", name(meeting.notetakerId)],
            ...(managers.length ? [["Penanggung jawab rapat", managers.map((uid) => (uid === primaryId && managers.length > 1 ? `${name(uid)} (utama)` : name(uid))).join(", ")] as [string, string]] : []),
            ["Tujuan", meeting.purpose || "—"],
            ...(grant ? [["Dibagikan oleh", `${name(grant.grantedBy)}, ${formatDateTime(grant.createdAt)}`] as [string, string], ...(grant.note ? [["Catatan pembagian", grant.note] as [string, string]] : [])] : []),
          ],
          participants: db.participants.filter((p) => p.meetingId === id).map((p) => ({ id: p.userId, name: name(p.userId), attendance: p.attendanceStatus })),
          minute: minute && c
            ? {
                status: MINUTE_STATUS_LABEL[minute.status],
                agenda: c.agendaNotes.map((n) => ({ topic: topics.get(n.agendaOrder) ?? `Agenda ${n.agendaOrder}`, discussion: n.discussion })),
                sections: ([["Kesimpulan", c.conclusion], ["Kendala", c.obstacles], ["Rekomendasi", c.recommendations]] as [string, string][]).filter((s) => !!s[1]),
                decisions: c.decisions.map((d) => ({ id: d.id, text: d.text, basis: d.basis, needsAction: d.needsAction })),
              }
            : null,
        }}
      />
    </DemoAdminOnly>
  );
}
