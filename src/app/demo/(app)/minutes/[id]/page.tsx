"use client";

import * as React from "react";
import Link from "@/components/plain-link";

import { MinuteEditor, type MinuteDemoBinding } from "@/components/minutes/minute-editor";
import { useDemoDb, useDemoRun, useDemoSession } from "@/components/demo/use-demo";
import { reviewMinute, saveMinuteDraft, startMinuteAmendment, submitMinute } from "@/domain/commands/minutes";
import { canEditMinute, canReviewMinute } from "@/domain/policy";
import { selectMeetingDetail, toMinuteModel } from "@/domain/selectors";
import { createBlankMinute } from "@/lib/minutes";

export default function DemoMinuteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const db = useDemoDb();
  const session = useDemoSession();
  const run = useDemoRun();

  const detail = db && session ? selectMeetingDetail(db, session.actor, id) : null;

  // Netral: tidak ada dan tidak boleh dilihat tampil sama (cegah penebakan ID).
  if (!db || !session || !detail) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="text-xl font-bold text-slate-800">Notulen tidak ditemukan</h1>
        <p className="mt-2 text-sm text-slate-500">Rapat ini tidak ada atau tidak dapat Anda lihat.</p>
        <Link href="/demo/minutes" className="mt-6 inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium btn-neutral">
          Kembali ke daftar notulen
        </Link>
      </div>
    );
  }

  const meetingRec = db.meetings.find((m) => m.id === id)!;
  const minuteRec = db.minutes.find((m) => m.meetingId === id);
  const minute = minuteRec ? toMinuteModel(db, minuteRec) : createBlankMinute(detail.meeting);
  const actor = session.actor;

  const binding: MinuteDemoBinding = {
    canEdit: canEditMinute(db, actor, meetingRec, minuteRec),
    canReview: canReviewMinute(db, actor, meetingRec, minuteRec),
    canAmend: minuteRec?.status === "disetujui" && (meetingRec.notetakerId === actor.id || meetingRec.leaderId === actor.id),
    onSaveDraft: (content) => {
      const r = run((d, a) => saveMinuteDraft(d, a, id, content));

      return r.ok ? { ok: true } : { ok: false, message: r.error.message };
    },
    onSubmit: (content) => {
      const r = run((d, a) => submitMinute(d, a, id, content));

      return r.ok ? { ok: true, version: r.data.version } : { ok: false, message: r.error.message };
    },
    onReview: (decision, note) => {
      const r = run((d, a) => reviewMinute(d, a, id, decision, note));

      if (!r.ok) return { ok: false, message: r.error.message };

      // PRD 10: keputusan yang memerlukan aksi perlu minimal satu tindak lanjut. Persetujuan TIDAK ditahan; hanya diberi tahu.
      return {
        ok: true,
        notice: r.data.awaitingFollowUp > 0 ? `${r.data.awaitingFollowUp} keputusan memerlukan tindak lanjut dan belum memilikinya. Buat tindak lanjutnya di modul Tindak Lanjut.` : undefined,
      };
    },
    onAmend: (reason) => {
      const r = run((d, a) => startMinuteAmendment(d, a, id, reason));

      return r.ok ? { ok: true } : { ok: false, message: r.error.message };
    },
  };

  // key: editor dibuat ulang dari data tersimpan setiap kali notulen berubah (status, versi, riwayat) atau pengguna berganti.
  const key = [id, actor.id, minuteRec?.status ?? "none", minuteRec?.updatedAt ?? "-", db.minuteVersions.filter((v) => v.meetingId === id).length].join("|");

  return <MinuteEditor key={key} meeting={detail.meeting} initialMinute={minute} demo={binding} />;
}
