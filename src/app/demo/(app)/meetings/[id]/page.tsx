"use client";

import * as React from "react";
import Link from "next/link";

import { MeetingDetailView } from "@/app/(dashboard)/meetings/[id]/meeting-detail-view";
import { useDataSource } from "@/components/auth/data-source";
import { DemoMeetingExtras } from "@/components/demo/demo-meeting-extras";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { cancelMeeting } from "@/domain/commands/meetings";
import { selectMeetingDetail } from "@/domain/selectors";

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

  return (
    <MeetingDetailView
      meeting={detail.meeting}
      canManage={detail.canManage}
      openActionItems={openActionItems}
      onCancel={(reason) => {
        const result = act((d, a) => cancelMeeting(d, a, id, reason), { success: "Rapat berhasil dibatalkan.", dedupeKey: `cancel-meeting:${id}` });

        return result.ok ? { ok: true } : { ok: false, message: result.error.message };
      }}
      extra={<DemoMeetingExtras meetingId={id} />}
    />
  );
}
