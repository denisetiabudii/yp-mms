"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import Link from "@/components/app-link";
import { useToast } from "@/components/feedback/toast-provider";
import type { SettingsResult } from "@/components/settings/workflow-settings";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import type { PendingApproval } from "@/lib/admin-approval";

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60";
const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" });

/**
 * Permintaan yang menunggu keputusan: dikelompokkan menurut tindakan (bisa diciutkan), disaring menurut tindakan atau unit, dipilih beberapa lalu
 * diputuskan sekaligus dengan satu kali kata sandi. Setiap baris membuka halaman rinciannya.
 */
export function ApprovalInbox({ pending, onDecide }: { pending: PendingApproval[]; onDecide: (ids: string[], approve: boolean, password: string, note?: string) => Promise<SettingsResult> }) {
  const router = useRouter();
  const toast = useToast();
  const [action, setAction] = React.useState("");
  const [unit, setUnit] = React.useState("");
  const [chosen, setChosen] = React.useState<string[]>([]);
  const [password, setPassword] = React.useState("");
  const [note, setNote] = React.useState("");
  const [busy, start] = React.useTransition();

  const actions = [...new Set(pending.map((p) => p.actionLabel))].sort((a, b) => a.localeCompare(b, "id"));
  const units = [...new Set(pending.map((p) => p.unitNames ?? ""))].filter(Boolean).sort((a, b) => a.localeCompare(b, "id"));
  const shown = pending.filter((p) => (!action || p.actionLabel === action) && (!unit || p.unitNames === unit));
  const selected = chosen.filter((id) => shown.some((p) => p.id === id));
  const toggle = (ids: string[], on: boolean) => setChosen((cur) => (on ? [...new Set([...cur, ...ids])] : cur.filter((x) => !ids.includes(x))));

  const decide = (approve: boolean) =>
    start(async () => {
      const r = await onDecide(selected, approve, password, approve ? undefined : note);

      if (!r.ok) return void toast.error(r.error);
      toast.success(`${selected.length} permintaan ${approve ? "disetujui" : "ditolak"}.`);
      setChosen([]);
      setPassword("");
      setNote("");
      router.refresh();
    });

  return (
    <CollapsibleSection id="appr-pending" title="Menunggu keputusan Anda" count={pending.length} open hint={<>Centang yang ingin diputuskan, lalu masukkan <strong>kata sandi Anda sendiri</strong>. Klik judulnya untuk melihat rinciannya.</>}>
      {pending.length === 0 ? (
        <p className="text-sm text-slate-500">Tidak ada permintaan yang menunggu.</p>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <select aria-label="Saring menurut tindakan" className={field} value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="">Semua tindakan</option>
              {actions.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <select aria-label="Saring menurut unit" className={field} value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="">Semua unit</option>
              {units.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>

          {actions.filter((a) => shown.some((p) => p.actionLabel === a)).map((a) => {
            const rows = shown.filter((p) => p.actionLabel === a);
            const ids = rows.map((p) => p.id);

            return (
              <details key={a} open className="rounded-lg border border-slate-200">
                <summary className="flex cursor-pointer items-center gap-2 rounded-t-lg bg-slate-100 px-3 py-2 text-sm font-bold text-slate-900">
                  <span className="flex-1">{a}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{rows.length}</span>
                </summary>
                <div className="border-t border-slate-100">
                  <label className="flex items-center gap-2 px-3 py-2 text-xs text-slate-600">
                    <input type="checkbox" checked={ids.every((id) => chosen.includes(id))} onChange={(e) => toggle(ids, e.target.checked)} />
                    Pilih semua pada kelompok ini
                  </label>
                  <ul className="divide-y divide-slate-100">
                    {rows.map((p) => (
                      <li key={p.id} className="flex items-start gap-3 px-3 py-2 text-sm">
                        <input type="checkbox" aria-label={`Pilih ${p.summary}`} className="mt-1" checked={chosen.includes(p.id)} onChange={(e) => toggle([p.id], e.target.checked)} />
                        <Link href={`/persetujuan-admin/${p.id}`} className="min-w-0 flex-1 rounded hover:underline">
                          <span className="block break-words font-medium text-slate-900">{p.summary || `${p.actionLabel} ${p.targetName}`}</span>
                          <span className="block text-xs text-slate-600">{p.unitNames ? `${p.unitNames} · ` : ""}{p.fromUnit ? "Usulan unit dari " : "Diajukan "}{p.requesterName} · {when(p.createdAt)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            );
          })}
          {shown.length === 0 && <p className="text-sm text-slate-500">Tidak ada yang sesuai saringan.</p>}

          <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
            <div className="min-w-48 flex-1">
              <label htmlFor="appr-password" className="mb-1 block text-xs font-medium text-slate-600">Kata sandi Anda ({selected.length} dipilih)</label>
              <input id="appr-password" type="password" autoComplete="current-password" className={field} value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <button type="button" disabled={busy || !password || selected.length === 0} className={`${button} btn-primary`} onClick={() => decide(true)}>Setujui terpilih</button>
            <div className="w-full">
              <label htmlFor="appr-note" className="mb-1 block text-xs font-medium text-slate-600">Alasan penolakan <span className="font-normal">(wajib bila menolak; pemohon akan membacanya)</span></label>
              <textarea id="appr-note" rows={2} maxLength={1000} className={`${field} py-2`} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <button type="button" disabled={busy || !password || selected.length === 0 || note.trim().length < 5} title={note.trim().length < 5 ? "Isi alasan penolakan dulu" : undefined} className={`${button} btn-danger`} onClick={() => decide(false)}>Tolak terpilih</button>
          </div>
        </>
      )}
    </CollapsibleSection>
  );
}
