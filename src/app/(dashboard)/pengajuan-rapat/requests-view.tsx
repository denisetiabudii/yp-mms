"use client";

import * as React from "react";
import Link from "@/components/plain-link";
import { Send } from "lucide-react";

import { useToast } from "@/components/feedback/toast-provider";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "@/lib/dates";
import type { MeetingRequest } from "@/lib/meeting-requests";

import { cancelRequestAction, forwardRequestAction, rejectRequestAction, submitRequestAction, type RequestState } from "./actions";

type Option = { id: string; name: string };

const STATUS: Record<MeetingRequest["status"], { label: string; className: string }> = {
  diajukan: { label: "Menunggu tingkat grup", className: "border-amber-200 bg-amber-50 text-amber-800" },
  dijadwalkan: { label: "Sudah dijadwalkan", className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  ditolak: { label: "Ditolak", className: "border-red-200 bg-red-50 text-red-700" },
  dibatalkan: { label: "Dibatalkan pengaju", className: "border-slate-200 bg-slate-50 text-slate-600" },
};

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 text-sm";

function SubmitForm({ nodes, units }: { nodes: (Option & { unitId: string })[]; units: Option[] }) {
  const [state, action, pending] = React.useActionState<RequestState, FormData>(submitRequestAction, {});
  const [node, setNode] = React.useState(nodes[0]?.id ?? "");
  const own = nodes.find((n) => n.id === node)?.unitId;

  return (
    <Card className="border-card-edge shadow-sm">
      <CardHeader className="border-b bg-card-header">
        <CardTitle className="flex items-center gap-2 text-base"><Send className="size-4" />Ajukan rapat dengan unit lain</CardTitle>
      </CardHeader>
      <CardContent className="p-5">
        {/* Kunci dari pesan sukses: isian dikosongkan setelah terkirim. */}
        <form key={state.success ?? "form"} action={action} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="request-node" className="text-sm font-medium text-slate-700">Yang mengajukan</label>
            <select id="request-node" name="node" value={node} onChange={(e) => setNode(e.target.value)} className={`${field} h-10`}>
              {nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
            </select>
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium text-slate-700">Unit yang diajak</legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {units.filter((u) => u.id !== own).map((u) => (
                <label key={u.id} className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-sm has-checked:border-blue-500 has-checked:bg-blue-50">
                  <input type="checkbox" name="unit" value={u.id} className="size-4" />
                  <span className="min-w-0 truncate">{u.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="space-y-1.5">
            <label htmlFor="request-title" className="text-sm font-medium text-slate-700">Judul rapat</label>
            <Input id="request-title" name="title" required minLength={3} maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="request-purpose" className="text-sm font-medium text-slate-700">Mengapa perlu rapat bersama</label>
            <textarea id="request-purpose" name="purpose" required minLength={5} maxLength={2000} rows={3} className={`${field} py-2`} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="request-preferred" className="text-sm font-medium text-slate-700">Usulan waktu (WIB, boleh dikosongkan)</label>
            <input id="request-preferred" name="preferred" type="datetime-local" className={`${field} h-10 sm:w-64`} />
          </div>
          {state.error && <p role="alert" data-form-error className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
          {state.success && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{state.success}</p>}
          <button type="submit" disabled={pending} data-busy-label="Kirim pengajuan" className="h-10 rounded-lg px-5 text-sm font-semibold btn-primary">Kirim pengajuan</button>
        </form>
      </CardContent>
    </Card>
  );
}

function RequestCard({ request, processor, canSchedule }: { request: MeetingRequest; processor: boolean; canSchedule: boolean }) {
  const toast = useToast();
  // Isian yang sedang terbuka: alasan penolakan atau catatan penerusan.
  const [panel, setPanel] = React.useState<"tolak" | "teruskan" | null>(null);
  const [note, setNote] = React.useState("");
  const [pending, start] = React.useTransition();
  const run = (action: () => Promise<RequestState>) =>
    start(async () => {
      const result = await action();

      if (result.error) toast.error(result.error);
      else if (result.success) toast.success(result.success);
    });
  const open = request.status === "diajukan";
  // Pemroses yang tidak dapat menjadwalkan adalah CEO: ia meneruskan kepada yang berwenang membuat rapat.
  const canForward = open && processor && !canSchedule && !request.forwardedAt;

  return (
    <li className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 break-words text-sm font-semibold text-slate-900">{request.title}</p>
        <Badge variant="outline" className={STATUS[request.status].className}>{STATUS[request.status].label}</Badge>
      </div>
      <p className="text-sm text-slate-700"><strong>{request.nodeName}</strong> bersama <strong>{request.unitNames}</strong></p>
      <p className="break-words text-sm text-slate-600">{request.purpose}</p>
      <p className="text-xs text-slate-500">
        Diajukan {request.requesterName}, {formatDateTime(request.createdAt)}
        {request.preferredAt ? ` · usulan waktu ${formatDateTime(request.preferredAt)}` : ""}
      </p>
      {request.forwardedAt && (
        <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          Diteruskan {request.forwarderName ?? "CEO"} pada {formatDateTime(request.forwardedAt)} kepada pembuat rapat tingkat grup.
          {request.forwardedNote ? ` Catatan: ${request.forwardedNote}` : ""}
        </p>
      )}
      {request.decidedAt && request.status !== "diajukan" && (
        <p className="text-xs font-medium text-slate-700">
          {request.status === "ditolak" ? "Ditolak" : request.status === "dijadwalkan" ? "Dijadwalkan" : "Dibatalkan"} oleh{" "}
          {request.status === "dibatalkan" ? `pengaju (${request.requesterName})` : (request.deciderName ?? "pihak yang berwenang")}, {formatDateTime(request.decidedAt)}
        </p>
      )}
      {request.decisionNote && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">Alasan: {request.decisionNote}</p>}

      <div className="flex flex-wrap gap-2 pt-1">
        {request.meetingId && <Link href={`/meetings/${request.meetingId}`} className="inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium btn-info">Lihat rapat</Link>}
        {open && canSchedule && <Link href={`/meetings/new?pengajuan=${request.id}`} className="inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium btn-create">Jadwalkan rapat</Link>}
        {canForward && panel !== "teruskan" && <button type="button" onClick={() => { setPanel("teruskan"); setNote(""); }} className="h-9 rounded-lg px-3 text-xs font-medium btn-primary">Teruskan ke pembuat rapat</button>}
        {open && processor && panel !== "tolak" && <button type="button" onClick={() => { setPanel("tolak"); setNote(""); }} className="h-9 rounded-lg px-3 text-xs font-medium btn-danger">Tolak</button>}
        {open && request.isMine && <button type="button" disabled={pending} onClick={() => run(() => cancelRequestAction(request.id))} className="h-9 rounded-lg px-3 text-xs font-medium btn-neutral">Batalkan pengajuan</button>}
      </div>

      {panel === "teruskan" && canForward && (
        <div className="space-y-2">
          <label htmlFor={`forward-${request.id}`} className="text-xs font-medium text-slate-700">Catatan untuk pembuat rapat (boleh dikosongkan)</label>
          <textarea id={`forward-${request.id}`} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} py-2`} />
          <div className="flex gap-2">
            <button type="button" disabled={pending} data-busy-label="Kirim penerusan" onClick={() => run(() => forwardRequestAction(request.id, note))} className="h-9 rounded-lg px-3 text-xs font-medium btn-primary">Teruskan</button>
            <button type="button" onClick={() => setPanel(null)} className="h-9 rounded-lg px-3 text-xs font-medium btn-neutral">Batal</button>
          </div>
        </div>
      )}

      {panel === "tolak" && open && (
        <div className="space-y-2">
          <label htmlFor={`note-${request.id}`} className="text-xs font-medium text-slate-700">Alasan penolakan</label>
          <textarea id={`note-${request.id}`} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} py-2`} />
          <div className="flex gap-2">
            <button type="button" disabled={pending || note.trim().length < 5} onClick={() => run(() => rejectRequestAction(request.id, note))} className="h-9 rounded-lg px-3 text-xs font-medium btn-danger">Ya, tolak</button>
            <button type="button" onClick={() => setPanel(null)} className="h-9 rounded-lg px-3 text-xs font-medium btn-neutral">Batal</button>
          </div>
        </div>
      )}
    </li>
  );
}

export function RequestsView({ requests, processor, canSchedule, nodes, units }: { requests: MeetingRequest[]; processor: boolean; canSchedule: boolean; nodes: (Option & { unitId: string })[]; units: Option[] }) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Pengajuan Rapat</h1>
        <p className="text-sm text-muted-foreground">
          {nodes.length > 0
            ? "Rapat di dalam unit Anda dibuat sendiri lewat menu Rapat. Rapat yang melibatkan unit lain diajukan di sini, lalu dijadwalkan oleh tingkat grup."
            : "Di sini Anda dapat melihat pengajuan rapat lintas unit milik Anda. Hanya pengelola unit (Direktur/Mudir, Manager, Kepala Divisi) yang dapat mengajukan."}
        </p>
      </div>

      {nodes.length > 0 && <SubmitForm nodes={nodes} units={units} />}

      <section aria-labelledby="requests-title" className="space-y-3">
        <h2 id="requests-title" className="text-base font-semibold text-slate-800">{processor ? "Pengajuan yang masuk" : "Pengajuan saya"}</h2>
        {requests.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">Belum ada pengajuan.</p>
        ) : (
          <ul className="space-y-3">
            {requests.map((r) => <RequestCard key={r.id} request={r} processor={processor} canSchedule={canSchedule} />)}
          </ul>
        )}
      </section>
    </div>
  );
}
