"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { closeWorkDraftAction } from "@/app/(dashboard)/work-drafts/actions";

const primary = "inline-flex h-9 items-center justify-center rounded-lg px-4 text-sm font-medium btn-primary";
const secondary = "inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";

/** Ada draf rapat baru yang belum selesai: lanjutkan, atau buang secara eksplisit lalu mulai dari awal. */
export function ResumeChoice({ id, updatedAt }: { id: string; updatedAt: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState("");
  const when = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(updatedAt));

  return (
    <div className="mx-auto max-w-xl space-y-4 rounded-xl border border-slate-200 bg-white p-6">
      <h1 className="text-lg font-semibold text-slate-900">Ada draf rapat yang belum selesai</h1>
      <p className="text-sm text-slate-600">Terakhir disimpan {when} WIB. Anda dapat melanjutkannya, atau membuangnya dan memulai dari awal. Draf yang dibuang tidak dapat dipulihkan.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Link href={`/meetings/new?draft=${id}`} className={primary}>Lanjutkan draf</Link>
        <button type="button" className={secondary} disabled={pending} onClick={() => start(async () => { const r = await closeWorkDraftAction(id, "discarded"); if (r.ok) router.refresh(); else setError(r.error); })}>
          Buang dan mulai baru
        </button>
      </div>
    </div>
  );
}
