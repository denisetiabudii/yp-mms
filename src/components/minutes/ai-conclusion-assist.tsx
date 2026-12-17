"use client";

import * as React from "react";
import { Sparkles } from "lucide-react";

import { draftConclusionAction } from "@/app/(dashboard)/minutes/actions";

/** Asisten AI (FR-020): usulan kesimpulan dari draf yang tersimpan. Hanya usulan; notulis menyalin dan menyunting sendiri. */
export function AiConclusionAssist({ meetingId }: { meetingId: string }) {
  const [pending, start] = React.useTransition();
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState("");
  const [copied, setCopied] = React.useState(false);

  return (
    <section aria-labelledby="ai-title" className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="ai-title" className="flex items-center gap-1.5 text-base font-semibold"><Sparkles className="size-4 text-violet-600" aria-hidden />Asisten AI: draf kesimpulan</h2>
          <p className="text-xs text-slate-600">Dibuat dari draf notulen yang sudah tersimpan. Hanya usulan: periksa, sunting, lalu salin ke kolom Kesimpulan.</p>
        </div>
        <button type="button" disabled={pending} className="inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium btn-primary disabled:opacity-60"
          onClick={() => start(async () => { setError(""); setCopied(false); const r = await draftConclusionAction(meetingId); if (r.ok) setText(r.text); else setError(r.error); })}>
          {pending ? "Menyusun…" : "Buat draf"}
        </button>
      </div>
      {error && <p role="alert" data-form-error className="text-sm text-red-700">{error}</p>}
      {text && (
        <div className="space-y-2">
          <label htmlFor="ai-draft" className="sr-only">Draf kesimpulan dari asisten AI</label>
          <textarea id="ai-draft" readOnly value={text} className="min-h-28 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm" />
          <button type="button" className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium btn-info" onClick={() => { void navigator.clipboard.writeText(text).then(() => setCopied(true)); }}>
            {copied ? "Tersalin" : "Salin teks"}
          </button>
        </div>
      )}
    </section>
  );
}
