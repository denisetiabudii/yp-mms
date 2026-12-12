"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";

import { NewMeetingForm, type MeetingFormPayload, type MeetingFormResult } from "@/app/(dashboard)/meetings/new/new-meeting-form";
import { useDataSource } from "@/components/auth/data-source";
import { meetingPayloadToInput } from "@/components/demo/demo-bridge";
import { DemoFeatureGuard } from "@/components/demo/feature-guard";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { canCreateAnyMeeting } from "@/domain/capabilities";
import { createMeeting, setMeetingScopeNodes } from "@/domain/commands/meetings";
import { canCreateMeetingAt } from "@/domain/policy";

/** Hanya terima tanggal nyata berformat YYYY-MM-DD (mis. dari kalender). */
function validDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";

  const parsed = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : "";
}

function Inner() {
  const params = useSearchParams();
  const source = useDataSource();
  const act = useDemoAction();
  const initialDate = validDate(params.get("date"));
  const db = useDemoDb();
  const session = useDemoSession();
  const group = db?.orgNodes.find((n) => n.kind === "grup" && n.isActive);
  const allowedNodeIds = db && session ? db.orgNodes.filter((n) => canCreateMeetingAt(db, session.actor, n.id)).map((n) => n.id) : undefined;
  const groupNode = db && session && group && canCreateMeetingAt(db, session.actor, group.id) ? { id: group.id, name: group.name } : undefined;
  const types = db?.meetingTypes.filter((t) => t.isActive !== false);

  function onSave(payload: MeetingFormPayload): MeetingFormResult {
    const input = meetingPayloadToInput(source?.people ?? [], payload);
    const result = act((db, actor) => createMeeting(db, actor, input), { success: "Rapat berhasil dibuat.", dedupeKey: `create-meeting:${input.title}|${input.date}|${input.startTime}` });

    if (result.ok && payload.scopeNodes?.length) {
      const meetingId = result.data.meetingId;

      // Cakupan dipilih di formulir: disimpan setelah rapat ada; gagal tidak membatalkan rapat.
      act((db, actor) => setMeetingScopeNodes(db, actor, meetingId, payload.scopeNodes ?? []), { success: "Cakupan rapat berhasil disimpan." });
    }

    return result.ok ? { ok: true, meetingId: result.data.meetingId } : { ok: false, message: result.error.message, field: result.error.field };
  }

  return <NewMeetingForm key={initialDate} initialDate={initialDate} onSave={onSave} groupNode={groupNode} allowedNodeIds={allowedNodeIds} types={types} teams={(db?.teams ?? []).filter((t) => t.isActive)} />;
}

export default function DemoNewMeetingPage() {
  return (
    <DemoFeatureGuard allow={canCreateAnyMeeting}>
      <Suspense fallback={null}>
        <Inner />
      </Suspense>
    </DemoFeatureGuard>
  );
}
