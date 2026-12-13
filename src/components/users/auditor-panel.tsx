"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ScrollText } from "lucide-react";
import { AwaitingNotice } from "@/components/feedback/awaiting-notice";
import { isAwaitingApproval } from "@/lib/approval-pending";

type Person = { id: string; name: string };
type SetResult = { ok: true } | { ok: false; error: string };

/**
 * Penugasan Auditor (PRD §13): Super Admin memilih pengguna yang boleh membaca dan mengekspor Audit Log (hanya baca).
 * Role kerja pengguna tidak berubah; pemberian dan pencabutan tercatat di Audit Log.
 */
export function AuditorPanel({ auditors, candidates, onSet }: { auditors: readonly Person[]; candidates: readonly Person[]; onSet: (userId: string, on: boolean) => Promise<SetResult> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const run = (userId: string, on: boolean, done: string) =>
    start(async () => {
      const result = await onSet(userId, on);

      setMessage(result.ok ? { ok: true, text: done } : { ok: false, text: result.error });
      if (result.ok) {
        setChosen("");
        router.refresh();
      }
    });

  const available = candidates.filter((c) => !auditors.some((a) => a.id === c.id));

  return (
    <section aria-labelledby="auditor-title" className="mx-auto mt-6 max-w-7xl rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-start gap-3">
        <ScrollText className="mt-0.5 size-5 text-slate-600" aria-hidden />
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h2 id="auditor-title" className="text-base font-semibold">Penugasan Auditor</h2>
            <p className="text-sm text-slate-600">
              Auditor dapat membaca dan mengekspor Audit Log (hanya baca), tanpa hak administrasi lain. Role kerjanya tidak berubah.
            </p>
          </div>
          {auditors.length === 0 ? (
            <p className="text-sm text-slate-600">Belum ada Auditor.</p>
          ) : (
            <ul className="space-y-1">
              {auditors.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-1.5 text-sm">
                  <span>{a.name}</span>
                  <button type="button" disabled={pending} aria-label={`Cabut penugasan Auditor ${a.name}`} className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium btn-danger disabled:opacity-60" onClick={() => run(a.id, false, `Penugasan Auditor ${a.name} dicabut.`)}>
                    Cabut
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <select aria-label="Pengguna yang ditugaskan sebagai Auditor" className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={chosen} disabled={pending} onChange={(e) => setChosen(e.target.value)}>
              <option value="">Pilih pengguna…</option>
              {available.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <button type="button" disabled={pending || !chosen} className="inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium btn-create disabled:opacity-60" onClick={() => run(chosen, true, "Penugasan Auditor diberikan.")}>
              Tugaskan sebagai Auditor
            </button>
          </div>
          {message && (
            isAwaitingApproval(message.text) ? <AwaitingNotice text={message.text} /> : <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-emerald-700" : "text-red-700"}`}>{message.text}</p>
          )}
        </div>
      </div>
    </section>
  );
}
