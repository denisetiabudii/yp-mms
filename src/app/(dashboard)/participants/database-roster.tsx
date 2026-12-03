"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { setRosterAction } from "@/app/(dashboard)/meetings/actions";
import type { DirectoryPerson } from "@/lib/meeting-data/directory";
import { ATTENDANCE_STATUSES, type AttendanceStatus, type Meeting } from "@/lib/meeting-data/model";

/**
 * Daftar peserta untuk rapat DATABASE: keanggotaan dan kehadiran disimpan sekaligus lewat `setRosterAction`
 * (fungsi `meeting_save_roster`, dengan versi yang diharapkan). Hanya petunjuk tampilan; hak akses ditegakkan database.
 *  - Pengelola: menambah/menghapus peserta dan mengisi kehadiran. Pimpinan, notulis, moderator tidak dapat dikeluarkan.
 *  - Notulis: mengisi kehadiran semua peserta. Peserta: hanya barisnya sendiri.
 *  - Setelah rapat dimulai atau selesai hanya kehadiran yang dapat diisi; rapat dibatalkan terkunci.
 * Catatan ketidakhadiran dan notifikasi belum tersedia. Tidak dipakai Mode Demo.
 */

export type RosterMeetingOption = { id: string; title: string; date: string; status: string };

type Row = { userId: string; name: string; position: string; attendance: AttendanceStatus };

const control = "h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-500";
const primary = "inline-flex h-9 items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60";
const secondary = "inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60";

const rowsOf = (meeting: Meeting): Row[] =>
  (meeting.participantIds ?? []).map((userId, i) => ({
    userId,
    name: meeting.participants[i]?.name ?? "",
    position: meeting.participants[i]?.position ?? "",
    attendance: meeting.participants[i]?.attendance ?? "Belum konfirmasi",
  }));

type Message = { meetingId: string; tone: "ok" | "error"; text: string };

function RosterEditor({ meeting, canManage, currentUserId, people, message, setMessage }: { meeting: Meeting; canManage: boolean; currentUserId: string; people: readonly DirectoryPerson[]; message: Message | null; setMessage: (message: Message | null) => void }) {
  const router = useRouter();
  const [rows, setRows] = React.useState<Row[]>(() => rowsOf(meeting));
  const [addId, setAddId] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  const scheduled = meeting.status === "Dijadwalkan";
  const isNotetaker = meeting.notetakerId === currentUserId;
  const isParticipant = meeting.participantIds?.includes(currentUserId) ?? false;
  const cancelled = meeting.status === "Dibatalkan";
  const editable = !cancelled && meeting.version !== undefined && (canManage || isNotetaker || isParticipant);
  const membershipEditable = scheduled && canManage && editable;
  const required = new Set([meeting.leaderId, meeting.notetakerId, meeting.moderatorId].filter(Boolean));
  const candidates = people.filter((p) => !rows.some((r) => r.userId === p.id));
  const dirty = JSON.stringify(rows.map((r) => [r.userId, r.attendance])) !== JSON.stringify(rowsOf(meeting).map((r) => [r.userId, r.attendance]));

  function change(next: Row[]) {
    setRows(next);
    setMessage(null);
  }

  function add() {
    const person = people.find((p) => p.id === addId);

    if (!person) return;

    change([...rows, { userId: person.id, name: person.name, position: person.position, attendance: "Belum konfirmasi" }]);
    setAddId("");
  }

  function save() {
    setMessage(null);
    startTransition(async () => {
      const result = await setRosterAction(meeting.id, meeting.version!, rows.map((r) => ({ userId: r.userId, attendanceStatus: r.attendance })));

      // Sukses hanya ditampilkan setelah database mengonfirmasi penyimpanan.
      if (result.ok) {
        setMessage({ meetingId: meeting.id, tone: "ok", text: "Daftar peserta dan kehadiran tersimpan." });
        router.refresh();
      } else {
        setMessage({ meetingId: meeting.id, tone: "error", text: result.error });
      }
    });
  }

  return (
    <section aria-label="Daftar peserta rapat" className="space-y-4 rounded-xl border border-slate-200 bg-white p-4" aria-busy={pending}>
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${message.tone === "error" ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
          {message.text}
        </p>
      )}
      {cancelled && <p className="text-sm text-slate-600">Rapat sudah dibatalkan; daftar peserta tidak dapat diubah.</p>}
      {!scheduled && !cancelled && <p className="text-sm text-slate-600">Rapat sudah dimulai: peserta tidak dapat ditambah atau dihapus, kehadiran masih dapat diisi.</p>}

      <ul className="divide-y divide-slate-100">
        {rows.map((r) => (
          <li key={r.userId} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="break-words text-sm font-medium text-slate-800">{r.name}</p>
              <p className="text-xs text-slate-500">{r.position}</p>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label={`Kehadiran ${r.name}`}
                className={control}
                value={r.attendance}
                disabled={!editable || pending || !(canManage || isNotetaker || r.userId === currentUserId)}
                onChange={(e) => change(rows.map((x) => (x.userId === r.userId ? { ...x, attendance: e.target.value as AttendanceStatus } : x)))}
              >
                {ATTENDANCE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              {membershipEditable && (
                <button type="button" className={secondary} disabled={pending || required.has(r.userId)} aria-label={`Hapus ${r.name}`} title={required.has(r.userId) ? "Pimpinan, notulis, dan moderator tidak dapat dikeluarkan" : `Hapus ${r.name}`} onClick={() => change(rows.filter((x) => x.userId !== r.userId))}>
                  Hapus
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>

      {membershipEditable && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select aria-label="Tambah peserta" className={control} value={addId} onChange={(e) => setAddId(e.target.value)}>
            <option value="">Tambah peserta…</option>
            {candidates.map((p) => <option key={p.id} value={p.id}>{p.position ? `${p.name} — ${p.position}` : p.name}</option>)}
          </select>
          <button type="button" className={secondary} disabled={!addId || pending} onClick={add}>Tambah</button>
        </div>
      )}

      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={primary} disabled={!dirty || pending} onClick={save}>{pending ? "Menyimpan…" : "Simpan daftar peserta"}</button>
          {dirty && <p className="text-xs font-medium text-amber-700">Ada perubahan yang belum disimpan.</p>}
        </div>
      )}
      <p className="text-xs text-slate-500">Catatan ketidakhadiran dan pemberitahuan otomatis belum tersedia.</p>
    </section>
  );
}

export function DatabaseRoster({
  options,
  selected,
  currentUserId,
  people,
  directoryError,
}: {
  options: RosterMeetingOption[];
  selected: { meeting: Meeting; canManage: boolean } | null;
  currentUserId: string;
  people: readonly DirectoryPerson[];
  directoryError?: string;
}) {
  const router = useRouter();
  // Disimpan di sini karena editor dibuat ulang setiap versi rapat berubah, termasuk setelah penyimpanannya sendiri.
  const [message, setMessage] = React.useState<Message | null>(null);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Manajemen Peserta Rapat</h1>
        <p className="text-sm text-muted-foreground">Data dari database sesuai hak akses Anda.</p>
      </div>

      {options.length === 0 ? (
        <p role="status" className="rounded-lg border border-dashed border-slate-300 p-6 text-sm text-slate-600">Belum ada rapat yang dapat Anda lihat.</p>
      ) : (
        <div className="space-y-1.5">
          <label htmlFor="roster-meeting" className="text-sm font-medium text-slate-700">Rapat</label>
          <select id="roster-meeting" className={`${control} w-full`} value={selected?.meeting.id ?? ""} onChange={(e) => router.push(`/participants?meeting=${encodeURIComponent(e.target.value)}`)}>
            {options.map((m) => <option key={m.id} value={m.id}>{`${m.date} · ${m.title} (${m.status})`}</option>)}
          </select>
        </div>
      )}

      {directoryError && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{directoryError}</p>}

      {selected && (
        <>
          <RosterEditor key={`${selected.meeting.id}:${selected.meeting.version}`} meeting={selected.meeting} canManage={selected.canManage} currentUserId={currentUserId} people={people} message={message?.meetingId === selected.meeting.id ? message : null} setMessage={setMessage} />
          <Link href={`/meetings/${selected.meeting.id}`} className="text-sm text-blue-700 hover:underline">Buka detail rapat</Link>
        </>
      )}
    </div>
  );
}
