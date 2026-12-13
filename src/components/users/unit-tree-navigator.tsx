"use client";

import * as React from "react";
import { Minus, Plus } from "lucide-react";

import { defaultCollapsed, DIAGRAM_BOX, KIND_LABEL, layoutDiagram } from "@/lib/access-tree";
import { usersInScope, type OverviewInput, type OverviewNode } from "@/lib/users-overview";

const FILL: Record<OverviewNode["kind"], { fill: string; stroke: string; tag: string }> = {
  grup: { fill: "#f5f3ff", stroke: "#7c3aed", tag: "#6d28d9" },
  unit: { fill: "#eff6ff", stroke: "#2563eb", tag: "#1d4ed8" },
  departemen: { fill: "#f0fdf4", stroke: "#16a34a", tag: "#15803d" },
  divisi: { fill: "#fffbeb", stroke: "#d97706", tag: "#b45309" },
};

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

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

    const sorted = (list: OverviewNode[] | undefined) => (list ?? []).slice().sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name, "id"));

    return { roots: sorted(kids.get(null)), children: (id: string) => sorted(kids.get(id)) };
  }, [input.nodes]);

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

  const box = React.useRef<HTMLDivElement>(null);
  const [scale, setScale] = React.useState(1);
  const pad = 16;
  const fit = React.useCallback(() => {
    const available = box.current?.clientWidth ?? 0;

    if (available > 0) setScale(Math.max(0.5, Math.min(1, available / (layout.width + pad * 2))));
  }, [layout.width]);

  React.useEffect(() => { fit(); }, [fit]);

  const toggle = (id: string) => setCollapsed((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const { w, h } = DIAGRAM_BOX;

  return (
    <section aria-labelledby="unit-tree-title" className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 id="unit-tree-title" className="text-base font-semibold text-slate-800">Pohon struktur</h2>
        <span className="text-xs text-slate-500">klik sebuah unit, departemen, atau divisi untuk melihat nama dan jabatannya · otomatis bertambah bila ada unit baru</span>
        <span className="ml-auto flex items-center gap-1">
          <button type="button" aria-label="Perkecil" onClick={() => setScale((v) => Math.max(0.35, +(v - 0.15).toFixed(2)))} className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-50"><Minus className="size-4" /></button>
          <button type="button" aria-label="Perbesar" onClick={() => setScale((v) => Math.min(1.6, +(v + 0.15).toFixed(2)))} className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-50"><Plus className="size-4" /></button>
          <button type="button" onClick={fit} className="rounded-lg border border-slate-200 px-2 py-1 text-xs hover:bg-slate-50">Muat</button>
        </span>
      </div>

      <div ref={box} className="overflow-auto rounded-lg border border-slate-100 bg-slate-50/50" style={{ maxHeight: "70vh" }}>
        <svg role="group" aria-label="Pohon struktur organisasi" width={(layout.width + pad * 2) * scale} height={(layout.height + pad * 2) * scale} viewBox={`${-pad} ${-pad} ${layout.width + pad * 2} ${layout.height + pad * 2}`} className="block">
          <defs>
            <marker id="unit-tree-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#2563eb" /></marker>
          </defs>

          {layout.edges.map((e) => {
            const mid = (e.y1 + e.y2) / 2;

            return <path key={`${e.from}-${e.to}`} d={`M${e.x1},${e.y1 + 10} V${mid} H${e.x2} V${e.y2 - 2}`} fill="none" stroke="#2563eb" strokeWidth={1.8} strokeLinejoin="round" markerEnd="url(#unit-tree-arrow)" />;
          })}

          {layout.nodes.map((n) => {
            const tone = FILL[n.node.kind];
            const s = stats.get(n.node.id) ?? { total: 0, active: 0 };
            const admin = unitAdmin.get(n.node.id);

            return (
              <g key={n.node.id} transform={`translate(${n.x},${n.y})`} opacity={n.node.isActive ? 1 : 0.55}>
                <g
                  role="link"
                  tabIndex={0}
                  aria-label={`${KIND_LABEL[n.node.kind]} ${n.node.name}${n.node.isActive ? "" : " (nonaktif)"}: ${s.total} akun. Buka daftar pengguna`}
                  onClick={() => onSelect(n.node.id)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(n.node.id); } }}
                  className="cursor-pointer outline-none"
                >
                  <rect width={w} height={h} rx={10} fill={tone.fill} stroke={tone.stroke} strokeWidth={1.8} strokeDasharray={n.node.isActive ? undefined : "6 4"} />
                  <text x={12} y={20} fontSize={10} fontWeight={700} fill={tone.tag}>{KIND_LABEL[n.node.kind].toUpperCase()}{n.node.code ? ` · ${n.node.code}` : ""}</text>
                  <text x={12} y={42} fontSize={14} fontWeight={700} fill="#0f172a">{clip(n.node.name, 24)}<title>{n.node.name}</title></text>
                  <text x={12} y={62} fontSize={11} fill="#475569">{n.node.kind === "grup" ? `${s.total} akun di tingkat grup` : `${s.total} akun · ${s.active} aktif`}</text>
                  <text x={12} y={78} fontSize={10.5} fill={admin ? "#047857" : "#64748b"}>{admin ? `✓ Super Admin: ${clip(admin, 18)}` : n.node.kind === "grup" ? "Super Admin Grup" : "klik untuk membuka"}</text>
                  {viewerScope !== undefined && (viewerScope ? n.node.id === viewerScope : n.node.kind === "grup") && (
                    <>
                      <rect x={-5} y={-5} width={w + 10} height={h + 10} rx={13} fill="none" stroke="#7c3aed" strokeWidth={3} />
                      <text x={w - 26} y={20} textAnchor="end" fontSize={10} fontWeight={700} fill="#6d28d9">● POSISI ANDA</text>
                    </>
                  )}
                </g>
                {n.hasChildren && (
                  <g role="button" tabIndex={0} aria-label={`${n.expanded ? "Ringkas" : "Luaskan"} ${n.node.name}`} aria-expanded={n.expanded} onClick={() => toggle(n.node.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(n.node.id); } }} className="cursor-pointer outline-none">
                    <circle cx={w / 2} cy={h} r={9} fill="#fff" stroke={tone.stroke} strokeWidth={1.6} />
                    <text x={w / 2} y={h + 4.5} textAnchor="middle" fontSize={14} fontWeight={700} fill={tone.stroke}>{n.expanded ? "−" : "+"}</text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600" aria-label="Keterangan warna">
        {(Object.keys(FILL) as OverviewNode["kind"][]).map((k) => (
          <li key={k} className="flex items-center gap-1.5"><span className="inline-block size-3 rounded border-2" style={{ background: FILL[k].fill, borderColor: FILL[k].stroke }} />{KIND_LABEL[k]}</li>
        ))}
        <li>✓ punya Super Admin Unit sendiri · garis putus-putus = nonaktif</li>
      </ul>
    </section>
  );
}
