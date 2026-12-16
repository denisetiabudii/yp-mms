"use client";

import * as React from "react";
import Link from "@/components/plain-link";

import { useDataSource } from "@/components/auth/data-source";
import { ActionDetail, type ActionDemoBinding } from "@/components/actions/action-detail";
import { idByName } from "@/components/demo/demo-bridge";
import { useDemoDb, useDemoRun, useDemoSession } from "@/components/demo/use-demo";
import { cancelAction, reassignAction, updateActionProgress, verifyAction } from "@/domain/commands/actions";
import { canManageAction, canUpdateActionProgress, canVerifyAction } from "@/domain/policy";
import { selectActionDetail } from "@/domain/selectors";

export default function DemoActionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const db = useDemoDb();
  const session = useDemoSession();
  const source = useDataSource();
  const run = useDemoRun();

  const item = db && session ? selectActionDetail(db, session.actor, id) : null;
  const rec = db?.actions.find((a) => a.id === id);

  // Netral: tidak ada dan tidak boleh dilihat tampil sama (cegah penebakan ID).
  if (!db || !session || !item || !rec) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="text-xl font-bold text-slate-800">Tindak lanjut tidak ditemukan</h1>
        <p className="mt-2 text-sm text-slate-500">Tugas ini tidak ada atau tidak dapat Anda lihat.</p>
        <Link href="/demo/action-items" className="mt-6 inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium btn-neutral">
          Kembali ke tindak lanjut
        </Link>
      </div>
    );
  }

  const actor = session.actor;
  const people = source?.people ?? [];
  const toOutcome = (r: { ok: boolean; error?: { message: string } }) => (r.ok ? ({ ok: true } as const) : ({ ok: false, message: r.error?.message ?? "Gagal." } as const));

  const binding: ActionDemoBinding = {
    isPic: rec.picId === actor.id,
    canUpdate: canUpdateActionProgress(db, actor, rec),
    canVerify: canVerifyAction(db, actor, rec) || (rec.verifierId === actor.id && rec.picId !== actor.id),
    canManage: canManageAction(db, actor, rec),
    onUpdate: (input) => {
      if (input.status !== "Berjalan" && input.status !== "Menunggu verifikasi") return { ok: false, message: "Status tidak dikenal." };

      return toOutcome(
        run((d, a) =>
          updateActionProgress(d, a, id, {
            status: input.status === "Berjalan" ? "berjalan" : "menunggu_verifikasi",
            progress: input.progress,
            note: input.note,
            obstacle: input.obstacle,
            evidence: input.evidence,
          }),
        ),
      );
    },
    onVerify: (decision, note) => toOutcome(run((d, a) => verifyAction(d, a, id, decision, note))),
    onReassign: (change, reason) =>
      toOutcome(run((d, a) => reassignAction(d, a, id, { deadline: change.deadline, deadlineTime: change.deadlineTime, picId: change.picName ? (idByName(people, change.picName) ?? "") : undefined }, reason))),
    onCancel: (reason) => toOutcome(run((d, a) => cancelAction(d, a, id, reason))),
  };

  // key: tampilan dibuat ulang dari data tersimpan setiap kali tugas berubah atau pengguna berganti.
  const key = [id, actor.id, rec.status, rec.updatedAt, rec.deadline, rec.deadlineTime ?? "", rec.picId].join("|");

  return <ActionDetail key={key} initialItem={item} demo={binding} />;
}
