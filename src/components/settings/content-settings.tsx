"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import type { SettingsResult } from "@/components/settings/workflow-settings";
import { AwaitingNotice } from "@/components/feedback/awaiting-notice";
import { isAwaitingApproval } from "@/lib/approval-pending";

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-primary";

const limitsForm = z.object({
  maxMb: z.number({ error: "Isi ukuran dalam MB." }).int("Gunakan bilangan bulat.").min(1, "Minimal 1 MB.").max(50, "Maksimal 50 MB."),
  types: z.string().trim().min(1, "Isi minimal satu jenis berkas."),
});
type LimitsForm = z.infer<typeof limitsForm>;

export type TemplateRow = { id: string; code: string; name: string; hint: string; outline: string };

/** Pengaturan isi (Super Admin): batas lampiran dan template notulen per jenis rapat. Diaudit oleh fungsi basis data. */
export function ContentSettings({ maxMb, allowed, templates, onSaveLimits, onSaveTemplate }: {
  maxMb: number;
  allowed: string[];
  templates: TemplateRow[];
  onSaveLimits: (maxMb: number, types: string[]) => Promise<SettingsResult>;
  onSaveTemplate: (typeId: string, hint: string, outline: string) => Promise<SettingsResult>;
}) {
  const [message, setMessage] = React.useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = React.useTransition();
  const limits = useForm<LimitsForm>({ resolver: zodResolver(limitsForm), defaultValues: { maxMb, types: allowed.join(", ") } });
  const [drafts, setDrafts] = React.useState(() => Object.fromEntries(templates.map((t) => [t.id, { hint: t.hint, outline: t.outline }])));

  // Jenis rapat baru (ditambahkan setelah halaman dimuat) belum punya draf: pakai nilai dari server.
  const draftOf = (t: { id: string; hint: string; outline: string }) => drafts[t.id] ?? { hint: t.hint, outline: t.outline };

  const run = (job: () => Promise<SettingsResult>, ok: string) => start(async () => { const r = await job(); setMessage(r.ok ? { text: ok, error: false } : { text: r.error, error: true }); });

  return (
    <section aria-label="Pengaturan lampiran dan template notulen" className="space-y-6 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <h2 className="text-lg font-semibold text-slate-800">Lampiran</h2>
        <p className="mb-3 text-xs text-slate-500">Batas ukuran dan jenis berkas yang boleh dilampirkan pada notulen dan bukti tugas. Jenis berbahaya (mis. exe, html, svg) selalu ditolak.</p>
        <form noValidate onSubmit={limits.handleSubmit((v) => run(() => onSaveLimits(v.maxMb, v.types.split(/[,\s]+/).filter(Boolean)), "Batas lampiran tersimpan."))} className="grid gap-3 sm:grid-cols-[8rem_1fr_auto] sm:items-start">
          <label className="text-xs font-medium text-slate-600">Maksimum (MB)
            <input type="number" min={1} max={50} aria-invalid={!!limits.formState.errors.maxMb} {...limits.register("maxMb", { valueAsNumber: true })} className={`${field} mt-1`} />
            {limits.formState.errors.maxMb && <span role="alert" className="mt-1 block text-red-700">{limits.formState.errors.maxMb.message}</span>}
          </label>
          <label className="text-xs font-medium text-slate-600">Jenis berkas (pisahkan dengan koma)
            <input aria-invalid={!!limits.formState.errors.types} {...limits.register("types")} className={`${field} mt-1`} />
            {limits.formState.errors.types && <span role="alert" className="mt-1 block text-red-700">{limits.formState.errors.types.message}</span>}
          </label>
          <button type="submit" className={`${button} sm:mt-5`} disabled={pending}>Simpan batas</button>
        </form>
      </div>

      <div>
        <h2 className="text-lg font-semibold text-slate-800">Template notulen per jenis rapat</h2>
        <p className="mb-3 text-xs text-slate-500">Kerangka awal diisikan ke pembahasan tiap agenda pada notulen yang belum pernah disimpan, dan petunjuk tampil di editor. Tidak menambah syarat wajib dan tidak menimpa isi yang sudah ada.</p>
        <div className="space-y-4">
          {templates.map((t) => { const d = draftOf(t); return (
            <div key={t.id} className="space-y-2 rounded-lg border border-slate-200 p-3">
              <p className="text-sm font-medium text-slate-800">{t.name}</p>
              <label className="block text-xs font-medium text-slate-600">Petunjuk<textarea rows={2} maxLength={400} value={d.hint} onChange={(e) => setDrafts({ ...drafts, [t.id]: { ...d, hint: e.target.value } })} className={`${field} mt-1`} /></label>
              <label className="block text-xs font-medium text-slate-600">Kerangka pembahasan<textarea rows={4} maxLength={600} value={d.outline} onChange={(e) => setDrafts({ ...drafts, [t.id]: { ...d, outline: e.target.value } })} className={`${field} mt-1 font-mono text-xs`} /></label>
              <button type="button" className={button} disabled={pending} onClick={() => run(() => onSaveTemplate(t.id, d.hint, d.outline), `Template ${t.name} tersimpan.`)}>Simpan template</button>
            </div>
          ); })}
        </div>
      </div>
      {message && (isAwaitingApproval(message.text) ? <AwaitingNotice text={message.text} /> : <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-red-700" : "text-emerald-700"}`}>{message.text}</p>)}
    </section>
  );
}
