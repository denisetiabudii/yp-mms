"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { useToast } from "@/components/feedback/toast-provider";
import type { SettingsResult } from "@/components/settings/workflow-settings";

const button = "inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium disabled:opacity-60";

/** Tombol keputusan (CEO) atau pelaksanaan (Super Admin) pada halaman rincian. Kewenangan tetap diperiksa database. */
export function ApprovalDecision({ id, summary, canDecide, canExecute, onDecide, onExecute }: {
  id: string;
  summary: string;
  canDecide: boolean;
  canExecute: boolean;
  onDecide: (id: string, approve: boolean, password: string) => Promise<SettingsResult>;
  onExecute: (id: string) => Promise<SettingsResult>;
}) {
  const router = useRouter();
  const toast = useToast();
  const [password, setPassword] = React.useState("");
  const [busy, start] = React.useTransition();

  const run = (job: () => Promise<SettingsResult>, ok: string) =>
    start(async () => {
      const r = await job();

      if (!r.ok) return void toast.error(r.error);
      toast.success(ok);
      setPassword("");
      router.refresh();
    });

  if (!canDecide && !canExecute) return null;

  return (
    <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-5">
      {canDecide ? (
        <>
          <label htmlFor="decide-password" className="block text-sm font-medium text-slate-700">Masukkan kata sandi Anda sendiri untuk memutuskan</label>
          <input id="decide-password" type="password" autoComplete="current-password" className="w-full max-w-sm rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" disabled={busy || !password} className={`${button} btn-primary`} onClick={() => run(() => onDecide(id, true, password), `Disetujui: ${summary}.`)}>Setujui</button>
            <button type="button" disabled={busy || !password} className={`${button} btn-danger`} onClick={() => run(() => onDecide(id, false, password), `Ditolak: ${summary}.`)}>Tolak</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-slate-700">CEO sudah menyetujui usulan ini. Tekan tombol di bawah untuk menjalankannya.</p>
          <button type="button" disabled={busy} className={`${button} btn-primary`} onClick={() => run(() => onExecute(id), `Dilaksanakan: ${summary}.`)}>{busy ? "Melaksanakan…" : "Laksanakan sekarang"}</button>
        </>
      )}
    </section>
  );
}
