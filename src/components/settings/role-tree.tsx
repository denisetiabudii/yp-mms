"use client";

import "@xyflow/react/dist/style.css";

import * as React from "react";
import dagre from "@dagrejs/dagre";
import { Background, Controls, Handle, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";

import { buildAccessTree, defaultCollapsed, KIND_LABEL, type TreeNode } from "@/lib/access-tree";
import { ROLE_LABELS, type AppRole } from "@/lib/auth/roles";
import { ROLE_DISPLAY_ORDER } from "@/lib/role-identity";

type Model = ReturnType<typeof buildAccessTree>;
type Person = { role: AppRole; name: string; position: string; active: boolean };
type UnitData = {
  node: TreeNode;
  people: Person[];
  total: number;
  hasChildren: boolean;
  expanded: boolean;
  selected: boolean;
  mine: boolean;
  dimmed: boolean;
  highlight: AppRole | null;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
};
type UnitNode = Node<UnitData, "unit">;

const WIDTH = 264;
const SHOWN = 4;

/** Orang pada sebuah node beserta perannya di situ; Super Admin Unit milik node itu ikut sebagai baris pertama. */
function peopleOf(model: Model, node: TreeNode): Person[] {
  const detail = model.detail(node.id);

  if (!detail) return [];

  const admin: Person[] = detail.admin.kind === "unit" && detail.admin.node === node.name ? [{ role: "super_admin", name: detail.admin.name, position: "Super Admin Unit", active: true }] : [];
  const holders = detail.direct.map((h) => ({ role: h.role, name: h.person.name, position: h.positionName, active: h.person.isActive }));

  return [...admin, ...holders.sort((a, b) => ROLE_DISPLAY_ORDER.indexOf(a.role) - ROLE_DISPLAY_ORDER.indexOf(b.role) || a.name.localeCompare(b.name, "id"))];
}

/** Baris yang ditampilkan: peran yang disorot didahulukan supaya tidak tersembunyi di balik "lainnya". */
const visiblePeople = (people: Person[], highlight: AppRole | null) =>
  (highlight ? [...people].sort((a, b) => Number(b.role === highlight) - Number(a.role === highlight)) : people).slice(0, SHOWN);

const heightOf = (people: Person[]) => 76 + Math.max(1, Math.min(people.length, SHOWN)) * 36 + (people.length > SHOWN ? 20 : 0);

function UnitCard({ id, data }: NodeProps<UnitNode>) {
  const { node, people, highlight } = data;

  return (
    <div
      style={{ width: WIDTH }}
      className={`rounded-xl border bg-white text-left shadow-sm transition ${data.selected ? "border-blue-600 ring-2 ring-blue-500/40" : data.mine ? "border-violet-500 ring-2 ring-violet-400/50" : "border-slate-300"} ${node.isActive ? "" : "border-dashed"} ${data.dimmed ? "opacity-35" : ""}`}
    >
      <Handle type="target" position={Position.Top} className="!border-0 !bg-slate-400" />
      <button type="button" onClick={() => data.onSelect(id)} className="nodrag block w-full rounded-t-xl border-b border-slate-200 bg-slate-100 px-3 py-2 text-left hover:brightness-95 focus-visible:outline-2 focus-visible:outline-blue-600">
        <span className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wide text-slate-600">
          <span>{KIND_LABEL[node.kind]}{node.isActive ? "" : " · nonaktif"}</span>
          {data.mine && <span className="text-violet-700">● Posisi Anda</span>}
        </span>
        <span className="block truncate text-sm font-bold text-slate-900" title={node.name}>{node.name}</span>
        <span className="block text-[11px] text-slate-500">{data.total} akun bertugas, di luar Super Admin</span>
      </button>
      <ul className="space-y-1 px-2 py-2">
        {people.length === 0 && <li className="px-1 py-2 text-xs text-slate-500">Belum ada penugasan</li>}
        {visiblePeople(people, highlight).map((person, i) => (
          <li key={`${person.name}-${i}`} data-role={person.role} className={`flex h-8 items-center gap-2 rounded-lg border border-(--role-edge) bg-(--role-soft) px-2 text-(--role-text) ${highlight && person.role !== highlight ? "opacity-40" : ""}`}>
            <span className={`min-w-0 flex-1 truncate text-xs font-semibold ${person.active ? "" : "line-through"}`} title={`${person.name} — ${person.position}`}>{person.name}</span>
            <span className="shrink-0 text-[10px] font-medium">{ROLE_LABELS[person.role]}</span>
          </li>
        ))}
        {people.length > SHOWN && <li className="px-1 text-[11px] text-slate-500">+{people.length - SHOWN} lainnya (klik judul untuk semua)</li>}
      </ul>
      {data.hasChildren && (
        <button type="button" aria-expanded={data.expanded} aria-label={`${data.expanded ? "Ringkas" : "Luaskan"} ${node.name}`} onClick={() => data.onToggle(id)} className="nodrag absolute -bottom-3 left-1/2 flex size-6 -translate-x-1/2 items-center justify-center rounded-full border border-slate-400 bg-white text-sm font-bold text-slate-700">
          {data.expanded ? "−" : "+"}
        </button>
      )}
      <Handle type="source" position={Position.Bottom} className="!border-0 !bg-slate-400" />
    </div>
  );
}

const nodeTypes = { unit: UnitCard };

/** Saudara berakun terbanyak diletakkan di tengah, supaya tampil pertama ketika barisnya lebih lebar dari layar. */
function centerOut(model: Model, nodes: TreeNode[]) {
  const out: TreeNode[] = [];

  [...nodes].sort((a, b) => model.counts(b.id).total - model.counts(a.id).total).forEach((node, i) => (i % 2 ? out.unshift(node) : out.push(node)));

  return out;
}

/** Tema aplikasi (kelas `dark` pada <html>), diikuti saat diganti. */
const useDark = () =>
  React.useSyncExternalStore(
    (notify) => {
      const observer = new MutationObserver(notify);

      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

      return () => observer.disconnect();
    },
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );

type Props = { model: Model; total: number; selected: string | null; onSelect: (id: string) => void; viewerScope?: string | null };

function Canvas({ model, total, selected, onSelect, viewerScope }: Props) {
  const flow = useReactFlow();
  const dark = useDark();
  const [collapsed, setCollapsed] = React.useState<Set<string>>(() => defaultCollapsed(model, total));
  const [highlight, setHighlight] = React.useState<AppRole | null>(null);
  const [query, setQuery] = React.useState("");

  const all = React.useMemo(() => {
    const list: { node: TreeNode; parent: string | null }[] = [];
    const walk = (node: TreeNode, parent: string | null) => {
      list.push({ node, parent });
      centerOut(model, model.children(node.id)).forEach((child) => walk(child, node.id));
    };

    model.roots.forEach((root) => walk(root, null));

    return list;
  }, [model]);
  const people = React.useMemo(() => new Map(all.map(({ node }) => [node.id, peopleOf(model, node)])), [all, model]);
  const roleCounts = React.useMemo(() => {
    const seen = new Map<AppRole, Set<string>>();

    for (const list of people.values()) for (const p of list) seen.set(p.role, (seen.get(p.role) ?? new Set()).add(p.name));

    return ROLE_DISPLAY_ORDER.filter((r) => seen.has(r)).map((role) => ({ role, count: seen.get(role)!.size }));
  }, [people]);

  const toggle = React.useCallback((id: string) => setCollapsed((cur) => {
    const next = new Set(cur);

    if (next.has(id)) next.delete(id);
    else next.add(id);

    return next;
  }), []);

  const { nodes, edges } = React.useMemo(() => {
    const hidden = new Set<string>();

    for (const { node, parent } of all) if (parent && (hidden.has(parent) || collapsed.has(parent))) hidden.add(node.id);

    const shown = all.filter(({ node }) => !hidden.has(node.id));
    const graph = new dagre.graphlib.Graph().setGraph({ rankdir: "TB", nodesep: 24, ranksep: 56 }).setDefaultEdgeLabel(() => ({}));

    for (const { node, parent } of shown) {
      graph.setNode(node.id, { width: WIDTH, height: heightOf(people.get(node.id)!) });
      if (parent) graph.setEdge(parent, node.id);
    }
    dagre.layout(graph);

    const nodes: UnitNode[] = shown.map(({ node }) => {
      const at = graph.node(node.id);
      const list = people.get(node.id)!;

      return {
        id: node.id,
        type: "unit",
        position: { x: at.x - WIDTH / 2, y: at.y - at.height / 2 },
        // Ukuran diketahui dari tata letak: peta mini dan "muat semua" tidak menunggu pengukuran.
        width: WIDTH,
        height: at.height,
        data: {
          node,
          people: list,
          total: model.counts(node.id).total,
          hasChildren: model.children(node.id).length > 0,
          expanded: !collapsed.has(node.id),
          selected: selected === node.id,
          mine: viewerScope !== undefined && (viewerScope ? node.id === viewerScope : node.kind === "grup"),
          dimmed: !!highlight && !list.some((p) => p.role === highlight),
          highlight,
          onSelect,
          onToggle: toggle,
        },
      };
    });
    const edges: Edge[] = shown.filter((s) => s.parent).map((s) => ({ id: `${s.parent}-${s.node.id}`, source: s.parent!, target: s.node.id, type: "smoothstep", focusable: false }));

    return { nodes, edges };
  }, [all, collapsed, highlight, model, onSelect, people, selected, toggle, viewerScope]);

  /** Cari unit: buka semua induknya, lalu geser ke sana. */
  const find = (event: React.FormEvent) => {
    event.preventDefault();

    const found = all.find(({ node }) => node.name.toLowerCase() === query.trim().toLowerCase()) ?? all.find(({ node }) => query.trim() && node.name.toLowerCase().includes(query.trim().toLowerCase()));

    if (!found) return;

    setCollapsed((cur) => {
      const next = new Set(cur);

      for (let parent = found.parent; parent; parent = all.find((a) => a.node.id === parent)?.parent ?? null) next.delete(parent);

      return next;
    });
    onSelect(found.node.id);
    window.setTimeout(() => flow.fitView({ nodes: [{ id: found.node.id }], maxZoom: 1, duration: 300 }), 50);
  };

  return (
    <section aria-label="Peta peran" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <form onSubmit={find} role="search" className="flex gap-2">
          <input list="role-tree-units" aria-label="Cari unit atau departemen" placeholder="Cari unit atau departemen…" value={query} onChange={(e) => setQuery(e.target.value)} className="h-9 w-64 rounded-lg border border-slate-200 bg-white px-3 text-sm" />
          <datalist id="role-tree-units">{all.map(({ node }) => <option key={node.id} value={node.name} />)}</datalist>
          <button type="submit" className="h-9 rounded-lg px-3 text-sm font-medium btn-primary">Cari</button>
        </form>
        <button type="button" onClick={() => setCollapsed(new Set())} className="h-9 rounded-lg px-3 text-sm font-medium btn-neutral">Buka semua</button>
        <button type="button" onClick={() => setCollapsed(defaultCollapsed(model, total, 1))} className="h-9 rounded-lg px-3 text-sm font-medium btn-neutral">Ringkas</button>
      </div>

      <div role="group" aria-label="Sorot peran" className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-slate-600">Sorot peran:</span>
        {roleCounts.map(({ role, count }) => (
          <button key={role} type="button" data-role={role} aria-pressed={highlight === role} onClick={() => setHighlight(highlight === role ? null : role)} className={`rounded-full border px-3 py-1 text-xs font-semibold ${highlight === role ? "border-(--role-text) bg-(--role) text-white" : "border-(--role-edge) bg-(--role-soft) text-(--role-text)"}`}>
            {ROLE_LABELS[role]} · {count}
          </button>
        ))}
        {highlight && <button type="button" onClick={() => setHighlight(null)} className="rounded-full px-3 py-1 text-xs font-medium btn-neutral">Hapus sorotan</button>}
      </div>

      <div className="h-[70vh] min-h-96 overflow-hidden rounded-lg border border-slate-200">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          colorMode={dark ? "dark" : "light"}
          fitView
          // Tampilan awal tetap terbaca walau barisnya lebar; tombol "muat semua" di kiri bawah menampilkan seluruhnya.
          fitViewOptions={{ padding: 0.1, minZoom: 0.75, maxZoom: 1 }}
          minZoom={0.15}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          aria-label="Peta struktur organisasi dan peran"
        >
          <Background gap={20} />
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable ariaLabel="Peta mini" nodeColor="#94a3b8" nodeStrokeWidth={6} className="!hidden sm:!block" />
        </ReactFlow>
      </div>
      <p className="text-xs text-slate-500">Geser untuk berpindah, gulir atau cubit untuk memperbesar, klik judul kotak untuk rincian di bawah, tanda +/− untuk membuka cabang.</p>
    </section>
  );
}

/** Peta struktur yang bisa digeser dan diperbesar; tiap kotak memuat orang dan perannya. Hanya penjelasan (baca saja). */
export function RoleTree(props: Props) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}
