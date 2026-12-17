"use client";

import * as React from "react";
import Link from "@/components/plain-link";
import { useRouter } from "next/navigation";

import { CollapsibleSection } from "@/components/ui/collapsible-section";
import type { SettingsResult } from "@/components/settings/workflow-settings";
import { AwaitingNotice } from "@/components/feedback/awaiting-notice";
import { isAwaitingApproval } from "@/lib/approval-pending";

export type TransferView = {
  id: string;
  status: "dicari" | "menunggu_sumber" | "disetujui_sumber" | "selesai" | "ditolak_sumber" | "dibatalkan";
  destName: string;
  positionName: string;
  needNote: string;
  requesterName: string;
  userName: string | null;
  sourceId: string | null;
  sourceName: string | null;
  nominateNote: string | null;
  sourceNote: string | null;
  sourceDeciderName: string | null;
  createdAt: string;
  canNominate: boolean;
  canDecideSource: boolean;
  canExecute: boolean;
  canCancel: boolean;
};

export type OpenableUnit = { id: string; name: string; positions: { id: string; name: string }[] };
export type Candidate = { id: string; name: string; label: string };

/** Calon hanya yang berjabatan sesuai kebutuhan (label jabatan berawalan nama jabatan, mis. "Manager [Unit] Departemen"). */
function matching(list: readonly Candidate[] | undefined, positionName: string): Candidate[] {
  return (list ?? []).filter((c) => c.label === positionName || c.label.startsWith(positionName + " "));
}

const STATUS: Record<TransferView["status"], { label: string; tone: string }> = {
  dicari: { label: "Mencari calon", tone: "bg-blue-100 text-blue-800" },
  menunggu_sumber: { label: "Menunggu keputusan unit sumber", tone: "bg-amber-100 text-amber-800" },
  disetujui_sumber: { label: "Disetujui unit sumber, siap dilaksanakan", tone: "bg-emerald-100 text-emerald-800" },
  selesai: { label: "Selesai", tone: "bg-slate-200 text-slate-700" },
  ditolak_sumber: { label: "Ditolak unit sumber", tone: "bg-red-100 text-red-800" },
  dibatalkan: { label: "Dibatalkan", tone: "bg-slate-100 text-slate-500" },
};

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-primary";
const small = "inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium";
const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" });

/**
 * Perpindahan personel antar unit (Tahap H): kebutuhan, calon, keputusan unit sumber, dan eksekusi, masing-masing dengan persetujuan pihak berwenang
 * (lihat Persetujuan Administrasi). Dipakai Produksi dan Demo.
 */
export function TransferBoard({ transfers, openableUnits, sourceUnits, approvalsHref, loadCandidates, onOpen, onNominate, onDecide, onExecute, onCancel }: {
  transfers: TransferView[];
  openableUnits: OpenableUnit[];
  /** Unit yang dapat menjadi sumber (hanya Super Admin Grup yang menunjuk calon). */
  sourceUnits: { id: string; name: string }[];
  approvalsHref: string;
  loadCandidates: (sourceId: string) => Promise<Candidate[]>;
  onOpen: (destId: string, positionId: string, note: string) => Promise<SettingsResult>;
  onNominate: (id: string, userId: string, sourceId: string, note: string) => Promise<SettingsResult>;
  onDecide: (id: string, accept: boolean, note: string) => Promise<SettingsResult>;
  onExecute: (id: string) => Promise<SettingsResult>;
  onCancel: (id: string) => Promise<SettingsResult>;
}) {
  const router = useRouter();
  const [message, setMessage] = React.useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = React.useTransition();
  const [dest, setDest] = React.useState(openableUnits[0]?.id ?? "");
  const [position, setPosition] = React.useState("");
  const [note, setNote] = React.useState("");
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const [source, setSource] = React.useState<Record<string, string>>({});
  const [candidate, setCandidate] = React.useState<Record<string, string>>({});
  const [candidates, setCandidates] = React.useState<Record<string, Candidate[]>>({});

  const run = (job: () => Promise<SettingsResult>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await job();

      setMessage(r.ok ? { text: ok, error: false } : { text: r.error, error: true });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });

  const unit = openableUnits.find((u) => u.id === dest);
  const noteOf = (id: string) => notes[id] ?? "";

  return (
    <div className="space-y-6">
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
        Setiap langkah di bawah memerlukan persetujuan pihak berwenang. Bila belum ada persetujuan, permintaannya diajukan otomatis; lihat dan putuskan di{" "}
        <Link href={approvalsHref} className="font-medium text-blue-700 hover:underline">Persetujuan Administrasi</Link>, lalu ulangi langkahnya dalam 30 menit.
      </p>

      {message && (isAwaitingApproval(message.text) ? <AwaitingNotice text={message.text} /> : <p role={message.error ? "alert" : "status"} data-form-error={message.error || undefined} className={`rounded-lg px-3 py-2 text-sm ${message.error ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>)}

      {openableUnits.length > 0 && (
        <CollapsibleSection id="tr-open" title="Ajukan kebutuhan personel" hint={<>Unit yang kekurangan orang mengajukan kebutuhan ke Super Admin Grup, atas persetujuan pihak berwenang.</>}>
          <form
            className="grid gap-2 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!dest || !position) return setMessage({ text: "Pilih unit tujuan dan jabatan yang dibutuhkan.", error: true });
              run(() => onOpen(dest, position, note), "Kebutuhan dicatat.", () => { setNote(""); setPosition(""); });
            }}
          >
            <div>
              <label htmlFor="tr-dest" className="mb-1 block text-xs font-medium text-slate-600">Unit tujuan</label>
              <select id="tr-dest" className={field} value={dest} onChange={(e) => { setDest(e.target.value); setPosition(""); }}>
                {openableUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="tr-pos" className="mb-1 block text-xs font-medium text-slate-600">Jabatan yang dibutuhkan</label>
              <select id="tr-pos" className={field} value={position} onChange={(e) => setPosition(e.target.value)}>
                <option value="">Pilih jabatan…</option>
                {(unit?.positions ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="tr-note" className="mb-1 block text-xs font-medium text-slate-600">Alasan kebutuhan (5–300 karakter)</label>
              <input id="tr-note" className={field} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <div className="sm:col-span-2"><button type="submit" disabled={pending} className={button}>Ajukan kebutuhan</button></div>
          </form>
        </CollapsibleSection>
      )}

      <CollapsibleSection id="tr-list" title="Permintaan perpindahan">
        {transfers.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada permintaan perpindahan personel.</p>
        ) : (
          <ul className="space-y-3">
            {transfers.map((t) => (
              <li key={t.id} className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-800">{t.positionName} untuk {t.destName}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS[t.status].tone}`}>{STATUS[t.status].label}</span>
                  <span className="text-xs text-slate-400">{when(t.createdAt)}</span>
                </p>
                <p className="text-xs text-slate-600">Diajukan {t.requesterName}: {t.needNote}</p>
                {t.userName && <p className="text-xs text-slate-600">Calon: <span className="font-medium">{t.userName}</span> dari {t.sourceName}{t.nominateNote ? ` — ${t.nominateNote}` : ""}</p>}
                {t.sourceNote && <p className="text-xs text-slate-600">Keputusan unit sumber{t.sourceDeciderName ? ` (${t.sourceDeciderName})` : ""}: {t.sourceNote}</p>}

                {t.canNominate && (
                  <div className="grid gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-3">
                    <div>
                      <label htmlFor={`src-${t.id}`} className="mb-1 block text-xs font-medium text-slate-600">Unit sumber</label>
                      <select
                        id={`src-${t.id}`}
                        className={field}
                        value={source[t.id] ?? ""}
                        onChange={async (e) => {
                          const id = e.target.value;

                          setSource({ ...source, [t.id]: id });
                          setCandidate({ ...candidate, [t.id]: "" });
                          if (id) setCandidates({ ...candidates, [t.id]: await loadCandidates(id) });
                        }}
                      >
                        <option value="">Pilih unit…</option>
                        {sourceUnits.filter((u) => u.name !== t.destName).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`cand-${t.id}`} className="mb-1 block text-xs font-medium text-slate-600">Calon</label>
                      <select id={`cand-${t.id}`} className={field} value={candidate[t.id] ?? ""} onChange={(e) => setCandidate({ ...candidate, [t.id]: e.target.value })}>
                        <option value="">Pilih calon…</option>
                        {matching(candidates[t.id], t.positionName).map((c) => <option key={c.id} value={c.id}>{c.name} — {c.label}</option>)}
                      </select>
                      {source[t.id] && candidates[t.id] && matching(candidates[t.id], t.positionName).length === 0 && (
                        <p role="note" className="mt-1 text-xs text-amber-800">Unit itu tidak punya personel berjabatan {t.positionName}. Pilih unit sumber lain.</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor={`nn-${t.id}`} className="mb-1 block text-xs font-medium text-slate-600">Catatan untuk unit sumber</label>
                      <input id={`nn-${t.id}`} className={field} maxLength={300} value={noteOf(t.id)} onChange={(e) => setNotes({ ...notes, [t.id]: e.target.value })} />
                    </div>
                    <div className="sm:col-span-3">
                      <button type="button" disabled={pending || !(source[t.id] && candidate[t.id])} className={button} onClick={() => run(() => onNominate(t.id, candidate[t.id], source[t.id], noteOf(t.id)), "Calon diajukan ke unit sumber.", () => setNotes({ ...notes, [t.id]: "" }))}>Ajukan calon ke unit sumber</button>
                    </div>
                  </div>
                )}

                {t.canDecideSource && (
                  <div className="space-y-2 rounded-lg bg-slate-50 p-2">
                    <div>
                      <label htmlFor={`dn-${t.id}`} className="mb-1 block text-xs font-medium text-slate-600">Catatan keputusan (5–300 karakter)</label>
                      <input id={`dn-${t.id}`} className={field} maxLength={300} value={noteOf(t.id)} onChange={(e) => setNotes({ ...notes, [t.id]: e.target.value })} />
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={pending} className={button} onClick={() => run(() => onDecide(t.id, true, noteOf(t.id)), "Pelepasan disetujui.", () => setNotes({ ...notes, [t.id]: "" }))}>Setujui pelepasan</button>
                      <button type="button" disabled={pending} className={`${small} btn-danger`} onClick={() => run(() => onDecide(t.id, false, noteOf(t.id)), "Pelepasan ditolak.", () => setNotes({ ...notes, [t.id]: "" }))}>Tolak</button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {t.canExecute && <button type="button" disabled={pending} className={button} onClick={() => run(() => onExecute(t.id), "Perpindahan dilaksanakan.")}>Laksanakan perpindahan</button>}
                  {t.canCancel && <button type="button" disabled={pending} className={`${small} btn-danger`} onClick={() => run(() => onCancel(t.id), "Permintaan dibatalkan.")}>Batalkan</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CollapsibleSection>
    </div>
  );
}
