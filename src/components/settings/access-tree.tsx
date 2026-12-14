"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { ChevronDown, ChevronRight, Minus, Plus, ShieldCheck } from "lucide-react";

import { ROLE_LABELS } from "@/lib/auth/roles";
import { buildAccessTree, defaultCollapsed, DIAGRAM_BOX, KIND_LABEL, layoutDiagram, type Holder, type TreeInput, type TreeNode } from "@/lib/access-tree";

// Pustaka peta cukup besar: dimuat hanya saat halaman ini memerlukannya.
const RoleTree = dynamic(() => import("@/components/settings/role-tree").then((m) => m.RoleTree), { ssr: false, loading: () => <p role="status" className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Memuat peta peran…</p> });

const KIND_TONE: Record<TreeNode["kind"], string> = {
  grup: "bg-violet-100 text-violet-800",
  unit: "bg-blue-100 text-blue-800",
  departemen: "bg-emerald-100 text-emerald-800",
  divisi: "bg-amber-100 text-amber-800",
};

function PersonList({ holders, empty }: { holders: Holder[]; empty: string }) {
  if (holders.length === 0) return <p className="text-xs text-slate-500">{empty}</p>;

  return (
    <ul className="space-y-1">
      {holders.map((h, i) => (
        <li key={`${h.person.id}-${i}`} className="flex flex-wrap items-center gap-x-2 text-sm">
          <span className={`font-medium ${h.person.isActive ? "text-slate-800" : "text-slate-400 line-through"}`}>{h.person.name}</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{h.positionName}</span>
          <span className="text-xs text-slate-500">hak akses: {ROLE_LABELS[h.role]}</span>
          {h.fromNode && <span className="text-xs text-slate-400">dari {h.fromNode}</span>}
        </li>
      ))}
    </ul>
  );
}

const KIND_FILL: Record<TreeNode["kind"], { fill: string; stroke: string; tag: string }> = {
  grup: { fill: "#f5f3ff", stroke: "#7c3aed", tag: "#6d28d9" },
  unit: { fill: "#eff6ff", stroke: "#2563eb", tag: "#1d4ed8" },
  departemen: { fill: "#f0fdf4", stroke: "#16a34a", tag: "#15803d" },
  divisi: { fill: "#fffbeb", stroke: "#d97706", tag: "#b45309" },
};

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * Diagram pohon struktur yang HIDUP: dibangun dari data organisasi saat halaman dibuka, jadi unit, departemen, atau divisi baru otomatis muncul (induk di tengah
 * anak-anaknya; lebar mengikuti jumlah node). Klik node untuk memilihnya (rincian di bawah); tombol +/- pada node meluas atau meringkas turunannya.
 */
function StructureDiagram({ model, expanded, selected, onSelect, onToggle, viewerScope, ceoDecides }: {
  ceoDecides?: boolean;
  viewerScope?: string | null;
  model: ReturnType<typeof buildAccessTree>;
  expanded: Set<string>;
  selected: string | null;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  const layout = React.useMemo(() => layoutDiagram(model, expanded), [model, expanded]);
  const box = React.useRef<HTMLDivElement>(null);
  const [scale, setScale] = React.useState(1);
  const pad = 16;
  const fit = React.useCallback(() => {
    const available = box.current?.clientWidth ?? 0;

    if (available > 0) setScale(Math.max(0.5, Math.min(1, available / (layout.width + pad * 2))));
  }, [layout.width]);

  React.useEffect(() => { fit(); }, [fit]);

  const details = React.useMemo(() => new Map(layout.nodes.map((n) => [n.node.id, model.detail(n.node.id)])), [layout, model]);
  const { w, h } = DIAGRAM_BOX;

  return (
    <section aria-labelledby="diagram-title" className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 id="diagram-title" className="text-base font-semibold text-slate-800">Diagram struktur</h2>
        <span className="text-xs text-slate-500">otomatis mengikuti data organisasi · klik node untuk rincian · +/- meluas atau meringkas</span>
        <span className="ml-auto flex items-center gap-1">
          <button type="button" aria-label="Perkecil" onClick={() => setScale((v) => Math.max(0.35, +(v - 0.15).toFixed(2)))} className="inline-flex size-8 items-center justify-center rounded-lg btn-neutral"><Minus className="size-4" /></button>
          <button type="button" aria-label="Perbesar" onClick={() => setScale((v) => Math.min(1.6, +(v + 0.15).toFixed(2)))} className="inline-flex size-8 items-center justify-center rounded-lg btn-neutral"><Plus className="size-4" /></button>
          <button type="button" onClick={fit} className="rounded-lg px-2 py-1 text-xs btn-neutral">Muat</button>
        </span>
      </div>

      <div ref={box} className="overflow-auto rounded-lg border border-slate-100 bg-slate-50/50" style={{ maxHeight: "70vh" }}>
        <svg role="group" aria-label="Pohon struktur organisasi" width={(layout.width + pad * 2) * scale} height={(layout.height + pad * 2) * scale} viewBox={`${-pad} ${-pad} ${layout.width + pad * 2} ${layout.height + pad * 2}`} className="block">
          <defs>
            <marker id="tree-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#2563eb" /></marker>
          </defs>

          {layout.edges.map((e) => {
            const mid = (e.y1 + e.y2) / 2;

            return <path key={`${e.from}-${e.to}`} d={`M${e.x1},${e.y1 + 10} V${mid} H${e.x2} V${e.y2 - 2}`} fill="none" stroke="#2563eb" strokeWidth={1.8} strokeLinejoin="round" markerEnd="url(#tree-arrow)" />;
          })}

          {layout.nodes.map((n) => {
            const d = details.get(n.node.id);
            const c = model.counts(n.node.id);
            const tone = KIND_FILL[n.node.kind];
            const ownAdmin = d?.admin.kind === "unit" && d.admin.node === n.node.name;
            const warn = (d?.warnings.length ?? 0) > 0;
            const isSelected = selected === n.node.id;

            return (
              <g key={n.node.id} transform={`translate(${n.x},${n.y})`} opacity={n.node.isActive ? 1 : 0.85}>
                <g
                  role="button"
                  tabIndex={0}
                  aria-label={`${KIND_LABEL[n.node.kind]} ${n.node.name}${n.node.isActive ? "" : " (nonaktif)"}, ${c.direct} akun langsung, ${c.total} termasuk turunan`}
                  aria-pressed={isSelected}
                  onClick={() => onSelect(n.node.id)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(n.node.id); } }}
                  className="cursor-pointer outline-none"
                >
                  <rect width={w} height={h} rx={10} fill={tone.fill} stroke={isSelected ? "#0f172a" : tone.stroke} strokeWidth={isSelected ? 3 : 1.8} strokeDasharray={n.node.isActive ? undefined : "6 4"} />
                  <text x={12} y={20} fontSize={10} fontWeight={700} fill={tone.tag}>{KIND_LABEL[n.node.kind].toUpperCase()}{n.node.code ? ` · ${n.node.code}` : ""}</text>
                  <text x={12} y={42} fontSize={14} fontWeight={700} fill="#0f172a">{clip(n.node.name, 24)}<title>{n.node.name}</title></text>
                  <text x={12} y={62} fontSize={11} fill="#475569">{c.direct} akun · {c.total} dgn turunan</text>
                  <text x={12} y={78} fontSize={10.5} fill={ownAdmin ? "#047857" : "#475569"}>{ownAdmin ? `✓ Super Admin: ${clip(d?.admin.name ?? "", 18)}` : n.node.kind === "grup" ? "Super Admin Grup" : "diurus Super Admin Grup/induk"}</text>
                  {viewerScope !== undefined && (viewerScope ? n.node.id === viewerScope : n.node.kind === "grup") && (
                    <>
                      <rect x={-5} y={-5} width={w + 10} height={h + 10} rx={13} fill="none" stroke="#7c3aed" strokeWidth={3} />
                      <text x={w - 26} y={20} textAnchor="end" fontSize={10} fontWeight={700} fill="#6d28d9">● POSISI ANDA</text>
                    </>
                  )}
                  {warn && <text x={w - 18} y={20} fontSize={14} fill="#b45309" aria-label="Ada peringatan"><title>{d?.warnings.join(" ")}</title>⚠</text>}
                </g>
                {n.hasChildren && (
                  <g role="button" tabIndex={0} aria-label={`${n.expanded ? "Ringkas" : "Luaskan"} ${n.node.name}`} aria-expanded={n.expanded} onClick={() => onToggle(n.node.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(n.node.id); } }} className="cursor-pointer outline-none">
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
        {(Object.keys(KIND_FILL) as TreeNode["kind"][]).map((k) => (
          <li key={k} className="flex items-center gap-1.5"><span className="inline-block size-3 rounded border-2" style={{ background: KIND_FILL[k].fill, borderColor: KIND_FILL[k].stroke }} />{KIND_LABEL[k]}</li>
        ))}
        <li className="flex items-center gap-1.5"><span className="inline-block h-0 w-5 border-t-2 border-blue-600" />hak turun ke anak</li>
        <li>✓ punya Super Admin Unit sendiri · ⚠ ada peringatan · garis putus-putus = nonaktif</li>
      </ul>

      <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">Jalur persetujuan semua tindakan Super Admin</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Super Admin menyimpan perubahan (akun, penugasan, jabatan, organisasi, pengaturan, tim, dan seterusnya): sistem menolak dan mengajukan permintaan otomatis.</li>
          {ceoDecides
            ? <li>Semua diputuskan CEO atau wakilnya; tanpa CEO/wakil: Super Admin Grup lain (empat mata). Pimpinan unit dapat mengusulkan perubahan untuk unitnya, dan yang disetujui dilaksanakan Super Admin (berlaku 7 hari).</li>
            : <li>Penyetuju menurut kewenangan: di dalam satu unit, Direktur/Mudir atau wakil penyetuju unit itu; tingkat grup, unit itu sendiri, Super Admin, pengaturan global, dan master jabatan: CEO atau wakilnya; tanpa CEO/wakil: Super Admin Grup lain (empat mata).</li>}
          <li>Penyetuju memasukkan kata sandinya sendiri (verifikasi ulang).</li>
          <li>Persetujuan berlaku 30 menit, sekali pakai, terikat pada isi perubahan yang tepat.</li>
          <li>Super Admin mengulang perubahan; terlaksana dan tercatat di audit.</li>
        </ol>
      </details>
    </section>
  );
}

/**
 * Pohon Hak Akses: struktur grup sampai divisi yang dapat diklik. Memilih sebuah node menampilkan jabatan dan pemegangnya, siapa yang memperoleh hak karena
 * wewenang induk, siapa yang dapat melihat dan mengelola rapat di sana, pengurus administrasinya, dan siapa penyetuju perubahan hak akses menurut kewenangan.
 * Hanya penjelasan (baca saja); hak akses sebenarnya ditegakkan database. Dipakai Produksi dan Demo.
 */
export function AccessTree({ input, initialSelected, viewerScope, ceoDecides = false }: { ceoDecides?: boolean; input: TreeInput; initialSelected?: string; /** null = Super Admin Grup; kosong = tanpa penanda. */ viewerScope?: string | null }) {
  const model = React.useMemo(() => buildAccessTree(input), [input]);
  const [open, setOpen] = React.useState<Set<string>>(() => new Set(model.roots.map((r) => r.id)));
  const [selected, setSelected] = React.useState<string | null>(initialSelected ?? model.roots[0]?.id ?? null);
  const detail = selected ? model.detail(selected) : null;
  // "Peta peran" (contoh) hanya di Produksi (ceoDecides); Mode Demo tetap membuka Diagram.
  const [view, setView] = React.useState<"peta" | "diagram" | "daftar">(ceoDecides ? "peta" : "diagram");
  // Diagram: node yang diluaskan; bawaan semua node terbuka sehingga seluruh pohon terlihat, dan node BARU ikut terbuka otomatis (yang diciutkan pengguna diingat).
  const [collapsedInDiagram, setCollapsed] = React.useState<Set<string>>(() => defaultCollapsed(model, input.nodes.length));
  const diagramExpanded = React.useMemo(() => new Set(input.nodes.filter((n) => !collapsedInDiagram.has(n.id)).map((n) => n.id)), [input.nodes, collapsedInDiagram]);
  const toggleDiagram = (id: string) => setCollapsed((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const toggle = (id: string) => setOpen((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const expandAll = () => setOpen(new Set(input.nodes.map((n) => n.id)));
  const collapseAll = () => setOpen(new Set(model.roots.map((r) => r.id)));

  const renderNode = (node: TreeNode, depth: number): React.ReactNode => {
    const kids = model.children(node.id);
    const expanded = open.has(node.id);
    const c = model.counts(node.id);
    const isSelected = selected === node.id;
    const d = model.detail(node.id);
    const unitAdmin = d?.admin.kind === "unit" && d.admin.node === node.name;

    return (
      <li key={node.id}>
        <div className={`flex items-center gap-1 rounded-lg px-1 py-0.5 ${isSelected ? "bg-blue-50 ring-1 ring-blue-300" : "hover:bg-slate-50"}`} style={{ marginLeft: depth * 16 }}>
          {kids.length > 0 ? (
            <button type="button" aria-label={`${expanded ? "Ciutkan" : "Buka"} ${node.name}`} aria-expanded={expanded} onClick={() => toggle(node.id)} className="inline-flex size-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100">
              {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            </button>
          ) : (
            <span className="inline-block size-6" />
          )}
          <button type="button" onClick={() => setSelected(node.id)} aria-current={isSelected ? "true" : undefined} className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left">
            <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${KIND_TONE[node.kind]}`}>{KIND_LABEL[node.kind]}</span>
            <span className={`truncate text-sm font-medium ${node.isActive ? "text-slate-800" : "text-slate-400 line-through"}`}>{node.name}</span>
            {unitAdmin && <ShieldCheck className="size-3.5 shrink-0 text-emerald-600" aria-label="Punya Super Admin sendiri" />}
            <span className="ml-auto shrink-0 text-xs text-slate-400" title="Akun aktif di node ini / termasuk turunannya">{c.direct}/{c.total}</span>
          </button>
        </div>
        {kids.length > 0 && expanded && <ul className="mt-0.5 space-y-0.5">{kids.map((k) => renderNode(k, depth + 1))}</ul>}
      </li>
    );
  };

  const listSection = (
      <section aria-labelledby="tree-title" className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 id="tree-title" className="text-base font-semibold text-slate-800">Struktur</h2>
          <span className="text-xs text-slate-500">angka: akun aktif di node / termasuk turunannya · <ShieldCheck className="inline size-3 text-emerald-600" /> punya Super Admin sendiri</span>
          <span className="ml-auto flex gap-1">
            <button type="button" onClick={expandAll} className="rounded-lg px-2 py-1 text-xs btn-neutral">Buka semua</button>
            <button type="button" onClick={collapseAll} className="rounded-lg px-2 py-1 text-xs btn-neutral">Ciutkan</button>
          </span>
        </div>
        <ul className="space-y-0.5">{model.roots.map((r) => renderNode(r, 0))}</ul>
      </section>

  );

  const detailSection = (
      <section aria-labelledby="detail-title" className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        {!detail ? (
          <p className="text-sm text-slate-500">Pilih sebuah node pada pohon.</p>
        ) : (
          <>
            <div>
              <p className="text-xs text-slate-500">{detail.path.join(" › ")}</p>
              <h2 id="detail-title" className="flex flex-wrap items-center gap-2 text-lg font-semibold text-slate-800">
                {detail.node.name}
                <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${KIND_TONE[detail.node.kind]}`}>{KIND_LABEL[detail.node.kind]}</span>
                {detail.node.code && <span className="font-mono text-xs text-slate-500">{detail.node.code}</span>}
              </h2>
            </div>

            {detail.warnings.length > 0 && (
              <ul role="status" className="space-y-1 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                {detail.warnings.map((w) => <li key={w}>⚠ {w}</li>)}
              </ul>
            )}

            <div>
              <h3 className="mb-1 text-sm font-semibold text-slate-700">Pengurus administrasi</h3>
              <p className="text-sm text-slate-700">
                {detail.admin.kind === "unit" ? <>{detail.admin.name} (Super Admin {detail.admin.node})</> : <>Super Admin Grup{detail.node.kind === "unit" && detail.node.adminDepth ? ` · kedalaman: ${detail.node.adminDepth === "divisi" ? "sampai divisi" : "unit saja"}` : ""}</>}
              </p>
            </div>

            <div>
              <h3 className="mb-1 text-sm font-semibold text-slate-700">{ceoDecides ? "Keputusan perubahan hak akses di sini" : "Penyetuju perubahan hak akses di sini"}</h3>
              {ceoDecides ? (
                <p className="text-sm text-slate-700">Diputuskan CEO atau wakilnya.{detail.approvers.directors.length > 0 && ` Pengusul unit: ${detail.approvers.directors.map((p) => p.name).join(", ")}.`}</p>
              ) : (<>
              {detail.approvers.directors.length > 0 ? (
                <p className="text-sm text-slate-700">Direktur/Mudir: {detail.approvers.directors.map((p) => p.name).join(", ")}. CEO atau wakilnya dapat menyetujui kapan saja.</p>
              ) : (
                <p className="text-sm text-slate-700">CEO atau wakil yang ditunjuk CEO.</p>
              )}
              </>)}
            </div>

            <div>
              <h3 className="mb-1 text-sm font-semibold text-slate-700">Jabatan di node ini</h3>
              {detail.positions.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada jabatan.</p>
              ) : (
                <ul className="space-y-1">
                  {detail.positions.map((p) => (
                    <li key={p.positionId} className="text-sm">
                      <span className="font-medium text-slate-800">{p.positionName}</span> <span className="text-xs text-slate-500">(hak akses: {ROLE_LABELS[p.role]})</span>
                      <span className="text-xs text-slate-600"> — {p.holders.length === 0 ? "kosong" : p.holders.map((h) => h.name).join(", ")}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="mb-1 text-sm font-semibold text-slate-700">Bertugas langsung di sini</h3>
              <PersonList holders={detail.direct} empty="Tidak ada akun yang bertugas langsung di node ini." />
            </div>

            <div>
              <h3 className="mb-1 text-sm font-semibold text-slate-700">Punya wewenang karena induk</h3>
              <PersonList holders={detail.inherited} empty="Tidak ada wewenang yang turun dari induk." />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h3 className="mb-1 text-sm font-semibold text-slate-700">Dapat melihat rapat Internal</h3>
                <PersonList holders={detail.canViewInternal} empty="Tidak ada." />
              </div>
              <div>
                <h3 className="mb-1 text-sm font-semibold text-slate-700">Dapat mengelola rapat</h3>
                <PersonList holders={detail.canManage} empty="Tidak ada." />
              </div>
            </div>

            <p className="text-xs text-slate-500">Pohon ini hanya menjelaskan; rapat Rahasia tetap hanya untuk yang terlibat atau diberi izin, siapa pun jabatannya.</p>
          </>
        )}
      </section>
  );

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Tampilan pohon" className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm">
        {((ceoDecides ? ["peta", "diagram", "daftar"] : ["diagram", "daftar"]) as ("peta" | "diagram" | "daftar")[]).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`rounded-md px-3 py-1.5 font-medium ${view === v ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
            {v === "peta" ? "Peta peran" : v === "diagram" ? "Diagram" : "Daftar"}
          </button>
        ))}
      </div>

      {view === "peta" ? (
        <div className="space-y-4">
          <RoleTree model={model} total={input.nodes.length} selected={selected} onSelect={setSelected} viewerScope={viewerScope} />
          {detailSection}
        </div>
      ) : view === "diagram" ? (
        <div className="space-y-4">
          <StructureDiagram model={model} expanded={diagramExpanded} selected={selected} onSelect={setSelected} onToggle={toggleDiagram} viewerScope={viewerScope} ceoDecides={ceoDecides} />
          {detailSection}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          {listSection}
          {detailSection}
        </div>
      )}
    </div>
  );
}
