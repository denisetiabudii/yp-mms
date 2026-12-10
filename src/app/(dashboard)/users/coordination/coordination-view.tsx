"use client";

import * as React from "react";

import { useToast } from "@/components/feedback/toast-provider";
import { accountLabel } from "@/lib/account-label";

import { coordinateAccessAction, coordinatePrimaryAction } from "./coordination-actions";

export type OrphanMeeting = {
  id: string;
  number: string;
  classification: string;
  unit: string;
  when: string;
  createdAt: string;
  createdBy: string;
  primaryName: string;
  primaryStatus: string;
  people: { id: string; name: string; placement: string; canManage: boolean }[];
};

const field = "h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm";
const button = "inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium disabled:opacity-60";

function Card({ meeting }: { meeting: OrphanMeeting }) {
  const toast = useToast();
  const [pending, start] = React.useTransition();
  const [primary, setPrimary] = React.useState("");
  const [grantee, setGrantee] = React.useState("");
  const [edit, setEdit] = React.useState(false);
  const [note, setNote] = React.useState("");
  const noteOk = note.trim().length >= 5;
  const eligible = meeting.people.filter((p) => p.canManage);
  const run = (job: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string) =>
    start(async () => {
      const result = await job();

      if (result.ok) toast.success(success);
      else toast.error(result.error);
    });

  return (
    <li className="rounded-xl border border-amber-200 bg-white text-sm">
      <details>
      <summary className="cursor-pointer select-none p-4 font-medium text-slate-800">{meeting.number} <span className="font-normal text-slate-500">· {meeting.classification} · {meeting.unit} · {meeting.when}</span></summary>
      <div className="space-y-3 border-t border-slate-100 p-4">
      <dl className="grid gap-x-4 gap-y-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-700 sm:grid-cols-[11rem_1fr]">
        <dt className="text-slate-500">Dibuat</dt>
        <dd>{meeting.createdAt} oleh {meeting.createdBy}</dd>
        <dt className="text-slate-500">Penanggung jawab utama saat ini</dt>
        <dd><span className="font-medium">{meeting.primaryName}</span> <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">{meeting.primaryStatus}</span></dd>
      </dl>
      <input aria-label={`Catatan koordinasi ${meeting.number}`} className={`${field} w-full`} placeholder="Catatan koordinasi (wajib): dengan siapa dan keputusannya" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex min-w-0 flex-wrap gap-2">
        <select aria-label={`Penanggung jawab utama baru ${meeting.number}`} className={`${field} flex-1`} value={primary} disabled={pending} onChange={(e) => setPrimary(e.target.value)}>
          <option value="">{eligible.length ? "Pilih penanggung jawab utama baru…" : "Belum ada pengelola yang layak"}</option>
          {eligible.map((p) => <option key={p.id} value={p.id}>{accountLabel(p.name, p.placement)}</option>)}
        </select>
        <button type="button" className={`${button} btn-primary`} disabled={pending || !primary || !noteOk} onClick={() => run(() => coordinatePrimaryAction(meeting.id, primary, note), "Tanggung jawab utama berhasil dialihkan.")}>Alihkan tanggung jawab</button>
      </div>
      <div className="flex min-w-0 flex-wrap gap-2">
        <select aria-label={`Penerima akses ${meeting.number}`} className={`${field} flex-1`} value={grantee} disabled={pending} onChange={(e) => setGrantee(e.target.value)}>
          <option value="">Pilih penerima akses…</option>
          {meeting.people.map((p) => <option key={p.id} value={p.id}>{accountLabel(p.name, p.placement)}</option>)}
        </select>
        <select aria-label={`Jenis izin ${meeting.number}`} className={field} value={edit ? "edit" : "view"} disabled={pending} onChange={(e) => setEdit(e.target.value === "edit")}>
          <option value="view">Lihat saja</option>
          <option value="edit">Boleh edit</option>
        </select>
        <button type="button" className={`${button} btn-create`} disabled={pending || !grantee || !noteOk} onClick={() => run(() => coordinateAccessAction(meeting.id, grantee, note, edit), "Izin akses berhasil diberikan.")}>Beri akses</button>
      </div>
      </div>
      </details>
    </li>
  );
}

export function CoordinationView({ meetings }: { meetings: OrphanMeeting[] }) {
  if (meetings.length === 0) return <p role="status" className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">Tidak ada rapat yang perlu dikoordinasikan.</p>;

  // Dikelompokkan menurut alasannya, agar mudah ditelusuri saat jumlahnya banyak.
  const groups = [...new Set(meetings.map((m) => m.primaryStatus))].map((reason) => ({ reason, items: meetings.filter((m) => m.primaryStatus === reason) }));

  return (
    <div className="space-y-3">
      {groups.map((group, index) => (
        <details key={group.reason} open={index === 0} className="rounded-xl border border-slate-200 bg-slate-50">
          <summary className="cursor-pointer select-none p-4 text-sm font-semibold text-slate-800">{group.reason} ({group.items.length})</summary>
          <ul className="space-y-2 p-3 pt-0">{group.items.map((m) => <Card key={m.id} meeting={m} />)}</ul>
        </details>
      ))}
    </div>
  );
}
