"use client";

import * as React from "react";
import { BookOpen, MessageCircleQuestion, Search } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { GuideSection } from "@/lib/help/guide";

import { askHelpAction, type HelpState } from "./actions";

const initial: HelpState = {};

/** `compact` = dipakai di panel mengambang: tanpa judul halaman, panduan lebih dulu. `openId` = bagian yang langsung terbuka. */
export function HelpView({ sections, assistant, compact = false, openId }: { sections: GuideSection[]; assistant: boolean; compact?: boolean; openId?: string }) {
  const questionId = React.useId();
  const [state, action, pending] = React.useActionState(askHelpAction, initial);
  const [query, setQuery] = React.useState("");
  const keyword = query.trim().toLowerCase();
  const matches = sections.filter((s) => !keyword || `${s.title} ${s.keywords} ${s.body}`.toLowerCase().includes(keyword));
  // Bagian yang sesuai halaman diletakkan paling atas di panel.
  const shown = openId && !keyword ? [...matches].sort((a, b) => Number(b.id === openId) - Number(a.id === openId)) : matches;

  return (
    <div className={compact ? "flex flex-col-reverse gap-3" : "mx-auto max-w-3xl space-y-6"}>
      {!compact && (
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Bantuan</h1>
          <p className="text-sm text-muted-foreground">Cara memakai YP-MMS, sesuai peran Anda.</p>
        </div>
      )}

      {assistant && (
        <Card className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="flex items-center gap-2 text-base"><MessageCircleQuestion className="size-4" />Tanya cara pakai</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 p-5">
            <form action={action} className="space-y-3">
              <label htmlFor={questionId} className="text-sm font-medium text-slate-700">Pertanyaan Anda</label>
              <textarea id={questionId} name="question" rows={2} maxLength={400} required defaultValue={state.question} placeholder="Contoh: bagaimana cara membuat rapat rahasia?" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">Dijawab AI dari panduan, bisa keliru. Jangan menulis isi rapat atau data rahasia.</p>
                <button type="submit" disabled={pending} data-busy-label="Tanya" className="h-9 rounded-lg px-5 text-sm font-medium btn-primary">Tanya</button>
              </div>
            </form>
            <div aria-live="polite">
              {state.answer && <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-sm whitespace-pre-wrap text-slate-800">{state.answer}</p>}
              {state.error && <p role="alert" data-form-error className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{state.error}</p>}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="border-card-edge shadow-sm">
        <CardHeader className="border-b bg-card-header">
          <CardTitle className="flex items-center gap-2 text-base"><BookOpen className="size-4" />Panduan</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-5">
          <div className="relative">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500" />
            <Input aria-label="Cari di panduan" placeholder="Cari di panduan…" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
          </div>
          {shown.length === 0 && <p className="text-sm text-muted-foreground">Tidak ada bagian yang cocok.</p>}
          {shown.map((s) => (
            <details key={s.id} open={!!keyword || s.id === openId} className="rounded-lg border border-slate-200 px-3 py-2">
              <summary className="cursor-pointer text-sm font-semibold text-slate-800">{s.title}</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
                {s.body.split("\n").map((line, i) => <li key={i}>{line.replace(/^- /, "")}</li>)}
              </ul>
            </details>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
