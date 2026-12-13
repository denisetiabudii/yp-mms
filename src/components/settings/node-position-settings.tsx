"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import type { SettingsResult } from "@/components/settings/workflow-settings";
import { ROLE_LABELS, type AppRole } from "@/lib/auth/roles";
import { defaultPositionRole, POSITION_ROLES, type PositionRole } from "@/lib/node-positions";
import { AwaitingNotice } from "@/components/feedback/awaiting-notice";
import { isAwaitingApproval } from "@/lib/approval-pending";

export type NodeOption = { id: string; label: string; kind: string; isActive: boolean };
export type NodePositionView = { nodeId: string; positionId: string; role: PositionRole; held: number };
export type MismatchView = { userName: string; accountRole: AppRole; nodeName: string; positionName: string; positionRole: AppRole };

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-primary";
const small = "inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";

/**
 * Jabatan per node organisasi (Tahap A): tiap unit/departemen/divisi punya daftar jabatannya sendiri dan tiap jabatan memberi satu role
 * aplikasi. Penugasan hanya boleh memakai jabatan di node-nya, dengan role yang cocok dengan role akun. Dipakai Produksi dan Demo.
 */
export function NodePositionSettings({ nodes, positions, rows, mismatches, onSave, onRemove, onRealign }: {
  nodes: NodeOption[];
  positions: { id: string; name: string }[];
  rows: NodePositionView[];
  mismatches: MismatchView[];
  onSave: (nodeId: string, positionId: string, role: PositionRole) => Promise<SettingsResult>;
  onRemove: (nodeId: string, positionId: string) => Promise<SettingsResult>;
  /** Selaraskan role semua akun dengan jabatannya (hak akses berubah mengikuti jabatan). */
  onRealign: () => Promise<SettingsResult>;
}) {
  const router = useRouter();
  const [nodeId, setNodeId] = React.useState(nodes.find((n) => n.isActive)?.id ?? "");
  const [positionId, setPositionId] = React.useState("");
  const [role, setRole] = React.useState<PositionRole>("staff");
  const [message, setMessage] = React.useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = React.useTransition();
  const [confirmRealign, setConfirmRealign] = React.useState(false);

  const positionName = (id: string) => positions.find((p) => p.id === id)?.name ?? "—";
  const shown = rows.filter((r) => r.nodeId === nodeId).sort((a, b) => positionName(a.positionId).localeCompare(positionName(b.positionId), "id"));
  const available = positions.filter((p) => !shown.some((r) => r.positionId === p.id));

  const run = (job: () => Promise<SettingsResult>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await job();

      setMessage(r.ok ? { text: ok, error: false } : { text: r.error, error: true });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });

  const choose = (id: string) => {
    setPositionId(id);
    setRole(defaultPositionRole(positionName(id)) ?? role);
  };

  return (
    <section aria-labelledby="node-pos-title" className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <h2 id="node-pos-title" className="text-lg font-semibold text-slate-800">Jabatan per Unit</h2>
        <p className="text-xs text-slate-600">
          Setiap node (grup, unit, departemen, divisi) memiliki daftar jabatannya sendiri, dan tiap jabatan memberi satu hak akses (role).
          Saat menugaskan akun, hanya jabatan di node itu yang dapat dipilih, dan hak akses jabatan harus sesuai dengan role akun.
        </p>
      </div>

      {message && (isAwaitingApproval(message.text) ? <AwaitingNotice text={message.text} /> : <p role={message.error ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-sm ${message.error ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>)}

      <div>
        <label htmlFor="node-pos-node" className="mb-1 block text-xs font-medium text-slate-600">Unit / departemen / divisi</label>
        <select id="node-pos-node" className={field} value={nodeId} onChange={(e) => setNodeId(e.target.value)}>
          {nodes.map((n) => <option key={n.id} value={n.id}>{n.label}{n.isActive ? "" : " (nonaktif)"}</option>)}
        </select>
      </div>

      {shown.length === 0 ? (
        <p className="text-sm text-slate-500">Belum ada jabatan di node ini. Tambahkan di bawah.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {shown.map((r) => (
            <li key={r.positionId} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <span className="font-medium text-slate-800">{positionName(r.positionId)}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Hak akses: {ROLE_LABELS[r.role]}</span>
              <span className="text-xs text-slate-500">{r.held} akun</span>
              <button
                type="button"
                disabled={pending || r.held > 0}
                title={r.held > 0 ? "Masih dipegang akun; pindahkan penugasannya dulu." : undefined}
                className={`${small} ml-auto btn-danger`}
                onClick={() => run(() => onRemove(nodeId, r.positionId), "Jabatan dihapus dari node ini.")}
              >Hapus</button>
            </li>
          ))}
        </ul>
      )}

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!nodeId || !positionId) return setMessage({ text: "Pilih node dan jabatan lebih dulu.", error: true });
          run(() => onSave(nodeId, positionId, role), "Jabatan disimpan.", () => setPositionId(""));
        }}
      >
        <div className="min-w-44 flex-1">
          <label htmlFor="node-pos-position" className="mb-1 block text-xs font-medium text-slate-600">Jabatan</label>
          <select id="node-pos-position" className={field} value={positionId} onChange={(e) => choose(e.target.value)}>
            <option value="">Pilih jabatan…</option>
            {available.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className="min-w-44 flex-1">
          <label htmlFor="node-pos-role" className="mb-1 block text-xs font-medium text-slate-600">Hak akses jabatan</label>
          <select id="node-pos-role" className={field} value={role} onChange={(e) => setRole(e.target.value as PositionRole)}>
            {POSITION_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
        </div>
        <button type="submit" disabled={pending || !nodeId} className={button}>Tambah jabatan</button>
      </form>

      <div className="border-t border-slate-100 pt-3">
        <h3 className="text-sm font-semibold text-slate-700">Penugasan yang belum selaras</h3>
        {mismatches.length === 0 ? (
          <p className="mt-1 text-xs text-slate-500">Semua penugasan selaras: hak akses jabatan sesuai dengan role akun.</p>
        ) : (
          <>
            <p className="mt-1 text-xs text-slate-600">Hak akses akun mengikuti jabatannya. Akun berikut masih berrole lama yang berbeda dari hak akses jabatannya. Selaraskan sekarang (role akun berubah mengikuti jabatan), atau pindahkan penugasannya dari halaman Pengguna.</p>
            <ul className="mt-2 space-y-1 text-sm">
              {mismatches.map((m, i) => (
                <li key={`${m.userName}-${m.nodeName}-${m.positionName}-${i}`} className="rounded-lg bg-amber-50 px-3 py-1.5 text-amber-900">
                  <span className="font-medium">{m.userName}</span>: role {ROLE_LABELS[m.accountRole]}, tetapi memegang jabatan {m.positionName} di {m.nodeName} (hak akses {ROLE_LABELS[m.positionRole]}).
                </li>
              ))}
            </ul>
            {confirmRealign ? (
              <div role="alert" className="mt-3 space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                <p>Role {mismatches.length} akun di atas akan berubah mengikuti jabatannya, dan hak akses mereka ikut berubah (bisa bertambah atau berkurang). Sesi akun yang berubah diakhiri. Perubahan dicatat di audit log.</p>
                <div className="flex gap-2">
                  <button type="button" disabled={pending} className={button} onClick={() => run(onRealign, "Role akun diselaraskan dengan jabatannya.", () => setConfirmRealign(false))}>Ya, selaraskan</button>
                  <button type="button" disabled={pending} className={small} onClick={() => setConfirmRealign(false)}>Batal</button>
                </div>
              </div>
            ) : (
              <button type="button" disabled={pending} className={`${small} mt-3`} onClick={() => setConfirmRealign(true)}>Selaraskan role akun dengan jabatan…</button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
