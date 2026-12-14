"use client";

import "@xyflow/react/dist/style.css";

import * as React from "react";
import { Background, Controls, Handle, MiniMap, Position, ReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";

import { useDark } from "@/components/theme/use-dark";
import { defaultCollapsed, DIAGRAM_BOX, KIND_LABEL, layoutDiagram } from "@/lib/access-tree";
import { usersInScope, type OverviewInput, type OverviewNode } from "@/lib/users-overview";

type UnitData = {
  node: OverviewNode;
  total: number;
  active: number;
  admin: string | undefined;
  mine: boolean;
  hasChildren: boolean;
  expanded: boolean;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
};
type UnitNode = Node<UnitData, "unit">;

const KINDS: OverviewNode["kind"][] = ["grup", "unit", "departemen", "divisi"];
const { w: WIDTH, h: HEIGHT } = DIAGRAM_BOX;

function UnitCard({ id, data }: NodeProps<UnitNode>) {
  const { node, total, active, admin } = data;
  const open = () => data.onSelect(id);

  return (
    <div style={{ width: WIDTH, height: HEIGHT }} data-org-level={node.kind} className="relative">
      <Handle type="target" position={Position.Top} isConnectable={false} className="!border-0 !bg-slate-400" />
      <div
        role="link"
        tabIndex={0}
        aria-label={`${KIND_LABEL[node.kind]} ${node.name}${node.isActive ? "" : " (nonaktif)"}: ${total} akun. Buka daftar pengguna`}
        onClick={open}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } }}
        className={`nodrag flex h-full cursor-pointer flex-col justify-center rounded-xl border-2 border-(--identity) bg-(--identity-soft) px-3 text-left shadow-sm hover:shadow-md focus-visible:outline-2 focus-visible:outline-blue-600 ${node.isActive ? "" : "border-dashed opacity-85"} ${data.mine ? "ring-4 ring-violet-500/60" : ""}`}
      >
        <span className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wide text-(--identity-strong)">
          <span>{KIND_LABEL[node.kind]}{node.code ? ` · ${node.code}` : ""}</span>
          {data.mine && <span>● Posisi Anda</span>}
        </span>
        <span className="truncate text-sm font-bold text-slate-900" title={node.name}>{node.name}</span>
        <span className="text-[11px] text-slate-600">{node.kind === "grup" ? `${total} akun di tingkat grup` : `${total} akun · ${active} aktif`}</span>
        <span className="truncate text-[11px] text-slate-600">{admin ? `✓ Super Admin: ${admin}` : node.kind === "grup" ? "Super Admin Grup" : "klik untuk membuka"}</span>
      </div>
      {data.hasChildren && (
        <button type="button" aria-expanded={data.expanded} aria-label={`${data.expanded ? "Ringkas" : "Luaskan"} ${node.name}`} onClick={() => data.onToggle(id)} className="nodrag absolute -bottom-3 left-1/2 flex size-6 -translate-x-1/2 items-center justify-center rounded-full border border-(--identity) bg-white text-sm font-bold text-(--identity-strong)">
          {data.expanded ? "−" : "+"}
        </button>
      )}
      <Handle type="source" position={Position.Bottom} isConnectable={false} className="!border-0 !bg-slate-400" />
    </div>
  );
}

const nodeTypes = { unit: UnitCard };

/**
 * Tampilan awal Pengguna dan Hak Akses: pohon struktur (grup, unit, departemen, divisi) yang HIDUP. Dibangun dari data organisasi saat halaman dibuka, jadi unit atau
 * departemen baru otomatis menambah pohon. Admin mengklik sebuah node; daftar pengguna lalu hanya memuat node itu (dan turunannya), tidak tercampur. Dipakai Produksi dan Demo.
 */
export function UnitTreeNavigator({ input, onSelect, viewerScope }: { input: OverviewInput; onSelect: (nodeId: string) => void; viewerScope?: string | null }) {
  const model = React.useMemo(() => {
    const kids = new Map<string | null, OverviewNode[]>();
    const known = new Set(input.nodes.map((n) => n.id));

    for (const n of input.nodes) {
      const parent = n.parentId && known.has(n.parentId) ? n.parentId : null;

      kids.set(parent, [...(kids.get(parent) ?? []), n]);
    }

    // Saudara berakun terbanyak diletakkan di tengah, supaya tampil pertama ketika barisnya lebih lebar dari layar.
    const sorted = (list: OverviewNode[] | undefined) => {
      const bySize = (list ?? []).slice().sort((a, b) => usersInScope(input, b.id).length - usersInScope(input, a.id).length || a.name.localeCompare(b.name, "id"));
      const out: OverviewNode[] = [];

      bySize.forEach((n, i) => (i % 2 ? out.unshift(n) : out.push(n)));

      return out;
    };

    return { roots: sorted(kids.get(null)), children: (id: string) => sorted(kids.get(id)) };
  }, [input]);

  // Pohon kecil terbuka seluruhnya; pohon besar hanya sampai unit (departemen dan divisi dibuka dengan +) supaya muat dan terbaca. Yang diciutkan pengguna diingat, node baru ikut terbuka.
  const [collapsed, setCollapsed] = React.useState<Set<string>>(() => defaultCollapsed(model, input.nodes.length));
  const expanded = React.useMemo(() => new Set(input.nodes.filter((n) => !collapsed.has(n.id)).map((n) => n.id)), [input.nodes, collapsed]);
  const layout = React.useMemo(() => layoutDiagram(model, expanded), [model, expanded]);
  const stats = React.useMemo(
    () => new Map(layout.nodes.map((l) => { const members = usersInScope(input, l.node.id); return [l.node.id, { total: members.length, active: members.filter((u) => u.status === "Aktif").length }] as const; })),
    [layout, input],
  );
  const unitAdmin = React.useMemo(() => {
    const byNode = new Map<string, string>();

    for (const s of input.scopes) {
      const u = input.users.find((x) => x.id === s.userId);

      if (u && u.status === "Aktif") byNode.set(s.nodeId, u.name);
    }

    return byNode;
  }, [input.scopes, input.users]);

  const dark = useDark();
  const toggle = React.useCallback((id: string) => setCollapsed((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; }), []);

  const nodes: UnitNode[] = layout.nodes.map((n) => {
    const s = stats.get(n.node.id) ?? { total: 0, active: 0 };

    return {
      id: n.node.id,
      type: "unit",
      position: { x: n.x, y: n.y },
      width: WIDTH,
      height: HEIGHT,
      data: {
        node: n.node as OverviewNode,
        total: s.total,
        active: s.active,
        admin: unitAdmin.get(n.node.id),
        mine: viewerScope !== undefined && (viewerScope ? n.node.id === viewerScope : n.node.kind === "grup"),
        hasChildren: n.hasChildren,
        expanded: n.expanded,
        onSelect,
        onToggle: toggle,
      },
    };
  });
  const edges: Edge[] = layout.edges.map((e) => ({ id: `${e.from}-${e.to}`, source: e.from, target: e.to, type: "smoothstep", focusable: false }));

  return (
    <section aria-labelledby="unit-tree-title" className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 id="unit-tree-title" className="text-base font-semibold text-slate-800">Pohon struktur</h2>
        <span className="text-xs text-slate-500">klik sebuah unit, departemen, atau divisi untuk melihat nama dan jabatannya · geser dan perbesar sesuka Anda</span>
      </div>

      <div className="h-[60vh] min-h-80 overflow-hidden rounded-lg border border-slate-200">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          colorMode={dark ? "dark" : "light"}
          fitView
          fitViewOptions={{ padding: 0.1, minZoom: 0.75, maxZoom: 1 }}
          minZoom={0.15}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          aria-label="Pohon struktur organisasi"
        >
          <Background gap={20} />
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable ariaLabel="Peta mini" nodeColor="#94a3b8" nodeStrokeWidth={6} className="!hidden sm:!block" />
        </ReactFlow>
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600" aria-label="Keterangan warna">
        {KINDS.map((k) => (
          <li key={k} data-org-level={k} className="flex items-center gap-1.5"><span className="inline-block size-3 rounded border-2 border-(--identity) bg-(--identity-soft)" />{KIND_LABEL[k]}</li>
        ))}
        <li>✓ punya Super Admin Unit sendiri · garis putus-putus = nonaktif</li>
      </ul>
    </section>
  );
}
