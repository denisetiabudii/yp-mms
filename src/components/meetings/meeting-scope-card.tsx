"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import type { SettingsResult } from "@/components/settings/workflow-settings";

import { toggleAllScope, toggleScope, wholeScopeLabel, type ScopeNodeOption } from "@/lib/scope-options";

export type { ScopeNodeOption };

const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-primary";

/**
 * Daftar centang node di bawah pemilik rapat (berjenjang), dengan pilihan "Seluruh … dan semua turunannya" di paling atas. Mencentang sebuah bagian
 * ikut mencentang semua turunannya; hilangkan centang pada turunan yang tidak perlu. Dipakai kartu cakupan dan formulir pembuatan rapat.
 */
export function ScopeCheckboxList({ options, chosen, onChange }: { options: ScopeNodeOption[]; chosen: string[]; onChange: (next: string[]) => void }) {
  const all = options.length > 0 && options.every((o) => chosen.includes(o.id));

  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-sm font-medium text-slate-800">
        <input type="checkbox" checked={all} onChange={() => onChange(toggleAllScope(options, chosen))} className="size-4 rounded border-slate-300" />
        {wholeScopeLabel(options)}
      </label>
      <ul className="space-y-1">
        {options.map((o) => (
          <li key={o.id} style={{ marginLeft: o.depth * 16 }}>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={chosen.includes(o.id)} onChange={() => onChange(toggleScope(options, chosen, o.id))} className="size-4 rounded border-slate-300" />
              <span>{o.name}</span>
              <span className="text-xs text-slate-400">{o.kindLabel}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Cakupan rapat per node (Tahap E): rapat yang dimiliki sebuah unit atau departemen dapat menyertakan departemen dan divisi di bawahnya. Yang bertugas di node
 * yang disertakan ikut melihat rapat (sesuai klasifikasinya); yang bertugas di node induk melihat rapat turun ke anak; anak tidak melihat rapat milik induk
 * kecuali disertakan. Rapat Rahasia tidak memakai cakupan node. Dipakai Produksi dan Demo.
 */
export function MeetingScopeCard({ ownerName, options, selected, onSave }: {
  ownerName: string;
  options: ScopeNodeOption[];
  selected: string[];
  onSave: (nodeIds: string[]) => Promise<SettingsResult>;
}) {
  const router = useRouter();
  const [chosen, setChosen] = React.useState<string[]>(selected);
  const [message, setMessage] = React.useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = React.useTransition();
  const changed = JSON.stringify([...chosen].sort()) !== JSON.stringify([...selected].sort());

  if (options.length === 0) return null;

  return (
    <section aria-labelledby="scope-title" className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <h2 id="scope-title" className="text-lg font-semibold text-slate-800">Cakupan rapat</h2>
        <p className="text-xs text-slate-600">
          Rapat ini dimiliki <span className="font-medium">{ownerName}</span>. Centang departemen atau divisi di bawahnya yang ikut menyertakan rapat ini, supaya orang yang bertugas
          di sana dapat melihatnya (rapat Umum dan Internal). Tanpa centang, hanya {ownerName} dan induknya yang melihat; unit lain atau induk tidak otomatis.
        </p>
      </div>

      {message && <p role={message.error ? "alert" : "status"} data-form-error={message.error || undefined} className={`rounded-lg px-3 py-2 text-sm ${message.error ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>}

      <ScopeCheckboxList options={options} chosen={chosen} onChange={setChosen} />

      <button
        type="button"
        disabled={pending || !changed}
        className={button}
        onClick={() =>
          start(async () => {
            const r = await onSave(chosen);

            setMessage(r.ok ? { text: "Cakupan rapat disimpan.", error: false } : { text: r.error, error: true });
            if (r.ok) router.refresh();
          })
        }
      >
        Simpan cakupan
      </button>
    </section>
  );
}
