"use client";

import * as React from "react";
import Link from "@/components/plain-link";
import { Lock } from "lucide-react";

import { NewMeetingForm, type MeetingFormPayload, type MeetingFormResult } from "@/app/(dashboard)/meetings/new/new-meeting-form";
import { useDataSource } from "@/components/auth/data-source";
import { meetingPayloadToInput } from "@/components/demo/demo-bridge";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { meetingLockMessage, updateMeeting } from "@/domain/commands/meetings";
import { canCreateMeetingAt } from "@/domain/policy";
import { selectMeetingDetail } from "@/domain/selectors";

function Blocked({ id, title, text }: { id: string; title: string; text: string }) {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
        <Lock className="size-7" />
      </div>
      <h1 className="text-xl font-bold text-slate-800">{title}</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">{text}</p>
      <Link href={`/demo/meetings/${id}`} className="mt-6 inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium btn-neutral">
        Kembali ke detail rapat
      </Link>
    </div>
  );
}

export default function DemoEditMeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const db = useDemoDb();
  const session = useDemoSession();
  const source = useDataSource();
  const act = useDemoAction();

  const detail = db && session ? selectMeetingDetail(db, session.actor, id) : null;

  if (!detail) return <Blocked id={id} title="Rapat tidak ditemukan" text="Rapat ini tidak ada atau tidak dapat Anda lihat." />;

  if (!detail.canManage) {
    return <Blocked id={id} title="Anda tidak berwenang" text="Hanya Direktur/Mudir Unit, Manager, atau Kepala Divisi yang cakupannya meliputi rapat ini yang dapat mengubahnya." />;
  }

  const rec = db!.meetings.find((m) => m.id === id)!;
  const lock = meetingLockMessage(rec);

  if (lock) return <Blocked id={id} title="Rapat tidak dapat diubah" text={lock} />;

  const group = db!.orgNodes.find((n) => n.kind === "grup" && n.isActive);
  const groupNode = group && (rec.orgNodeId === group.id || canCreateMeetingAt(db!, session!.actor, group.id)) ? { id: group.id, name: group.name } : undefined;

  function onSave(payload: MeetingFormPayload): MeetingFormResult {
    const input = meetingPayloadToInput(source?.people ?? [], payload);
    const result = act((d, a) => updateMeeting(d, a, id, input), { success: "Perubahan rapat berhasil disimpan.", dedupeKey: `update-meeting:${id}` });

    return result.ok ? { ok: true, meetingId: result.data.meetingId } : { ok: false, message: result.error.message, field: result.error.field };
  }

  return <NewMeetingForm key={id} initialDate="" meeting={detail.meeting} onSave={onSave} groupNode={groupNode} types={db!.meetingTypes.filter((t) => t.isActive !== false || t.id === rec.meetingTypeId)} teams={(db!.teams ?? []).filter((t) => t.isActive)} />;
}
