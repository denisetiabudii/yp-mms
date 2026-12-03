"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { advanceMeetingAction, cancelMeetingAction, setAttendanceAction, setNotetakerAction } from "@/app/(dashboard)/meetings/actions";
import { ATTENDANCE_STATUSES, type Meeting } from "@/lib/meeting-data/model";

/**
 * Kontrol untuk rapat yang dibaca dari DATABASE (meeting.source === "database"): mulai/selesaikan rapat, isi kehadiran sendiri,
 * tetapkan notulis, dan batalkan rapat.
 * Hanya petunjuk tampilan: setiap aksi diotorisasi ulang di server dan oleh fungsi database. Tidak dipakai Mode Demo.
 */
export function DatabaseMeetingControls({ meeting, canManage, currentUserId, people }: { meeting: Meeting; canManage: boolean; currentUserId: string; people: readonly { id: string; label: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [reason, setReason] = React.useState("");
  const [notetakerChoice, setNotetakerChoice] = React.useState("");

  const isParticipant = meeting.participantIds?.includes(currentUserId) ?? false;
  const myIndex = meeting.participantIds?.indexOf(currentUserId) ?? -1;
  const myStatus = myIndex >= 0 ? meeting.participants[myIndex]?.attendance : undefined;
  const cancellable = canManage && meeting.status === "Dijadwalkan";
  // Sama dengan database dan Mode Demo: pimpinan rapat atau pengelola, satu arah.
  const mayAdvance = canManage || meeting.leaderId === currentUserId;
  const next = !mayAdvance ? null : meeting.status === "Dijadwalkan" ? ({ to: "berlangsung", label: "Mulai rapat", done: "Rapat berhasil dimulai." } as const) : meeting.status === "Berlangsung" ? ({ to: "selesai", label: "Selesaikan rapat", done: "Rapat berhasil diselesaikan." } as const) : null;

  // Sama dengan database dan Mode Demo: hanya pengelola, kapan pun selama rapat belum dibatalkan.
  const assignable = canManage && meeting.status !== "Dibatalkan";
  const candidates = people.filter((p) => p.id !== meeting.notetakerId);

  function run(task: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await task();

      if (result.ok) {
        setMessage({ tone: "ok", text: success });
        setNotetakerChoice("");
        router.refresh();
      } else {
        setMessage({ tone: "error", text: result.error });
        router.refresh(); // tampilkan keadaan terbaru, sehingga percobaan berikutnya tidak memakai versi usang
      }
    });
  }

  // Pesan tetap ditampilkan walaupun setelah aksi tidak ada kontrol lagi untuk pengguna ini.
  if (meeting.version === undefined || (!message && !isParticipant && !cancellable && !next && !assignable)) return null;

  return (
    <section aria-label="Tindakan rapat (database)" className="mx-auto max-w-3xl space-y-4 rounded-xl border border-slate-200 bg-white p-4">
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`rounded-lg p-2 text-sm ${message.tone === "error" ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
          {message.text}
        </p>
      )}

      {next && (
        <button
          type="button"
          disabled={pending}
          className="inline-flex h-9 items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          onClick={() => run(() => advanceMeetingAction(meeting.id, meeting.version!, next.to), next.done)}
        >
          {pending ? "Memproses…" : next.label}
        </button>
      )}

      {assignable && candidates.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-slate-700">Notulis: {meeting.notetaker || "belum ditetapkan"}</p>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <select aria-label="Notulis rapat" className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={notetakerChoice} disabled={pending} onChange={(e) => setNotetakerChoice(e.target.value)}>
              <option value="">Pilih notulis…</option>
              {candidates.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={pending || !notetakerChoice}
              className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              onClick={() => run(() => setNotetakerAction(meeting.id, meeting.version!, notetakerChoice), "Notulis berhasil ditetapkan.")}
            >
              Tetapkan notulis
            </button>
          </div>
        </div>
      )}

      {isParticipant && meeting.status !== "Dibatalkan" && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label htmlFor="my-attendance" className="text-sm font-medium text-slate-700">Kehadiran Anda</label>
          <select
            id="my-attendance"
            className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm"
            value={myStatus ?? ""}
            disabled={pending}
            onChange={(e) => run(() => setAttendanceAction(meeting.id, currentUserId, e.target.value), "Kehadiran berhasil disimpan.")}
          >
            {ATTENDANCE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      )}

      {cancellable && (
        <div className="space-y-2">
          <label htmlFor="cancel-reason" className="text-sm font-medium text-slate-700">Batalkan rapat — alasan (minimal 5 karakter)</label>
          <textarea id="cancel-reason" className="min-h-16 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          <button
            type="button"
            disabled={pending || reason.trim().length < 5}
            className="inline-flex h-9 items-center rounded-lg bg-red-600 px-4 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
            onClick={() => run(() => cancelMeetingAction(meeting.id, meeting.version!, reason), "Rapat berhasil dibatalkan.")}
          >
            {pending ? "Memproses…" : "Batalkan Rapat"}
          </button>
        </div>
      )}
    </section>
  );
}
