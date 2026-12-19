"use client";

import * as React from "react";

import { ActionButton } from "@/components/ui/action-button";
import type { ActionOutcome } from "@/components/ui/action-button-state";
import { allowedStatuses, attendanceLockReason, NEEDS_REASON, SHOWS_NOTE } from "@/lib/attendance";
import type { AttendanceStatus, Meeting } from "@/lib/meeting-data/model";

const small = "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition disabled:opacity-50";

/** Kehadiran sendiri dengan aturan yang sama seperti layar peserta: alasan untuk Izin/Sakit, terkunci setelah notulen disetujui. */
export function OwnAttendance({ meeting, status, note, pending, onSave }: { meeting: Meeting; status: AttendanceStatus; note: string; pending: boolean; /** Janji hasil `{ ok }` membuat tombol berubah bentuk; `undefined` (misalnya membuka dialog) membiarkannya. */ onSave: (status: AttendanceStatus, note: string) => Promise<ActionOutcome> | ActionOutcome | void }) {
  const [choice, setChoice] = React.useState(status);
  const [reason, setReason] = React.useState(note);

  // Nilai dari server menggantikan isian lokal tanpa memasang ulang komponen, supaya tombol sempat menampilkan "Tersimpan".
  // (Penyesuaian saat render, pola yang disarankan React; bukan efek.)
  const [seen, setSeen] = React.useState({ status, note });

  if (seen.status !== status || seen.note !== note) {
    setSeen({ status, note });
    setChoice(status);
    setReason(note);
  }

  const locked = attendanceLockReason(meeting);
  const withNote = SHOWS_NOTE.includes(choice);
  const missing = NEEDS_REASON.includes(choice) && !reason.trim();
  const dirty = choice !== status || (withNote && reason.trim() !== note);

  if (locked) return <p className="text-sm text-slate-600">Kehadiran Anda: {status}. {locked}</p>;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <label htmlFor="my-attendance" className="text-sm font-medium text-slate-700">Kehadiran Anda</label>
      <select id="my-attendance" className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={choice} disabled={pending} onChange={(e) => setChoice(e.target.value as AttendanceStatus)}>
        {allowedStatuses(meeting).map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      {withNote && <input aria-label="Alasan kehadiran Anda" value={reason} maxLength={500} disabled={pending} onChange={(e) => setReason(e.target.value)} placeholder={NEEDS_REASON.includes(choice) ? "Alasan (wajib)" : "Alasan (opsional)"} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm" />}
      <ActionButton variant="primary" className={small} successLabel="Tersimpan" disabled={pending || !dirty || missing} onAction={() => onSave(choice, withNote ? reason.trim() : "")}>Simpan kehadiran</ActionButton>
      {missing && <p role="alert" className="text-xs text-red-600">Alasan wajib diisi untuk status {choice}.</p>}
    </div>
  );
}
