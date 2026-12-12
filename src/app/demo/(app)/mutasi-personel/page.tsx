"use client";

import { DemoAdminOnly } from "@/components/demo/admin-guard";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { TransferBoard, type Candidate, type OpenableUnit, type TransferView } from "@/components/settings/transfer-board";
import type { SettingsResult } from "@/components/settings/workflow-settings";
import { cancelTransfer, canActForNode, decideTransferSource, executeTransfer, nominateTransfer, openTransfer, visibleTransfers } from "@/domain/commands/transfers";
import { nodePositionsOf } from "@/domain/node-positions";
import { descendantsOf, getProfile, isGroupAdmin } from "@/domain/policy";

export default function DemoTransferPage() {
  const db = useDemoDb();
  const session = useDemoSession();
  const act = useDemoAction();

  if (!db || !session) return null;

  const me = session.actor;
  const group = isGroupAdmin(db, me);
  const name = (id: string | null | undefined) => (id ? getProfile(db, id)?.fullName ?? "—" : "—");
  const node = (id: string | null | undefined) => db.orgNodes.find((n) => n.id === id)?.name ?? "—";
  const position = (id: string) => db.positions.find((p) => p.id === id)?.name ?? "—";
  const run = (command: Parameters<typeof act>[0], success: string): SettingsResult => {
    const result = act(command, { success });

    return result.ok ? { ok: true } : { ok: false, error: result.error.message };
  };

  const units = db.orgNodes.filter((n) => n.kind === "unit" && n.isActive);
  const openable: OpenableUnit[] = units
    .filter((u) => canActForNode(db, me, u.id))
    .map((u) => ({ id: u.id, name: u.name, positions: nodePositionsOf(db).filter((r) => r.orgNodeId === u.id).map((r) => ({ id: r.positionId, name: position(r.positionId) })) }));

  const transfers: TransferView[] = visibleTransfers(db, me).map((t) => ({
    id: t.id, status: t.status, destName: node(t.destNodeId), positionName: position(t.positionId), needNote: t.needNote, requesterName: name(t.requestedBy), userName: t.userId ? name(t.userId) : null,
    sourceId: t.sourceNodeId, sourceName: t.sourceNodeId ? node(t.sourceNodeId) : null, nominateNote: t.nominateNote, sourceNote: t.sourceNote, sourceDeciderName: t.sourceDecidedBy ? name(t.sourceDecidedBy) : null, createdAt: t.createdAt,
    canNominate: group && t.status === "dicari",
    canDecideSource: t.status === "menunggu_sumber" && !!t.sourceNodeId && canActForNode(db, me, t.sourceNodeId),
    canExecute: group && t.status === "disetujui_sumber",
    canCancel: ["dicari", "menunggu_sumber", "disetujui_sumber"].includes(t.status) && (group || t.requestedBy === me.id),
  }));

  const loadCandidates = async (sourceId: string): Promise<Candidate[]> => {
    const below = descendantsOf(db, [sourceId]);
    const ids = new Set(db.assignments.filter((a) => below.has(a.orgNodeId)).map((a) => a.userId));

    return db.profiles
      .filter((p) => p.isActive && p.role !== "super_admin" && ids.has(p.id))
      .map((p) => ({ id: p.id, name: p.fullName, label: db.assignments.filter((a) => a.userId === p.id).map((a) => `${position(a.positionId)} · ${node(a.orgNodeId)}`).join("; ") || "—" }))
      .sort((a, b) => a.name.localeCompare(b.name, "id"));
  };


  return (
    <DemoAdminOnly>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mutasi Personel</h1>
          <p className="text-sm text-muted-foreground">Memindahkan personel antar unit lewat permintaan berjenjang: kebutuhan, calon, keputusan unit sumber, lalu pelaksanaan, semuanya atas persetujuan pihak berwenang.</p>
        </div>
        <TransferBoard
          transfers={transfers}
          openableUnits={openable}
          sourceUnits={group ? units.map((u) => ({ id: u.id, name: u.name })) : []}
          approvalsHref="/demo/persetujuan-admin"
          loadCandidates={loadCandidates}
          onOpen={async (d, p, n) => run((x, a) => openTransfer(x, a, d, p, n), "Kebutuhan dicatat.")}
          onNominate={async (id, u, s, n) => run((x, a) => nominateTransfer(x, a, id, u, s, n), "Calon diajukan ke unit sumber.")}
          onDecide={async (id, accept, n) => run((x, a) => decideTransferSource(x, a, id, accept, n), accept ? "Pelepasan disetujui." : "Pelepasan ditolak.")}
          onExecute={async (id) => run((x, a) => executeTransfer(x, a, id), "Perpindahan dilaksanakan.")}
          onCancel={async (id) => run((x, a) => cancelTransfer(x, a, id), "Permintaan dibatalkan.")}
        />
      </div>
    </DemoAdminOnly>
  );
}
