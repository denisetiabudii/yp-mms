"use client";

import * as React from "react";
import Link from "@/components/plain-link";
import { useRouter } from "next/navigation";

import { CollapsibleSection } from "@/components/ui/collapsible-section";
import type { SettingsResult } from "@/components/settings/workflow-settings";
import { AwaitingNotice } from "@/components/feedback/awaiting-notice";
import { isAwaitingApproval } from "@/lib/approval-pending";

export type ScopedAdminView = { userId: string; name: string; nodeId: string; nodeName: string };
export type UnitDepthView = { id: string; name: string; depth: "unit" | "divisi" };

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-primary";
const small = "inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";

/**
 * Super Admin bertingkat (Tahap C): Super Admin Grup menunjuk Super Admin Unit dan menentukan kedalaman tiap unit; Super Admin Unit pada unit berkedalaman
 * "divisi" menunjuk Super Admin turunan. Mencabut Super Admin memerlukan persetujuan CEO (halaman Persetujuan Admin). Dipakai Produksi dan Demo.
 */
export function ScopedAdminSettings({ admins, candidates, nodes, units, approvalsHref, onAppoint, onRemove, onDepth }: {
  admins: ScopedAdminView[];
  candidates: { id: string; name: string }[];
  nodes: { id: string; label: string }[];
  /** Hanya untuk Super Admin Grup; kosong = pengaturan kedalaman disembunyikan. */
  units: UnitDepthView[];
  approvalsHref: string;
  onAppoint: (userId: string, nodeId: string) => Promise<SettingsResult>;
  onRemove: (userId: string) => Promise<SettingsResult>;
  onDepth: (unitId: string, depth: "unit" | "divisi") => Promise<SettingsResult>;
}) {
  const router = useRouter();
  const [user, setUser] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [node, setNode] = React.useState("");
  const [message, setMessage] = React.useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = React.useTransition();

  const run = (job: () => Promise<SettingsResult>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await job();

      setMessage(r.ok ? { text: ok, error: false } : { text: r.error, error: true });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });

  return (
    <CollapsibleSection id="scoped-admin" title="Super Admin Unit" hint={<>Super Admin Unit mengurus akun, penugasan, dan struktur di unitnya saja; unit tanpa Super Admin sendiri diurus Super Admin Grup. Akun yang ditunjuk menjadi akun administrasi dan
          tidak lagi dapat terlibat dalam rapat. Mencabut Super Admin memerlukan persetujuan CEO: <Link href={approvalsHref} className="font-medium text-blue-700 hover:underline">ajukan di Persetujuan Admin</Link>, lalu cabut dalam 30 menit.</>}>

      {message && (isAwaitingApproval(message.text) ? <AwaitingNotice text={message.text} /> : <p role={message.error ? "alert" : "status"} data-form-error={message.error || undefined} className={`rounded-lg px-3 py-2 text-sm ${message.error ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>)}

      {admins.length === 0 ? (
        <p className="text-sm text-slate-500">Belum ada Super Admin Unit. Semua unit diurus Super Admin Grup.</p>
      ) : (
        <>
        {admins.length > 5 && <input type="search" aria-label="Cari Super Admin Unit" placeholder="Cari nama atau unit…" className="h-9 w-full max-w-sm rounded-lg border border-slate-200 bg-white px-3 text-sm" value={query} onChange={(e) => setQuery(e.target.value)} />}
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {admins.filter((a) => `${a.name} ${a.nodeName}`.toLowerCase().includes(query.trim().toLowerCase())).map((a) => (
            <li key={a.userId} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <span className="font-medium text-slate-800">{a.name}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Cakupan: {a.nodeName}</span>
              <button type="button" disabled={pending} className={`${small} ml-auto btn-danger`} onClick={() => run(() => onRemove(a.userId), "Super Admin dicabut.")}>Cabut</button>
            </li>
          ))}
        </ul>
        </>
      )}

      {nodes.length > 0 && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!user || !node) return setMessage({ text: "Pilih akun dan node lebih dulu.", error: true });
            run(() => onAppoint(user, node), "Super Admin ditunjuk.", () => { setUser(""); setNode(""); });
          }}
        >
          <div className="min-w-44 flex-1">
            <label htmlFor="sa-user" className="mb-1 block text-xs font-medium text-slate-600">Akun</label>
            <select id="sa-user" className={field} value={user} onChange={(e) => setUser(e.target.value)}>
              <option value="">Pilih akun…</option>
              {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="min-w-44 flex-1">
            <label htmlFor="sa-node" className="mb-1 block text-xs font-medium text-slate-600">Cakupan</label>
            <select id="sa-node" className={field} value={node} onChange={(e) => setNode(e.target.value)}>
              <option value="">Pilih node…</option>
              {nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
            </select>
          </div>
          <button type="submit" disabled={pending} className={button}>Tunjuk</button>
        </form>
      )}

      {units.length > 0 && (
        <div className="border-t border-slate-100 pt-3">
          <h3 className="text-sm font-semibold text-slate-700">Kedalaman Super Admin per unit</h3>
          <p className="mt-1 text-xs text-slate-600">&quot;Unit saja&quot;: satu tingkat Super Admin. &quot;Sampai divisi&quot;: Super Admin Unit boleh menunjuk Super Admin untuk departemen atau divisi di unitnya. Atur sesuai kesediaan unit.</p>
          <ul className="mt-2 space-y-1">
            {units.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="min-w-40 font-medium text-slate-800">{u.name}</span>
                <label className="sr-only" htmlFor={`depth-${u.id}`}>Kedalaman {u.name}</label>
                <select id={`depth-${u.id}`} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs" value={u.depth} disabled={pending} onChange={(e) => run(() => onDepth(u.id, e.target.value as "unit" | "divisi"), `Kedalaman ${u.name} diubah.`)}>
                  <option value="unit">Unit saja</option>
                  <option value="divisi">Sampai divisi</option>
                </select>
              </li>
            ))}
          </ul>
        </div>
      )}
    </CollapsibleSection>
  );
}
