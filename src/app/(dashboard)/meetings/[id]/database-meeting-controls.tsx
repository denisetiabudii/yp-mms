"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { addManagerAction, advanceMeetingAction, grantAccessAction, removeManagerAction, revokeAccessAction, setAttendanceAction, setNotetakerAction, transferManagerAction } from "@/app/(dashboard)/meetings/actions";
import { useConfirmDialog } from "@/components/feedback/confirm-dialog";
import { OwnAttendance } from "@/components/meetings/own-attendance";
import type { Meeting } from "@/lib/meeting-data/model";

const small = "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition disabled:opacity-50";

/**
 * Kontrol untuk rapat yang dibaca dari DATABASE (meeting.source === "database"): mulai/selesaikan rapat, isi kehadiran sendiri,
 * tetapkan notulis, penanggung jawab, dan izin akses. Pembatalan ada pada tombol di atas halaman.
 * Hanya petunjuk tampilan: setiap aksi diotorisasi ulang di server dan oleh fungsi database. Tidak dipakai Mode Demo.
 */
export function DatabaseMeetingControls({ meeting, canManage, currentUserId, people, sharePeople = [], access, canManageAccess, managers }: { meeting: Meeting; canManage: boolean; currentUserId: string; people: readonly { id: string; label: string }[]; sharePeople?: readonly { id: string; label: string }[]; access: readonly { userId: string; name: string; note: string | null }[]; canManageAccess: boolean; managers: readonly { userId: string; name: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [notetakerChoice, setNotetakerChoice] = React.useState("");
  const [grantee, setGrantee] = React.useState("");
  const [grantNote, setGrantNote] = React.useState("");
  const [successor, setSuccessor] = React.useState("");
  const confirm = useConfirmDialog();

  const isParticipant = meeting.participantIds?.includes(currentUserId) ?? false;
  const myIndex = meeting.participantIds?.indexOf(currentUserId) ?? -1;
  const myStatus = myIndex >= 0 ? meeting.participants[myIndex]?.attendance : undefined;
  const myNote = (myIndex >= 0 ? meeting.participants[myIndex]?.note : "") ?? "";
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
        setGrantee("");
        setGrantNote("");
        setSuccessor("");
        router.refresh();
      } else {
        setMessage({ tone: "error", text: result.error });
        router.refresh(); // tampilkan keadaan terbaru, sehingga percobaan berikutnya tidak memakai versi usang
      }
    });
  }

  // Pesan tetap ditampilkan walaupun setelah aksi tidak ada kontrol lagi untuk pengguna ini.
  if (meeting.version === undefined || (!message && !isParticipant && !next && !assignable && !canManageAccess)) return null;

  return (
    <section aria-label="Tindakan rapat (database)" className="space-y-3 rounded-lg border border-card-edge bg-card-body p-4 print:hidden">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Kontrol rapat</p>
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`rounded-lg p-2 text-sm ${message.tone === "error" ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
          {message.text}
        </p>
      )}

      {next && (
        <button
          type="button"
          disabled={pending}
          className={`${small} ${next.to === "selesai" ? "btn-success" : "btn-primary"}`}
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
              className={`${small} btn-create`}
              onClick={() => run(() => setNotetakerAction(meeting.id, meeting.version!, notetakerChoice), "Notulis berhasil ditetapkan.")}
            >
              Tetapkan notulis
            </button>
          </div>
        </div>
      )}

      {isParticipant && meeting.status !== "Dibatalkan" && (
        <OwnAttendance key={`${myStatus}:${myNote}`} meeting={meeting} status={myStatus ?? "Belum konfirmasi"} note={myNote} pending={pending} onSave={(status, note) => run(() => setAttendanceAction(meeting.id, currentUserId, status, note), "Kehadiran berhasil disimpan.")} />
      )}

      {canManageAccess && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-700">Penanggung jawab ({managers.length})</p>
          <ul className="space-y-1">
            {managers.map((m) => (
              <li key={m.userId} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-1.5 text-sm">
                <span className="min-w-0 break-words">{m.name}</span>
                <button type="button" disabled={pending} aria-label={`Cabut tanggung jawab ${m.name}`} className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium btn-danger disabled:opacity-60" onClick={() =>
                    confirm.ask({
                      title: "Cabut penanggung jawab rapat?",
                      itemLabel: `${m.name} pada rapat "${meeting.title}"`,
                      warning: "Pengguna ini tidak lagi dapat mengatur akses dan penanggung jawab rapat ini.",
                      confirmLabel: "Ya, cabut tanggung jawab",
                      execute: () => run(() => removeManagerAction(meeting.id, m.userId), "Penanggung jawab berhasil dicabut."),
                    })
                  }>
                  Cabut
                </button>
              </li>
            ))}
          </ul>
          <div className="flex min-w-0 flex-wrap gap-2">
            <select aria-label="Calon penanggung jawab" className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={successor} disabled={pending} onChange={(e) => setSuccessor(e.target.value)}>
              <option value="">Pilih pengelola…</option>
              {people.filter((p) => !managers.some((m) => m.userId === p.id)).map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <button type="button" disabled={pending || !successor} className={`${small} btn-create`} onClick={() => run(() => addManagerAction(meeting.id, successor), "Penanggung jawab berhasil ditambahkan.")}>
              Tambah
            </button>
            <button type="button" disabled={pending || !successor} className={`${small} btn-edit`} onClick={() => run(() => transferManagerAction(meeting.id, currentUserId, successor), "Tanggung jawab berhasil dialihkan.")}>
              Alihkan dari saya
            </button>
          </div>
        </div>
      )}

      {canManageAccess && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-700">Izin akses eksplisit ({access.length})</p>
          {access.length > 0 && (
            <ul className="space-y-1">
              {access.map((g) => (
                <li key={g.userId} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-1.5 text-sm">
                  <span className="min-w-0 break-words">{g.name}{g.note ? ` · ${g.note}` : ""}</span>
                  <button type="button" disabled={pending} aria-label={`Cabut akses ${g.name}`} className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium btn-danger disabled:opacity-60" onClick={() =>
                    // Sama dengan Mode Demo: pencabutan hanya berjalan setelah dikonfirmasi.
                    confirm.ask({
                      title: "Cabut izin akses rapat?",
                      itemLabel: `${g.name} pada rapat "${meeting.title}"`,
                      warning: "Pengguna ini tidak lagi dapat melihat rapat ini (kecuali ia terlibat langsung). Tindakan tercatat di Log Aktivitas dan dapat dibatalkan hanya dengan memberi izin lagi.",
                      confirmLabel: "Ya, cabut akses",
                      execute: () => run(() => revokeAccessAction(meeting.id, g.userId), "Izin akses berhasil dicabut."),
                    })
                  }>
                    Cabut
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex min-w-0 flex-wrap gap-2">
            <select aria-label="Pengguna yang diberi akses" className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={grantee} disabled={pending} onChange={(e) => setGrantee(e.target.value)}>
              <option value="">Pilih pengguna…</option>
              {[...people, ...sharePeople].filter((p) => !access.some((g) => g.userId === p.id) && !managers.some((m) => m.userId === p.id)).map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <input aria-label="Catatan izin" value={grantNote} onChange={(e) => setGrantNote(e.target.value)} placeholder="Catatan (opsional)" maxLength={300} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 text-sm" />
            <button type="button" disabled={pending || !grantee} className={`${small} btn-create`} onClick={() => run(() => grantAccessAction(meeting.id, grantee, grantNote), "Izin akses berhasil diberikan.")}>
              Beri akses
            </button>
          </div>
        </div>
      )}

      {confirm.dialog}
    </section>
  );
}
