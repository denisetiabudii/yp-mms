"use client";

import * as React from "react";

import { useToast } from "@/components/feedback/toast-provider";

import { saveIdleDaysAction } from "./coordination-actions";

/** Batas hari tanpa membuka aplikasi sebelum penanggung jawab utama ditandai. Akun tidak dinonaktifkan. */
export function IdleDaysForm({ days }: { days: number }) {
  const toast = useToast();
  const [value, setValue] = React.useState(String(days));
  const [pending, start] = React.useTransition();
  const valid = Number(value) >= 1 && Number(value) <= 90;

  return (
    <form
      className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveIdleDaysAction(Number(value));

          if (result.ok) toast.success("Batas tidak aktif tersimpan.");
          else toast.error(result.error);
        });
      }}
    >
      <label htmlFor="idle-days" className="text-slate-700">Tandai penanggung jawab utama yang tidak membuka aplikasi selama (hari)</label>
      <input id="idle-days" type="number" min={1} max={90} value={value} onChange={(e) => setValue(e.target.value)} className="h-9 w-24 rounded-lg border border-slate-200 px-3" />
      <button type="submit" disabled={pending || !valid} className="inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium btn-primary disabled:opacity-60">Simpan batas</button>
      <p className="w-full text-xs text-slate-500">Hanya menandai dan memberi tahu Super Admin. Tidak ada akun yang dinonaktifkan otomatis.</p>
    </form>
  );
}
