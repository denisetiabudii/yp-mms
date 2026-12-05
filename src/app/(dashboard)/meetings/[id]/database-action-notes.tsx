"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { addActionNoteAction } from "@/app/(dashboard)/action-items/actions";
import { useMinuteLookup } from "@/components/auth/data-source";
import { useToast } from "@/components/feedback/toast-provider";

const small =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50";

/** Catatan tanpa penugasan (PRD 10), padanan panel yang sama di Mode Demo. Bukan tindak lanjut. */
export function DatabaseActionNotes({ meetingId, canNote, notes }: { meetingId: string; canNote: boolean; notes: { id: string; text: string; decisionId: string | null; author: string }[] }) {
  const router = useRouter();
  const toast = useToast();
  const decisions = useMinuteLookup()(meetingId)?.content.decisions ?? [];
  const [text, setText] = React.useState("");
  const [decision, setDecision] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  function add() {
    startTransition(async () => {
      const result = await addActionNoteAction(meetingId, decision || null, text);

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setText("");
      setDecision("");
      toast.success("Catatan berhasil dicatat.");
      router.refresh();
    });
  }

  return (
    <section aria-label="Catatan tanpa penugasan" className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-white p-4 print:hidden" aria-busy={pending}>
      <p className="text-sm font-semibold text-slate-800">Catatan tanpa penugasan ({notes.length})</p>
      <p className="text-xs text-slate-500">Catatan tanpa PIC dan batas waktu. Bukan tindak lanjut dan tidak masuk metrik.</p>
      {notes.length > 0 && (
        <ul className="space-y-1">
          {notes.map((n) => (
            <li key={n.id} className="rounded-md bg-slate-50 px-2.5 py-1.5 text-xs">
              {n.text}
              {n.decisionId ? ` · keputusan ${decisions.find((d) => d.id === n.decisionId)?.text ?? n.decisionId}` : ""}
              {n.author ? ` · ${n.author}` : ""}
            </li>
          ))}
        </ul>
      )}
      {canNote && (
        <div className="flex flex-wrap gap-2">
          <input aria-label="Isi catatan" value={text} onChange={(e) => setText(e.target.value)} placeholder="Catatan…" maxLength={500} className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs" />
          <select aria-label="Keputusan terkait" value={decision} onChange={(e) => setDecision(e.target.value)} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs">
            <option value="">Tidak terkait keputusan</option>
            {decisions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.text.slice(0, 50) || d.id}
              </option>
            ))}
          </select>
          <button type="button" disabled={pending || text.trim().length < 3} className={`${small} btn-create`} onClick={add}>
            Tambah catatan
          </button>
        </div>
      )}
    </section>
  );
}
