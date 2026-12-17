"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";

import { acceptHandoffAction, closeWorkDraftAction, markNoticesReadAction, rejectHandoffAction, requestTempAccessAction, submitHandoffAction, withdrawHandoffAction } from "@/app/(dashboard)/work-drafts/actions";

const small = "inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium";

/**
 * Pemberitahuan akun: kartu hilang SEGERA saat "Mengerti" diklik (tanpa menunggu server dan render ulang dasbor); penandaan dibaca dikirim di latar dan
 * server menyegarkan halaman sendiri (revalidatePath). Bila gagal, kartu kembali dengan pesan galat.
 */
export function NoticeCard({ id, message, when }: { id: string; message: string; when: string }) {
  const [hidden, setHidden] = React.useState(false);
  const [error, setError] = React.useState("");

  if (hidden) return null;

  return (
    <div role="status" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <div className="flex-1 space-y-2">
        <p>{message}</p>
        <p className="text-xs text-amber-800">{when}</p>
        {error && <p role="alert" data-form-error className="text-xs text-red-700">{error}</p>}
      </div>
      <button
        type="button"
        className={`${small} btn-neutral`}
        onClick={() => {
          setHidden(true);
          setError("");
          void markNoticesReadAction([id]).then((r) => {
            if (!r.ok) {
              setHidden(false);
              setError(r.error);
            }
          }, () => {
            setHidden(false);
            setError("Belum tersimpan. Coba lagi.");
          });
        }}
      >
        Mengerti
      </button>
    </div>
  );
}

/** Buang draf (dengan konfirmasi) dan, bila materi pokoknya tidak lagi dapat dibuka, ajukan akses sementara. */
export function DraftActions({ id, meetingId, canHandoff, waitingHandoffId }: { id: string; meetingId: string | null; canHandoff: boolean; waitingHandoffId: string | null }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [mode, setMode] = React.useState<"idle" | "discard" | "access" | "handoff">("idle");
  const [reason, setReason] = React.useState("");
  const [message, setMessage] = React.useState("");

  if (mode === "discard") {
    return (
      <span role="group" aria-label="Konfirmasi membuang draf" className="flex items-center gap-2">
        <span className="text-xs text-slate-600">Buang draf ini? Isinya dihapus.</span>
        <button type="button" className={`${small} btn-danger`} disabled={pending} onClick={() => start(async () => { const r = await closeWorkDraftAction(id, "discarded"); if (r.ok) router.refresh(); else setMessage(r.error); })}>Ya, buang</button>
        <button type="button" className={`${small} btn-neutral`} onClick={() => setMode("idle")}>Batal</button>
      </span>
    );
  }

  if (mode === "handoff") {
    return (
      <span className="flex w-full flex-col gap-2 sm:w-72">
        <label htmlFor={`handoff-note-${id}`} className="text-xs text-slate-600">Salinan draf ini dikirim ke pengelola rapat untuk ditinjau. Drafnya tetap milik Anda dan tidak memberi Anda hak tambahan. Catatan (opsional, maks. 300 karakter):</label>
        <textarea id={`handoff-note-${id}`} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs" />
        <span className="flex gap-2">
          <button type="button" className={`${small} btn-primary`} disabled={pending} onClick={() => start(async () => { const r = await submitHandoffAction(id, reason); if (r.ok) { setMode("idle"); router.refresh(); } else setMessage(r.error); })}>Serahkan</button>
          <button type="button" className={`${small} btn-neutral`} onClick={() => setMode("idle")}>Batal</button>
        </span>
        {message && <span role="alert" data-form-error className="text-xs text-red-700">{message}</span>}
      </span>
    );
  }

  if (mode === "access" && meetingId) {
    return (
      <span className="flex w-full flex-col gap-2 sm:w-72">
        <label htmlFor={`access-reason-${id}`} className="text-xs text-slate-600">Alasan (5 sampai 500 karakter). Akses hanya baca, untuk rapat ini saja, dan berakhir otomatis.</label>
        <textarea id={`access-reason-${id}`} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs" />
        <span className="flex gap-2">
          <button type="button" className={`${small} btn-primary`} disabled={pending || reason.trim().length < 5} onClick={() => start(async () => { const r = await requestTempAccessAction(meetingId, reason); setMessage(r.ok ? "Permintaan terkirim ke Super Admin." : r.error); if (r.ok) setMode("idle"); })}>Kirim permintaan</button>
          <button type="button" className={`${small} btn-neutral`} onClick={() => setMode("idle")}>Batal</button>
        </span>
        {message && <span role="status" className="text-xs text-slate-600">{message}</span>}
      </span>
    );
  }

  return (
    <span className="flex items-center gap-2">
      {meetingId && <button type="button" className={`${small} btn-info`} onClick={() => setMode("access")}>Ajukan Akses</button>}
      {canHandoff && !waitingHandoffId && <button type="button" className={`${small} btn-info`} onClick={() => setMode("handoff")}>Serahkan ke pengelola rapat</button>}
      {waitingHandoffId && <button type="button" className={`${small} btn-neutral`} disabled={pending} onClick={() => start(async () => { const r = await withdrawHandoffAction(waitingHandoffId); if (r.ok) router.refresh(); else setMessage(r.error); })}>Tarik penyerahan</button>}
      <button type="button" className={`${small} btn-danger`} onClick={() => setMode("discard")}>Buang</button>
      {message && <span role="alert" data-form-error className="text-xs text-red-700">{message}</span>}
    </span>
  );
}

/** Pengelola rapat: terima (menjadi draf milik sendiri, lalu dibuka di formulir ubah rapat) atau tolak dengan catatan. */
export function HandoffRowActions({ id, meetingId }: { id: string; meetingId: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [rejecting, setRejecting] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [message, setMessage] = React.useState("");

  if (rejecting) {
    return (
      <span className="flex w-full flex-col gap-2 sm:w-64">
        <label htmlFor={`reject-note-${id}`} className="text-xs text-slate-600">Catatan untuk pengirim (opsional)</label>
        <textarea id={`reject-note-${id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={300} className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs" />
        <span className="flex gap-2">
          <button type="button" className={`${small} btn-danger`} disabled={pending} onClick={() => start(async () => { const r = await rejectHandoffAction(id, note); if (r.ok) router.refresh(); else setMessage(r.error); })}>Tolak</button>
          <button type="button" className={`${small} btn-neutral`} onClick={() => setRejecting(false)}>Batal</button>
        </span>
        {message && <span role="alert" data-form-error className="text-xs text-red-700">{message}</span>}
      </span>
    );
  }

  return (
    <span className="flex items-center gap-2">
      <button type="button" className={`${small} btn-primary`} disabled={pending} onClick={() => start(async () => { const r = await acceptHandoffAction(id); if (r.ok) router.push(`/meetings/${meetingId}/edit?draft=${r.draftId}`); else setMessage(r.error); })}>Terima dan tinjau</button>
      <button type="button" className={`${small} btn-danger`} disabled={pending} onClick={() => setRejecting(true)}>Tolak</button>
      {message && <span role="alert" data-form-error className="text-xs text-red-700">{message}</span>}
    </span>
  );
}
