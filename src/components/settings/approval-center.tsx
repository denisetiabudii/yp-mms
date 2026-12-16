"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { useToast } from "@/components/feedback/toast-provider";
import type { SettingsResult } from "@/components/settings/workflow-settings";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { APPROVAL_ACTIONS, type ApprovalTarget, type DelegateCandidate, type MyApproval, type PendingApproval } from "@/lib/admin-approval";

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-primary";
const small = "inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium";

const STATUS_LABEL: Record<string, string> = { menunggu: "Menunggu keputusan", disetujui: "Disetujui", ditolak: "Ditolak", dipakai: "Sudah dipakai", kedaluwarsa: "Kedaluwarsa" };

const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" });

/**
 * Persetujuan tindakan terhadap Super Admin. Pemohon (Super Admin) mengajukan permintaan beralasan; penyetuju (CEO, atau Super Admin Grup lain bila tidak ada CEO
 * aktif) memutuskan dengan memasukkan KATA SANDINYA SENDIRI. Persetujuan berlaku 30 menit, sekali pakai. Dipakai Produksi dan Demo.
 */
export function ApprovalCenter({ canRequest, showMine = canRequest, canDecide, targets, pending, mine, delegates, onRequest, onDecide, onDelegate, demo = false }: {
  canRequest: boolean;
  /** Pengusul unit juga melihat "Permintaan saya" walau tidak memakai formulir Super Admin. */
  showMine?: boolean;
  canDecide: boolean;
  targets: ApprovalTarget[];
  pending: PendingApproval[];
  mine: MyApproval[];
  /** Hanya untuk CEO: calon wakil penyetuju. Kosong/undefined = bagian disembunyikan. */
  delegates?: DelegateCandidate[];
  onRequest: (action: string, targetId: string, reason: string) => Promise<SettingsResult>;
  onDecide: (id: string, approve: boolean, password: string, note?: string) => Promise<SettingsResult>;
  onDelegate?: (userId: string, on: boolean) => Promise<SettingsResult>;
  demo?: boolean;
}) {
  const router = useRouter();
  const [action, setAction] = React.useState<string>(APPROVAL_ACTIONS[0].value);
  const [target, setTarget] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [passwords, setPasswords] = React.useState<Record<string, string>>({});
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const toast = useToast();
  const [status, setStatus] = React.useState("");
  const [pendingState, start] = React.useTransition();

  const run = (job: () => Promise<SettingsResult>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await job();

      // Kartu permintaan hilang dari daftar setelah diputuskan, jadi hasilnya ditampilkan sebagai umpan balik layar, bukan banner di atas halaman.
      if (r.ok) toast.success(ok);
      else toast.error(r.error);
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });

  return (
    <div className="space-y-6">
      {canDecide && (
        <section aria-labelledby="appr-pending" className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <h2 id="appr-pending" className="text-lg font-semibold text-slate-800">Menunggu keputusan Anda</h2>
            <p className="text-xs text-slate-600">
              Setujui atau tolak dengan memasukkan <strong>kata sandi Anda sendiri</strong>. Jangan berikan kata sandi kepada orang lain. Persetujuan berlaku 30 menit dan hanya sekali pakai.
              {demo && " (Demo: kata sandi apa pun diterima; di Produksi diverifikasi ke akun Anda.)"}
            </p>
          </div>
          {pending.length === 0 ? (
            <p className="text-sm text-slate-500">Tidak ada permintaan yang menunggu.</p>
          ) : (
            <ul className="space-y-3">
              {pending.map((p) => (
                <li key={p.id} className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm">
                  <p><span className="font-medium">{p.requesterName}</span> mengajukan: <span className="font-medium">{p.summary || `${p.actionLabel} ${p.targetName}`}</span></p>
                  <p className="text-xs text-slate-600">Alasan: {p.reason} · diajukan {when(p.createdAt)}</p>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-48 flex-1">
                      <label htmlFor={`pw-${p.id}`} className="mb-1 block text-xs font-medium text-slate-600">Kata sandi Anda</label>
                      <input id={`pw-${p.id}`} type="password" autoComplete="current-password" className={field} value={passwords[p.id] ?? ""} onChange={(e) => setPasswords({ ...passwords, [p.id]: e.target.value })} />
                    </div>
                    <button type="button" disabled={pendingState || !(passwords[p.id] ?? "")} className={button} onClick={() => run(() => onDecide(p.id, true, passwords[p.id] ?? ""), `Permintaan disetujui: ${p.summary || `${p.actionLabel} ${p.targetName}`}. ${p.requesterName} dapat melakukannya dalam 30 menit.`, () => setPasswords({ ...passwords, [p.id]: "" }))}>Setujui</button>
                    <button type="button" disabled={pendingState || !(passwords[p.id] ?? "") || (notes[p.id] ?? "").trim().length < 5} className={`${small} btn-danger`} onClick={() => run(() => onDecide(p.id, false, passwords[p.id] ?? "", notes[p.id] ?? ""), `Permintaan ditolak: ${p.summary || `${p.actionLabel} ${p.targetName}`}.`, () => setPasswords({ ...passwords, [p.id]: "" }))}>Tolak</button>
                    <div className="w-full">
                      <label htmlFor={`note-${p.id}`} className="mb-1 block text-xs font-medium text-slate-600">Alasan penolakan <span className="font-normal">(wajib bila menolak)</span></label>
                      <textarea id={`note-${p.id}`} rows={2} maxLength={1000} className={`${field} py-2`} value={notes[p.id] ?? ""} onChange={(e) => setNotes({ ...notes, [p.id]: e.target.value })} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {delegates && onDelegate && (
        <CollapsibleSection id="appr-delegates" title="Wakil CEO" count={delegates.filter((d) => d.isDelegate).length} hint="Jika Anda sedang sibuk atau tidak online, wakil yang Anda tunjuk dapat menyetujui atau menolak permintaan atas nama CEO.">
          {delegates.length === 0 ? (
            <p className="text-sm text-slate-500">Belum ada akun CEO atau Direktur/Mudir lain yang dapat ditunjuk.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {delegates.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                  <span className="font-medium text-slate-800">{d.name}</span>
                  <span className="text-xs text-slate-500">{d.roleLabel}</span>
                  <button type="button" disabled={pendingState} className={`${small} ml-auto ${d.isDelegate ? "btn-danger" : "btn-info"}`} onClick={() => run(() => onDelegate(d.id, !d.isDelegate), d.isDelegate ? "Wakil dicabut." : "Wakil ditunjuk.")}>{d.isDelegate ? "Cabut wakil" : "Tunjuk wakil"}</button>
                </li>
              ))}
            </ul>
          )}
        </CollapsibleSection>
      )}

      {canRequest && (
        <CollapsibleSection id="appr-request" title="Ajukan persetujuan" hint="Mencabut, menonaktifkan, menghapus, atau mengubah cakupan seorang Super Admin tidak dapat dilakukan sepihak. Ajukan di sini; setelah CEO menyetujui, lakukan tindakannya dalam 30 menit.">
          <form
            className="grid gap-2 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!target) return toast.error("Pilih akun Super Admin yang menjadi sasaran.");
              run(() => onRequest(action, target, reason), "Permintaan diajukan. CEO diberi tahu.", () => setReason(""));
            }}
          >
            <div>
              <label htmlFor="appr-action" className="mb-1 block text-xs font-medium text-slate-600">Tindakan</label>
              <select id="appr-action" className={field} value={action} onChange={(e) => setAction(e.target.value)}>
                {APPROVAL_ACTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="appr-target" className="mb-1 block text-xs font-medium text-slate-600">Akun Super Admin sasaran</label>
              <select id="appr-target" className={field} value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">Pilih akun…</option>
                {targets.map((t) => <option key={t.id} value={t.id}>{t.name} — {t.scope}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="appr-reason" className="mb-1 block text-xs font-medium text-slate-600">Alasan (5–300 karakter)</label>
              <input id="appr-reason" className={field} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" disabled={pendingState} className={button}>Ajukan</button>
            </div>
          </form>
        </CollapsibleSection>
      )}

      {showMine && (
        <CollapsibleSection id="appr-mine" title="Permintaan saya" count={mine.length}>
          {mine.length > 0 && (
            <select aria-label="Saring menurut status" className={field} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Semua status</option>
              {Object.entries(STATUS_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          )}
          {mine.length === 0 ? (
            <p className="text-sm text-slate-500">Belum ada permintaan.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {mine.filter((m) => !status || m.status === status).map((m) => (
                <li key={m.id} className="space-y-0.5 px-3 py-2 text-sm">
                  <p><span className="font-medium">{m.summary || `${m.actionLabel} ${m.targetName}`}</span> · <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{STATUS_LABEL[m.status] ?? m.status}</span></p>
                  <p className="text-xs text-slate-600">
                    {m.reason} · diajukan {when(m.createdAt)}
                    {m.approverName && ` · diputuskan oleh ${m.approverName}`}
                    {m.status === "disetujui" && m.expiresAt && ` · berlaku sampai ${when(m.expiresAt)}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CollapsibleSection>
      )}
    </div>
  );
}
