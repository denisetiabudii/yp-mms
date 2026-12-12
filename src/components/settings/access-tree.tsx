"use client";

import * as React from "react";
import { ChevronDown, ChevronRight, ShieldCheck } from "lucide-react";

import { ROLE_LABELS } from "@/lib/auth/roles";
import { buildAccessTree, KIND_LABEL, type Holder, type TreeInput, type TreeNode } from "@/lib/access-tree";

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

/**
 * Pohon Hak Akses: struktur grup sampai divisi yang dapat diklik. Memilih sebuah node menampilkan jabatan dan pemegangnya, siapa yang memperoleh hak karena
 * wewenang induk, siapa yang dapat melihat dan mengelola rapat di sana, pengurus administrasinya, dan siapa penyetuju perubahan hak akses menurut kewenangan.
 * Hanya penjelasan (baca saja); hak akses sebenarnya ditegakkan database. Dipakai Produksi dan Demo.
 */
export function AccessTree({ input, initialSelected }: { input: TreeInput; initialSelected?: string }) {
  const model = React.useMemo(() => buildAccessTree(input), [input]);
  const [open, setOpen] = React.useState<Set<string>>(() => new Set(model.roots.map((r) => r.id)));
  const [selected, setSelected] = React.useState<string | null>(initialSelected ?? model.roots[0]?.id ?? null);
  const detail = selected ? model.detail(selected) : null;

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

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <section aria-labelledby="tree-title" className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 id="tree-title" className="text-base font-semibold text-slate-800">Struktur</h2>
          <span className="text-xs text-slate-500">angka: akun aktif di node / termasuk turunannya · <ShieldCheck className="inline size-3 text-emerald-600" /> punya Super Admin sendiri</span>
          <span className="ml-auto flex gap-1">
            <button type="button" onClick={expandAll} className="rounded-lg border border-slate-200 px-2 py-1 text-xs hover:bg-slate-50">Buka semua</button>
            <button type="button" onClick={collapseAll} className="rounded-lg border border-slate-200 px-2 py-1 text-xs hover:bg-slate-50">Ciutkan</button>
          </span>
        </div>
        <ul className="space-y-0.5">{model.roots.map((r) => renderNode(r, 0))}</ul>
      </section>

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
              <h3 className="mb-1 text-sm font-semibold text-slate-700">Penyetuju perubahan hak akses di sini</h3>
              {detail.approvers.directors.length > 0 ? (
                <p className="text-sm text-slate-700">Direktur/Mudir: {detail.approvers.directors.map((p) => p.name).join(", ")}. CEO atau wakilnya dapat menyetujui kapan saja.</p>
              ) : (
                <p className="text-sm text-slate-700">CEO atau wakil yang ditunjuk CEO.</p>
              )}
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
    </div>
  );
}
