"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { useToast } from "@/components/feedback/toast-provider";
import type { SettingsResult } from "@/components/settings/workflow-settings";
import { GRANT_CATEGORIES, GRANT_DURATIONS, grantCategoryLabel, grantWhere, type AdminGrant, type GrantCandidate, type GrantNode } from "@/lib/admin-grants";

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-primary";
const small = "inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";
const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" });

export type GrantInput = { granteeId: string; categories: string[]; nodeId: string; includeChildren: boolean; hours: number; note: string };

/** CEO memberi dan mencabut izin; Super Admin hanya melihat izin yang sedang dimilikinya. */
export function AdminGrantSettings({ canGrant, grants, candidates, nodes, onCreate, onRevoke }: {
  canGrant: boolean;
  grants: AdminGrant[];
  candidates: GrantCandidate[];
  nodes: GrantNode[];
  onCreate: (input: GrantInput) => Promise<SettingsResult>;
  onRevoke: (id: string) => Promise<SettingsResult>;
}) {
  const router = useRouter();
  const toast = useToast();
  const [grantee, setGrantee] = React.useState("");
  const [categories, setCategories] = React.useState<string[]>([]);
  const [node, setNode] = React.useState("");
  const [children, setChildren] = React.useState(true);
  const [hours, setHours] = React.useState<number>(24);
  const [note, setNote] = React.useState("");
  const [pending, start] = React.useTransition();
  const all = categories.length === GRANT_CATEGORIES.length;

  const run = (job: () => Promise<SettingsResult>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await job();

      if (!r.ok) return toast.error(r.error);
      toast.success(ok);
      after?.();
      router.refresh();
    });

  return (
    <section aria-labelledby="grant-title" className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <h2 id="grant-title" className="text-lg font-semibold text-slate-800">{canGrant ? "Izin di muka untuk Super Admin" : "Izin dari CEO untuk Anda"}</h2>
        <p className="text-xs text-slate-600">
          Selama izin berlaku, tindakan yang tercakup dapat langsung dijalankan tanpa meminta persetujuan satu per satu, dan tetap tercatat di Audit Log. Urusan Super Admin, akun CEO,
          dan pengangkatan CEO tidak pernah tercakup.{!canGrant && " Tindakan di luar izin tetap dapat Anda ajukan seperti biasa."}
        </p>
      </div>

      {canGrant && (
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!grantee) return toast.error("Pilih akun Super Admin.");
            if (categories.length === 0) return toast.error("Pilih minimal satu jenis tindakan.");
            run(() => onCreate({ granteeId: grantee, categories, nodeId: node, includeChildren: children, hours, note }), "Izin diberikan.", () => {
              setCategories([]);
              setNote("");
            });
          }}
        >
          <div>
            <label htmlFor="grant-who" className="mb-1 block text-xs font-medium text-slate-600">Super Admin</label>
            <select id="grant-who" className={field} value={grantee} onChange={(e) => setGrantee(e.target.value)}>
              <option value="">Pilih akun…</option>
              {candidates.map((c) => <option key={c.id} value={c.id}>{c.name} — {c.scope}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="grant-hours" className="mb-1 block text-xs font-medium text-slate-600">Berlaku selama</label>
            <select id="grant-hours" className={field} value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              {GRANT_DURATIONS.map((d) => <option key={d.hours} value={d.hours}>{d.label}</option>)}
            </select>
          </div>

          <fieldset className="space-y-1.5 sm:col-span-2">
            <legend className="text-xs font-medium text-slate-600">Jenis tindakan</legend>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={all} onChange={(e) => setCategories(e.target.checked ? GRANT_CATEGORIES.map((c) => c.value) : [])} /> Semua tindakan
            </label>
            <div className="grid gap-1 sm:grid-cols-2">
              {GRANT_CATEGORIES.map((c) => (
                <label key={c.value} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={categories.includes(c.value)} onChange={(e) => setCategories(e.target.checked ? [...categories, c.value] : categories.filter((x) => x !== c.value))} />
                  <span>{c.label}<span className="block text-xs text-slate-500">{c.hint}</span></span>
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <label htmlFor="grant-node" className="mb-1 block text-xs font-medium text-slate-600">Cakupan</label>
            <select id="grant-node" className={field} value={node} onChange={(e) => setNode(e.target.value)}>
              <option value="">Seluruh organisasi</option>
              {nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
            </select>
            {node && (
              <label className="mt-1.5 flex items-center gap-2 text-xs">
                <input type="checkbox" checked={children} onChange={(e) => setChildren(e.target.checked)} /> Termasuk seluruh turunannya
              </label>
            )}
          </div>
          <div>
            <label htmlFor="grant-note" className="mb-1 block text-xs font-medium text-slate-600">Catatan (opsional)</label>
            <input id="grant-note" className={field} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <button type="submit" disabled={pending} className={button}>Beri izin</button>
          </div>
        </form>
      )}

      {grants.length === 0 ? (
        <p className="text-sm text-slate-500">Tidak ada izin yang sedang berlaku.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {grants.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p><span className="font-medium">{canGrant ? g.granteeName : g.categories.map(grantCategoryLabel).join(", ")}</span> · {grantWhere(g)}</p>
                <p className="text-xs text-slate-600">
                  {canGrant && `${g.categories.map(grantCategoryLabel).join(", ")} · `}berlaku sampai {when(g.expiresAt)}{!canGrant && ` · diberikan oleh ${g.grantedByName}`}{g.note && ` · ${g.note}`}
                </p>
              </div>
              {canGrant && <button type="button" disabled={pending} className={`${small} btn-danger`} onClick={() => run(() => onRevoke(g.id), "Izin dicabut.")}>Cabut</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
