"use client";

import * as React from "react";
import Link from "@/components/plain-link";

import { MeetingDetailView } from "@/app/(dashboard)/meetings/[id]/meeting-detail-view";
import { useDataSource } from "@/components/auth/data-source";
import { DemoMeetingExtras } from "@/components/demo/demo-meeting-extras";
import { OwnAttendance } from "@/components/meetings/own-attendance";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { cancelMeeting, saveRoster } from "@/domain/commands/meetings";
import { selectMeetingDetail } from "@/domain/selectors";
import type { Meeting } from "@/lib/meeting-data/model";

export default function DemoMeetingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const db = useDemoDb();
  const session = useDemoSession();
  const source = useDataSource();
  const act = useDemoAction();

  const detail = db && session ? selectMeetingDetail(db, session.actor, id) : null;

  // Netral: tidak ada dan tidak boleh dilihat tampil sama (cegah penebakan ID).
  if (!detail) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="text-xl font-bold text-slate-800">Rapat tidak ditemukan</h1>
        <p className="mt-2 text-sm text-slate-500">Rapat ini tidak ada atau tidak dapat Anda lihat.</p>
        <Link href="/demo/meetings" className="mt-6 inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium btn-neutral">
          Kembali ke daftar rapat
        </Link>
      </div>
    );
  }

  const openActionItems = (source?.actions ?? []).filter((a) => a.meetingId === id && a.status !== "Selesai" && a.status !== "Dibatalkan").length;

  // Kehadiran sendiri, sama dengan halaman rapat Produksi.
  const own = db!.participants.find((p) => p.meetingId === id && p.userId === session!.actor.id);
  const saveOwn = (status: string, note: string) => {
    act((d, a) => saveRoster(d, a, id, d.participants.filter((p) => p.meetingId === id).map((p) => (p.userId === a.id ? { userId: p.userId, attendanceStatus: status, absenceNote: note } : { userId: p.userId, attendanceStatus: p.attendanceStatus, absenceNote: p.absenceNote ?? "" }))), { success: "Kehadiran berhasil disimpan.", dedupeKey: `own-attendance:${id}:${status}:${note}` });
  };

  return (
    <MeetingDetailView
      meeting={detail.meeting}
      canManage={detail.canManage}
      openActionItems={openActionItems}
      onCancel={(reason) => {
        const result = act((d, a) => cancelMeeting(d, a, id, reason), { success: "Rapat berhasil dibatalkan.", dedupeKey: `cancel-meeting:${id}` });

        return result.ok ? { ok: true } : { ok: false, message: result.error.message };
      }}
      extra={
        <>
          {own && detail.meeting.status !== "Dibatalkan" && (
            <OwnAttendance key={`${own.attendanceStatus}:${own.absenceNote ?? ""}`} meeting={detail.meeting} status={own.attendanceStatus as Meeting["participants"][number]["attendance"]} note={own.absenceNote ?? ""} pending={false} onSave={saveOwn} />
          )}
          <DemoMeetingExtras meetingId={id} />
        </>
      }
    />
  );
}
