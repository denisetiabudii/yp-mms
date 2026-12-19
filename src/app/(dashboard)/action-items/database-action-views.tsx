"use client";

import * as React from "react";

import { cancelActionItemAction, createActionItemAction, reassignActionItemAction, updateActionProgressAction, verifyActionItemAction, type ActionResult } from "@/app/(dashboard)/action-items/actions";
import { NewActionItemView, type ActionFormPayload, type ActionFormResult } from "@/app/(dashboard)/action-items/new/new-action-item-view";
import { ActionDetail, type ActionDemoBinding } from "@/components/actions/action-detail";
import { useDataSource, usePeople } from "@/components/auth/data-source";
import type { ActionRole } from "@/lib/action-roles";
import type { ActionItem } from "@/lib/actions";

/** Layar tindak lanjut bersama, terikat ke database. Hak di sini hanya petunjuk tampilan; database memeriksa ulang. */

const idByLabel = (people: ReturnType<typeof usePeople>, label: string) => people.find((p) => p.name === label)?.id;

export function DatabaseActionDetail({ item, rights }: { item: ActionItem; rights: { isPic: boolean; canUpdate: boolean; canVerify: boolean; canManage: boolean; roles: ActionRole[] } }) {
  const people = usePeople();
  const version = item.version!;

  const finish = (result: ActionResult<unknown>) => {
    if (!result.ok) return { ok: false as const, message: result.error };

    // Server Action sudah menyegarkan halaman ini (revalidatePath) dalam jawabannya; refresh kedua hanya mengulang render.

    return { ok: true as const };
  };

  const binding: ActionDemoBinding = {
    ...rights,
    onUpdate: async (input) => finish(await updateActionProgressAction(item.id, version, { done: input.status === "Menunggu verifikasi", progress: input.progress, note: input.note, obstacle: input.obstacle, evidence: input.evidence })),
    onVerify: async (decision, note) => finish(await verifyActionItemAction(item.id, version, decision, note)),
    onReassign: async (change, reason) => {
      const picId = change.picName ? idByLabel(people, change.picName) : undefined;

      if (change.picName && !picId) return { ok: false, message: "PIC tidak ditemukan." };

      const deadline = change.deadline || change.deadlineTime ? { date: change.deadline ?? item.deadline, time: change.deadlineTime ?? item.deadlineTime ?? "23:59" } : undefined;

      return finish(await reassignActionItemAction(item.id, version, { deadline, picId }, reason));
    },
    onCancel: async (reason) => finish(await cancelActionItemAction(item.id, version, reason)),
  };

  // key: tampilan dibuat ulang dari data tersimpan setiap kali tugas berubah.
  return <ActionDetail key={`${item.id}:${version}`} initialItem={item} database={binding} />;
}

export function DatabaseNewActionItem() {
  const source = useDataSource();
  const people = usePeople();
  // Satu ID permintaan per isian: pengiriman ulang tidak membuat tugas ganda.
  const request = React.useRef<{ key: string; id: string } | null>(null);

  async function onSave(payload: ActionFormPayload): Promise<ActionFormResult> {
    const picId = idByLabel(people, payload.pic);
    const verifierId = idByLabel(people, payload.verifier);

    if (!picId) return { ok: false, message: "PIC wajib dipilih.", field: "pic" };
    if (!verifierId) return { ok: false, message: "Verifikator wajib dipilih.", field: "verifier" };

    const key = JSON.stringify(payload);

    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };

    const result = await createActionItemAction({
      requestId: request.current.id,
      title: payload.title,
      meetingId: payload.meetingId || null,
      decisionId: payload.decisionId || null,
      picId,
      supporterIds: payload.supporters.map((name) => idByLabel(people, name)).filter((id): id is string => !!id),
      deadline: payload.deadline,
      deadlineTime: payload.deadlineTime,
      priority: payload.priority,
      expectedResult: payload.expectedResult,
      verifierId,
    });

    return result.ok ? { ok: true, actionId: result.data } : { ok: false, message: result.error };
  }

  return <NewActionItemView meetings={source?.meetings ?? []} onSave={onSave} savedNote="Tersimpan; PIC dan pendukung menerima notifikasi, dan tugas terhubung ke rapat dan keputusan asal." />;
}
