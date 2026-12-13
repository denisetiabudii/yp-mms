"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import type { SettingsResult } from "@/components/settings/workflow-settings";
import { AwaitingNotice } from "@/components/feedback/awaiting-notice";
import { isAwaitingApproval } from "@/lib/approval-pending";

const field = "w-28 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-primary";

/**
 * Batas umur sesi masuk (keamanan): sesudah sekian jam sejak masuk, semua permintaan ditolak dan pengguna wajib masuk lagi, walaupun token
 * diperbarui otomatis. Hanya Super Admin; perubahan diaudit. Kata sandi dikelola Supabase Auth (hash bcrypt dengan salt) dan tidak pernah disimpan aplikasi.
 */
export function SessionSettings({ hours, onSave }: { hours: number; onSave: (hours: number) => Promise<SettingsResult> }) {
  const router = useRouter();
  const [value, setValue] = React.useState(String(hours));
  const [message, setMessage] = React.useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = React.useTransition();

  return (
    <section aria-labelledby="session-title" className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <h2 id="session-title" className="text-lg font-semibold text-slate-800">Keamanan Sesi Masuk</h2>
        <p className="text-xs text-slate-600">
          Setelah batas jam ini sejak masuk, pengguna wajib masuk lagi. Berlaku untuk semua akun dan langsung efektif. Kata sandi tersimpan sebagai hash bcrypt
          dengan salt acak di Supabase Auth; aplikasi tidak pernah menyimpan atau mencatat kata sandi.
        </p>
      </div>

      {message && (isAwaitingApproval(message.text) ? <AwaitingNotice text={message.text} /> : <p role={message.error ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-sm ${message.error ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>)}

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();

          const n = Number(value);

          if (!Number.isInteger(n) || n < 1 || n > 72) return setMessage({ text: "Batas sesi harus bilangan bulat 1–72 jam.", error: true });

          start(async () => {
            const r = await onSave(n);

            setMessage(r.ok ? { text: `Batas sesi diubah menjadi ${n} jam.`, error: false } : { text: r.error, error: true });
            if (r.ok) router.refresh();
          });
        }}
      >
        <div>
          <label htmlFor="session-hours" className="mb-1 block text-xs font-medium text-slate-600">Batas umur sesi (jam)</label>
          <input id="session-hours" type="number" min={1} max={72} inputMode="numeric" className={field} value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        <button type="submit" disabled={pending} className={button}>Simpan</button>
      </form>
    </section>
  );
}
