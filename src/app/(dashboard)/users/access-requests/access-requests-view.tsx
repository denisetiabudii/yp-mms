"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { decideTempAccessAction, revokeTempAccessAction } from "@/app/(dashboard)/work-drafts/actions";
import { ACCESS_HOUR_CHOICES, ACCESS_STATUS_LABEL, type AccessRequestRow } from "@/lib/work-drafts/model";

const btn = "inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";
const when = (iso: string) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(iso)) + " WIB";

function Row({ row }: { row: AccessRequestRow }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [hours, setHours] = React.useState<number>(24);
  const [message, setMessage] = React.useState("");
  const run = (job: () => Promise<{ ok: true } | { ok: false; error: string }>) => start(async () => { const r = await job(); if (r.ok) router.refresh(); else setMessage(r.error); });
  const active = row.status === "approved" && row.expiresAt !== null && new Date(row.expiresAt) > new Date();

  return (
    <li className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-slate-800">{row.requesterName} <span className="font-normal text-slate-500">({row.requesterRole})</span></p>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{ACCESS_STATUS_LABEL[row.status]}</span>
      </div>
      <p className="text-xs text-slate-500">Rapat #{row.meetingRef} · diminta {when(row.requestedAt)}{row.expiresAt ? ` · berlaku sampai ${when(row.expiresAt)}` : ""}</p>
      <p className="whitespace-pre-wrap text-slate-700">{row.reason}</p>
      {row.status === "requested" && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-slate-600" htmlFor={`hours-${row.id}`}>Durasi</label>
          <select id={`hours-${row.id}`} value={hours} onChange={(e) => setHours(Number(e.target.value))} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs">
            {ACCESS_HOUR_CHOICES.map((h) => <option key={h} value={h}>{h} jam</option>)}
          </select>
          <button type="button" className={btn} disabled={pending} onClick={() => run(() => decideTempAccessAction(row.id, true, hours))}>Setujui</button>
          <button type="button" className={btn} disabled={pending} onClick={() => run(() => decideTempAccessAction(row.id, false, hours))}>Tolak</button>
        </div>
      )}
      {active && <button type="button" className={btn} disabled={pending} onClick={() => run(() => revokeTempAccessAction(row.id))}>Cabut akses sekarang</button>}
      {message && <p role="alert" className="text-xs text-red-700">{message}</p>}
    </li>
  );
}

export function AccessRequestsView({ rows }: { rows: AccessRequestRow[] }) {
  if (!rows.length) return <p role="status" className="rounded-lg border border-dashed border-slate-300 p-6 text-sm text-slate-600">Belum ada permintaan akses sementara.</p>;

  const running = (r: AccessRequestRow) => r.status === "approved" && r.expiresAt !== null && new Date(r.expiresAt) > new Date();
  // Dikelompokkan (accordion): yang menunggu keputusan terbuka lebih dahulu.
  const groups = [
    { title: "Menunggu keputusan", items: rows.filter((r) => r.status === "requested"), open: true },
    { title: "Akses sedang berlaku", items: rows.filter(running), open: false },
    { title: "Riwayat", items: rows.filter((r) => r.status !== "requested" && !running(r)), open: false },
  ];

  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <details key={group.title} open={group.open} className="rounded-xl border border-slate-200 bg-slate-50">
          <summary className="cursor-pointer select-none p-4 text-sm font-semibold text-slate-800">{group.title} ({group.items.length})</summary>
          {group.items.length ? <ul className="space-y-3 p-3 pt-0">{group.items.map((r) => <Row key={r.id} row={r} />)}</ul> : <p className="px-4 pb-4 text-sm text-slate-500">Tidak ada.</p>}
        </details>
      ))}
    </div>
  );
}
