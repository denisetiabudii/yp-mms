"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { useToast } from "@/components/feedback/toast-provider";
import type { SettingsResult } from "@/components/settings/workflow-settings";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { PROPOSAL_KINDS, type ProposalInput, type ProposalKind, type ProposalOptions } from "@/lib/unit-proposals";

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60";
const EMPTY: ProposalInput = { kind: "beri_jabatan", node: "", position: "", user: "", email: "", name: "", reason: "" };

/** Pimpinan unit menyusun satu atau beberapa usulan, lalu mengirimnya sekaligus ke CEO. */
export function UnitProposalForm({ options, open, onSubmit }: { options: ProposalOptions; open?: boolean; onSubmit: (items: ProposalInput[]) => Promise<SettingsResult> }) {
  const router = useRouter();
  const toast = useToast();
  const [draft, setDraft] = React.useState<ProposalInput>(EMPTY);
  const [list, setList] = React.useState<ProposalInput[]>([]);
  const [busy, start] = React.useTransition();
  const kind = PROPOSAL_KINDS.find((k) => k.value === draft.kind)!;
  const nodeName = (id: string) => options.nodes.find((n) => n.id === id)?.path ?? "";

  // Orang yang relevan untuk jenis usulan yang dipilih.
  const people = options.people.filter((p) => {
    if (draft.kind === "beri_jabatan") return p.isActive && !p.assignments.some((a) => a.nodeId === draft.node && a.positionId === draft.position);
    if (draft.kind === "lepas_jabatan") return p.assignments.some((a) => a.nodeId === draft.node);
    if (draft.kind === "nonaktifkan") return p.isActive && p.onlyHere;
    if (draft.kind === "aktifkan") return !p.isActive && p.onlyHere;

    return p.onlyHere;
  });
  const held = options.people.find((p) => p.id === draft.user)?.assignments.filter((a) => a.nodeId === draft.node) ?? [];
  const positions = draft.kind === "lepas_jabatan" ? held.map((a) => ({ id: a.positionId, name: a.positionName })) : options.positions.filter((p) => p.nodeId === draft.node).map((p) => ({ id: p.positionId, name: p.name }));
  const set = (patch: Partial<ProposalInput>) => setDraft((d) => ({ ...d, ...patch }));
  const complete = !!draft.node && draft.reason.trim().length >= 5 && (!kind.needsPosition || !!draft.position) && (kind.needsPerson ? !!draft.user : draft.name.trim().length > 1 && draft.email.includes("@"));

  const describe = (p: ProposalInput) => {
    const who = p.kind === "undang" ? `${p.name} (${p.email})` : (options.people.find((x) => x.id === p.user)?.name ?? "—");
    const position = options.positions.find((x) => x.nodeId === p.node && x.positionId === p.position)?.name;

    return `${PROPOSAL_KINDS.find((k) => k.value === p.kind)!.label}: ${who}${position ? ` — ${position}` : ""} · ${nodeName(p.node)}`;
  };

  const send = () =>
    start(async () => {
      const r = await onSubmit(list);

      if (!r.ok) return void toast.error(r.error);
      toast.success(`${list.length} usulan terkirim ke CEO.`);
      setList([]);
      router.refresh();
    });

  return (
    <CollapsibleSection id="appr-propose" title="Ajukan usulan unit ke CEO" count={list.length || undefined} open={open} hint="Tambahkan satu atau beberapa usulan ke daftar, lalu kirim sekaligus. CEO memilih yang disetujui; yang disetujui dilaksanakan Super Admin.">
      <form
        className="grid gap-2 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!complete) return;
          setList((cur) => [...cur, draft]);
          setDraft({ ...EMPTY, kind: draft.kind, node: draft.node, reason: draft.reason });
        }}
      >
        <label className="text-xs font-medium text-slate-600">Jenis usulan
          <select className={field} value={draft.kind} onChange={(e) => set({ kind: e.target.value as ProposalKind, user: "", position: "" })}>
            {PROPOSAL_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">Unit
          <select className={field} value={draft.node} onChange={(e) => set({ node: e.target.value, position: "", user: "" })}>
            <option value="">Pilih unit…</option>
            {options.nodes.map((n) => <option key={n.id} value={n.id}>{n.path}</option>)}
          </select>
        </label>
        {kind.needsPerson ? (
          <label className="text-xs font-medium text-slate-600">Orang
            <select className={field} value={draft.user} onChange={(e) => set({ user: e.target.value, position: draft.kind === "lepas_jabatan" ? "" : draft.position })}>
              <option value="">Pilih orang…</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        ) : (
          <>
            <label className="text-xs font-medium text-slate-600">Nama lengkap<input className={field} value={draft.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} /></label>
            <label className="text-xs font-medium text-slate-600">Email<input type="email" className={field} value={draft.email} onChange={(e) => set({ email: e.target.value })} /></label>
          </>
        )}
        {kind.needsPosition && (
          <label className="text-xs font-medium text-slate-600">Jabatan
            <select className={field} value={draft.position} onChange={(e) => set({ position: e.target.value })}>
              <option value="">Pilih jabatan…</option>
              {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">Alasan (5–300 karakter)<input className={field} maxLength={300} value={draft.reason} onChange={(e) => set({ reason: e.target.value })} /></label>
        <div className="sm:col-span-2">
          <button type="submit" disabled={!complete || list.length >= 10} className={`${button} btn-create`}>Tambah ke daftar</button>
        </div>
      </form>

      {list.length > 0 && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {list.map((p, i) => (
              <li key={i} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 break-words">{describe(p)}</span>
                <button type="button" className="text-xs font-medium text-red-600 hover:underline" onClick={() => setList((cur) => cur.filter((_, x) => x !== i))}>Buang</button>
              </li>
            ))}
          </ul>
          <button type="button" disabled={busy} className={`${button} btn-primary`} onClick={send}>Kirim {list.length} usulan ke CEO</button>
        </div>
      )}
    </CollapsibleSection>
  );
}
