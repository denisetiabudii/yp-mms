"use client";

import * as React from "react";
import Link from "@/components/plain-link";

import { DemoAdminOnly } from "@/components/demo/admin-guard";
import { useConfirmDialog } from "@/components/feedback/confirm-dialog";
import { useDemoDb } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { addOrgNode, realignAccountRoles, removeNodeAdmin, setNodeAdmin, setUnitAdminDepth, removeNodePosition, renameOrgNode, saveMeetingType, saveNodePosition, saveTeam, setCompletionRule, setOrgNodeActive, setReviewSla, setTeamMembers } from "@/domain/commands/admin";
import { assignmentMismatches, nodePositionsOf } from "@/domain/node-positions";
import { NodePositionSettings } from "@/components/settings/node-position-settings";
import { ScopedAdminSettings } from "@/components/settings/scoped-admin-settings";
import { TeamSettings } from "@/components/settings/team-settings";
import { WorkflowSettings, type SettingsResult } from "@/components/settings/workflow-settings";
import { reviewSlaDays } from "@/lib/workflow-settings";
import type { CommandResult, DemoDb, OrgKind, OrgNode } from "@/domain/types";

type Run = (cmd: (d: DemoDb, a: { id: string; role: never }) => CommandResult<unknown>, success: string, key: string) => boolean;
type Ask = ReturnType<typeof useConfirmDialog>["ask"];

const CHILD_KIND: Record<OrgKind, OrgKind | null> = { grup: "unit", unit: "departemen", departemen: "divisi", divisi: "divisi" };
const KIND_LABEL: Record<OrgKind, string> = { grup: "Grup", unit: "Unit", departemen: "Departemen", divisi: "Divisi" };

const field = "h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs";
const btn = "inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50";

type Mode = { id: string; type: "edit" | "add" } | null;

function NodeRow({ db, node, depth, mode, setMode, run, ask }: { db: DemoDb; node: OrgNode; depth: number; mode: Mode; setMode: (m: Mode) => void; run: Run; ask: Ask }) {
  const [name, setName] = React.useState(node.name);
  const [code, setCode] = React.useState(node.code ?? "");
  const children = db.orgNodes.filter((n) => n.parentId === node.id).sort((a, b) => a.sortOrder - b.sortOrder);
  const members = db.assignments.filter((a) => a.orgNodeId === node.id).length;
  const childKind = CHILD_KIND[node.kind];
  const editing = mode?.id === node.id && mode.type === "edit";
  const adding = mode?.id === node.id && mode.type === "add";

  return (
    <li>
      <div data-org-level={node.kind} className="flex flex-wrap items-center gap-2 rounded-lg border border-l-4 border-card-edge border-l-(--identity) bg-card-body px-3 py-2" style={{ marginLeft: depth * 20 }}>
        <span className="rounded-md bg-(--identity-fill) px-2 py-0.5 text-[10px] font-semibold uppercase text-white">{KIND_LABEL[node.kind]}</span>
        <span className={`text-sm font-medium ${node.isActive ? "text-slate-800" : "text-slate-400 line-through"}`}>{node.name}</span>
        {node.code && <span className="font-mono text-xs text-slate-500">{node.code}</span>}
        <span className="text-xs text-slate-400">{members} penugasan</span>
        {!node.isActive && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-600">Nonaktif</span>}

        <span className="ml-auto flex gap-1.5">
          <button type="button" className={`${btn} btn-edit`} onClick={() => setMode(editing ? null : { id: node.id, type: "edit" })}>Ubah</button>
          {childKind && node.isActive && <button type="button" className={`${btn} btn-create`} onClick={() => setMode(adding ? null : { id: node.id, type: "add" })}>Tambah {KIND_LABEL[childKind]}</button>}
          {node.kind !== "grup" && <button type="button" className={`${btn} ${node.isActive ? "btn-danger" : "btn-success"}`} onClick={() =>
            node.isActive
              ? ask({
                  title: `Nonaktifkan ${KIND_LABEL[node.kind].toLowerCase()} ini?`,
                  itemLabel: node.name,
                  warning: "Seluruh node di bawahnya ikut dinonaktifkan dan tidak dapat dipilih pada rapat atau penugasan baru. Data lama tetap ada dan dapat diaktifkan kembali.",
                  confirmLabel: "Ya, nonaktifkan",
                  execute: () => run((d, a) => setOrgNodeActive(d, a, node.id, false), `${KIND_LABEL[node.kind]} "${node.name}" berhasil dinonaktifkan.`, `org-off:${node.id}`),
                })
              : run((d, a) => setOrgNodeActive(d, a, node.id, true), `${KIND_LABEL[node.kind]} "${node.name}" berhasil diaktifkan.`, `org-on:${node.id}`)
          }>{node.isActive ? "Nonaktifkan" : "Aktifkan"}</button>}
        </span>
      </div>

      {editing && (
        <div className="mt-1 flex flex-wrap gap-2 rounded-lg bg-slate-50 p-2" style={{ marginLeft: depth * 20 + 12 }}>
          <input aria-label="Nama" className={field} value={name} onChange={(e) => setName(e.target.value)} />
          <input aria-label="Kode" className={`${field} w-24`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Kode" />
          <button type="button" className={`${btn} btn-primary`} onClick={() => { if (run((d, a) => renameOrgNode(d, a, node.id, { name, code }), `${KIND_LABEL[node.kind]} "${name.trim() || node.name}" berhasil diperbarui.`, `org-rename:${node.id}`)) setMode(null); }}>Simpan</button>
        </div>
      )}

      {adding && childKind && <AddForm parent={node} kind={childKind} depth={depth} run={run} done={() => setMode(null)} />}

      {children.length > 0 && (
        <ul className="mt-1 space-y-1">
          {children.map((child) => <NodeRow key={child.id} db={db} node={child} depth={depth + 1} mode={mode} setMode={setMode} run={run} ask={ask} />)}
        </ul>
      )}
    </li>
  );
}

function AddForm({ parent, kind, depth, run, done }: { parent: OrgNode; kind: OrgKind; depth: number; run: Run; done: () => void }) {
  const [name, setName] = React.useState("");
  const [code, setCode] = React.useState("");

  return (
    <div className="mt-1 flex flex-wrap gap-2 rounded-lg bg-slate-50 p-2" style={{ marginLeft: depth * 20 + 12 }}>
      <input aria-label={`Nama ${KIND_LABEL[kind]} baru`} className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder={`Nama ${KIND_LABEL[kind]}`} />
      <input aria-label="Kode" className={`${field} w-24`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Kode" />
      <button type="button" className={`${btn} btn-create`} onClick={() => { if (run((d, a) => addOrgNode(d, a, { parentId: parent.id, kind, name, code }), `${KIND_LABEL[kind]} "${name.trim()}" berhasil ditambahkan.`, `org-add:${parent.id}:${name.trim().toLowerCase()}`)) done(); }}>Tambah</button>
    </div>
  );
}

export default function DemoOrganizationPage() {
  const db = useDemoDb();
  const act = useDemoAction();
  const confirm = useConfirmDialog();
  const [mode, setMode] = React.useState<Mode>(null);

  // Satu toast sesuai hasil sebenarnya; mengembalikan true bila perintah berhasil (formulir ditutup hanya bila berhasil).
  const run = React.useCallback<Run>(
    (cmd, success, key) => act((d, a) => cmd(d, a as never), { success, dedupeKey: key }).ok,
    [act],
  );

  if (!db) return null;

  const root = db.orgNodes.find((n) => n.parentId === null);
  const save = (command: (d: DemoDb, a: { id: string; role: never }) => CommandResult<unknown>): SettingsResult => {
    const result = act((d, a) => command(d, a as never), { success: "Pengaturan berhasil disimpan." });

    return result.ok ? { ok: true } : { ok: false, error: result.error.message };
  };

  return (
    <DemoAdminOnly>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Organisasi</h1>
          <p className="text-sm text-muted-foreground">Struktur grup, unit, departemen, dan divisi pada data demo. Perubahan langsung memengaruhi formulir rapat dan penugasan.</p>
        </div>

        <p className="text-right text-sm"><Link href="/demo/organization/access-tree" className="font-medium text-blue-700 hover:underline">Pohon Hak Akses</Link></p>

        <ul className="space-y-1">{root && <NodeRow db={db} node={root} depth={0} mode={mode} setMode={setMode} run={run} ask={confirm.ask} />}</ul>

        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-700">Jabatan</h2>
          <div className="flex flex-wrap gap-2">{db.positions.map((p) => <span key={p.id} className="rounded-full border border-card-edge bg-card-body px-3 py-1 text-xs text-slate-700">{p.name}</span>)}</div>
        </section>

        {/* Jabatan per node (Tahap A), sama dengan Produksi. */}
        <NodePositionSettings
          nodes={(() => {
            const out: { id: string; label: string; kind: string; isActive: boolean }[] = [];
            const walk = (parentId: string | null, depth: number) => db.orgNodes.filter((n) => n.parentId === parentId).sort((a, b) => a.sortOrder - b.sortOrder).forEach((n) => { out.push({ id: n.id, label: `${"— ".repeat(depth)}${n.name}`, kind: n.kind, isActive: n.isActive }); walk(n.id, depth + 1); });

            walk(null, 0);

            return out;
          })()}
          positions={db.positions.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name }))}
          rows={nodePositionsOf(db).map((r) => ({ nodeId: r.orgNodeId, positionId: r.positionId, role: r.role, held: db.assignments.filter((a) => a.orgNodeId === r.orgNodeId && a.positionId === r.positionId).length }))}
          mismatches={assignmentMismatches(db).map((m) => ({ userName: db.profiles.find((p) => p.id === m.userId)?.fullName ?? "?", accountRole: m.accountRole, nodeName: db.orgNodes.find((n) => n.id === m.orgNodeId)?.name ?? "?", positionName: db.positions.find((p) => p.id === m.positionId)?.name ?? "?", positionRole: m.positionRole }))}
          onSave={async (nodeId, positionId, role) => save((d, a) => saveNodePosition(d, a, nodeId, positionId, role))}
          onRemove={async (nodeId, positionId) => save((d, a) => removeNodePosition(d, a, nodeId, positionId))}
          onRealign={async () => save((d, a) => realignAccountRoles(d, a))}
        />

        {/* Super Admin bertingkat (Tahap C), sama dengan Produksi. */}
        <ScopedAdminSettings
          admins={(db.adminScopes ?? []).map((s) => ({ userId: s.userId, name: db.profiles.find((p) => p.id === s.userId)?.fullName ?? "Super Admin", nodeId: s.orgNodeId, nodeName: db.orgNodes.find((n) => n.id === s.orgNodeId)?.name ?? "—" }))}
          candidates={db.profiles.filter((p) => p.isActive && p.role !== "super_admin").map((p) => ({ id: p.id, name: p.fullName })).sort((a, b) => a.name.localeCompare(b.name, "id"))}
          nodes={db.orgNodes.filter((n) => n.isActive && n.kind === "unit").map((n) => ({ id: n.id, label: n.name }))}
          units={db.orgNodes.filter((n) => n.isActive && n.kind === "unit").map((n) => ({ id: n.id, name: n.name, depth: n.adminDepth ?? "unit" }))}
          approvalsHref="/demo/persetujuan-admin"
          onAppoint={async (userId, nodeId) => save((d, a) => setNodeAdmin(d, a, userId, nodeId))}
          onRemove={async (userId) => save((d, a) => removeNodeAdmin(d, a, userId))}
          onDepth={async (unitId, depth) => save((d, a) => setUnitAdminDepth(d, a, unitId, depth))}
        />

        <WorkflowSettings
          types={db.meetingTypes.map((t, index) => ({ id: t.id, code: t.id, name: t.name, isActive: t.isActive !== false, sortOrder: t.sortOrder ?? index + 1 }))}
          reviewSlaDays={reviewSlaDays(db.settings.reviewSlaDays)}
          units={db.orgNodes.filter((n) => n.kind === "unit" && n.isActive).map((n) => ({ id: n.id, name: n.name, rule: db.settings.completionRules?.[n.id] ?? "note_or_evidence" }))}
          onSaveType={(type) => save((d, a) => saveMeetingType(d, a, type))}
          onSaveSla={(days) => save((d, a) => setReviewSla(d, a, days))}
          onSaveRule={(unitId, rule) => save((d, a) => setCompletionRule(d, a, unitId, rule))}
        />

        {/* Tim dan komite (PRD §6), sama dengan Produksi. */}
        <TeamSettings
          teams={(db.teams ?? []).map((t) => ({ id: t.id, name: t.name, description: t.description ?? "", isActive: t.isActive, memberIds: t.memberIds }))}
          people={db.profiles.filter((p) => p.isActive && p.role !== "super_admin").map((p) => ({ id: p.id, name: p.fullName })).sort((a, b) => a.name.localeCompare(b.name, "id"))}
          onSaveTeam={async (team) => save((d, a) => saveTeam(d, a, team))}
          onSetMembers={async (teamId, userIds) => save((d, a) => setTeamMembers(d, a, teamId, userIds))}
        />
      </div>
      {confirm.dialog}
    </DemoAdminOnly>
  );
}
