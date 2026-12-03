"use client";

import { NewActionItemView, type ActionFormPayload, type ActionFormResult } from "@/app/(dashboard)/action-items/new/new-action-item-view";
import { useDataSource } from "@/components/auth/data-source";
import { idByName } from "@/components/demo/demo-bridge";
import { DemoFeatureGuard } from "@/components/demo/feature-guard";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { canCreateAnyAction } from "@/domain/capabilities";
import { createAction } from "@/domain/commands/actions";
import type { Priority } from "@/domain/types";

export default function DemoNewActionItemPage() {
  const source = useDataSource();
  const act = useDemoAction();

  function onSave(payload: ActionFormPayload): ActionFormResult {
    const people = source?.people ?? [];
    const result = act(
      (db, actor) =>
      createAction(db, actor, {
        title: payload.title,
        meetingId: payload.meetingId || null,
        decisionId: payload.decisionId || null,
        picId: idByName(people, payload.pic) ?? "",
        supporterIds: payload.supporters.map((name) => idByName(people, name)).filter((id): id is string => !!id),
        deadline: payload.deadline,
        deadlineTime: payload.deadlineTime,
        priority: payload.priority.toLowerCase() as Priority,
        expectedResult: payload.expectedResult,
        verifierId: idByName(people, payload.verifier) ?? "",
      }),
      { success: "Tindak Lanjut berhasil dibuat.", dedupeKey: `create-action:${payload.title}|${payload.meetingId}|${payload.decisionId}` },
    );

    return result.ok ? { ok: true, actionId: result.data.actionId } : { ok: false, message: result.error.message, field: result.error.field };
  }

  return (
    <DemoFeatureGuard allow={canCreateAnyAction}>
      <NewActionItemView meetings={source?.meetings ?? []} onSave={onSave} />
    </DemoFeatureGuard>
  );
}
