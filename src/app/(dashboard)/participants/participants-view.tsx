"use client";

import * as React from "react";
import Link from "@/components/app-link";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Lock,
  MapPin,
  Plus,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
} from "lucide-react";

import { usePeople } from "@/components/auth/data-source";
import { Badge } from "@/components/ui/badge";
import { useConfirmDialog } from "@/components/feedback/confirm-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { allowedStatuses, attendanceLockReason, NEEDS_REASON, SHOWS_NOTE } from "@/lib/attendance";
import { unsavedNotice } from "@/lib/prototype";
import {
  attendanceStyles,
  formatDate,
  formatTimeRange,
  meetingStatusStyles,
  type AttendanceStatus,
  type Meeting,
  type MeetingParticipant,
} from "@/lib/meetings";
import { unitNameOf, unitOptions } from "@/lib/meeting-units";

const controlClass =
  "h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";
const primaryButton =
  "inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-50";

/** Yang dihitung hadir: hadir fisik, daring, atau terlambat. */
const PRESENT: AttendanceStatus[] = ["Hadir", "Online", "Terlambat"];
type Roster = Record<string, MeetingParticipant[]>;
type Tab = "rapat" | "rekap";

function buildRoster(meetings: Meeting[]): Roster {
  return Object.fromEntries(
    meetings.map((meeting) => [meeting.id, meeting.participants.map((p) => ({ ...p }))]),
  );
}

/** Rapat terdekat yang akan datang; bila tidak ada, yang terbaru. */
function defaultMeetingId(meetings: Meeting[]) {
  const sorted = [...meetings].sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
  const upcoming = sorted.find((m) => m.status === "Dijadwalkan" || m.status === "Berlangsung");

  return (upcoming ?? sorted[sorted.length - 1]).id;
}

type SaveOutcome = { ok: true } | { ok: false; message: string };

/** Simpan daftar peserta dan kehadiran lewat sumbernya (perintah Demo atau fungsi database; hak dijaga di sana). */
export type SaveRoster = (meetingId: string, rows: MeetingParticipant[]) => SaveOutcome | Promise<SaveOutcome>;

/** Sumber database: moderator juga tidak dapat dikeluarkan; catatan hanya bila database dapat menyimpannya. */
export type RosterDatabase = { notesSupported: boolean; initialMeetingId?: string; /** Peran pengguna pada tiap rapat: mengelompokkan daftar rapat. */ roles?: Record<string, string>; /** Nama yang boleh ditambahkan per rapat (lingkup unit penyelenggara). */ allowed?: Record<string, string[]> };

/**
 * Mode Demo: siapa yang boleh mengelola daftar peserta (turunan policy: pengelola rapat dalam cakupan). Tanpa ini (produksi/prototipe)
 * perilaku lama. Peserta biasa hanya boleh mengubah kehadirannya SENDIRI; tombol hapus/tambah dan penyuntingan orang lain disembunyikan.
 */
/**
 * canManage: tambah/hapus peserta dan sunting siapa pun. canFillAttendance: mengisi kehadiran semua peserta TANPA menambah
 * atau menghapus (PRD 7: notulis "melengkapi daftar hadir"). Peserta biasa hanya mengisi barisnya sendiri (PRD 5).
 */
export type RosterAccess = { canManage: (meetingId: string) => boolean; canFillAttendance?: (meetingId: string) => boolean; /** Per orang: boleh diurus pengguna ini (database). */ canEditAttendanceOf?: (meetingId: string, name: string) => boolean; selfName: string };

/** Kelompok rapat menurut peran pengguna, urut dari hak terbesar. */
const ROLE_GROUPS: readonly { key: string; label: string; help: string }[] = [
  { key: "utama", label: "Anda penanggung jawab utama", help: "Anda mengatur kehadiran semua orang, termasuk penanggung jawab lain dan moderator, dan memvalidasinya." },
  { key: "pj", label: "Anda penanggung jawab", help: "Anda mengatur kehadiran peserta yang bukan penanggung jawab atau moderator. Kehadiran penanggung jawab lain dan moderator diatur penanggung jawab utama." },
  { key: "moderator", label: "Anda moderator", help: "Anda mengatur kehadiran peserta yang bukan penanggung jawab atau moderator. Kehadiran penanggung jawab diatur penanggung jawab utama." },
  { key: "pengelola", label: "Anda pengelola rapat", help: "Anda dapat mengelola rapat ini, tetapi kehadiran diatur penanggung jawab atau moderator." },
  { key: "notulis", label: "Anda notulis", help: "Halaman ini hanya informasi bagi Anda. Isi kehadiran Anda sendiri di halaman detail rapat; kehadiran peserta lain diatur penanggung jawab atau moderator." },
  { key: "pimpinan", label: "Anda pimpinan rapat", help: "Halaman ini hanya informasi bagi Anda. Isi kehadiran Anda sendiri di halaman detail rapat; kehadiran peserta lain diatur penanggung jawab atau moderator." },
  { key: "peserta", label: "Anda peserta", help: "Halaman ini hanya informasi bagi Anda. Isi kehadiran Anda sendiri (satu kali) di halaman detail rapat." },
];

type ViewProps = { meetings: Meeting[]; onSave?: SaveRoster; access?: RosterAccess; database?: RosterDatabase };

export function ParticipantsPageView({ meetings, onSave, access, database }: ViewProps) {
  // Gagal-tertutup: tanpa rapat yang boleh dilihat, tidak ada yang ditampilkan.
  if (meetings.length === 0) {
    return <p className="py-16 text-center text-sm text-muted-foreground">Belum ada rapat yang dapat Anda lihat.</p>;
  }

  // key: bila daftar rapat yang terlihat berubah (mis. ganti akun), state dibuat ulang.
  return <ParticipantsView key={meetings.map((m) => m.id).join(",")} meetings={meetings} onSave={onSave} access={access} database={database} />;
}

function ParticipantsView({ meetings, onSave, access, database }: ViewProps) {
  const notesOn = database ? database.notesSupported : true;
  const [saving, setSaving] = React.useState(false);
  const PEOPLE = usePeople();
  const confirm = useConfirmDialog();
  const [saved, setSaved] = React.useState<Roster>(() => buildRoster(meetings));
  const [draft, setDraft] = React.useState<Roster>(() => buildRoster(meetings));
  const [meetingId, setMeetingId] = React.useState(() => (meetings.some((m) => m.id === database?.initialMeetingId) ? database!.initialMeetingId! : defaultMeetingId(meetings)));
  const [tab, setTab] = React.useState<Tab>("rapat");
  const [addName, setAddName] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [notice, setNotice] = React.useState("");
  const [unitFilter, setUnitFilter] = React.useState("all");

  const meeting = meetings.find((m) => m.id === meetingId) as Meeting;
  const rows = draft[meetingId] ?? [];
  const locked = attendanceLockReason(meeting);
  const manage = access ? access.canManage(meetingId) : true; // demo: hanya pengelola yang menambah/menghapus peserta
  // Database: hanya penanggung jawab rapat yang mengubah kehadiran orang lain (bukan notulis atau pemegang izin edit). Demo: pengelola.
  const fillAll = access ? !!access.canFillAttendance?.(meetingId) : manage;
  // Database: peserta lain boleh mengisi barisnya sendiri satu kali (dari "Belum konfirmasi"); setelah tersimpan terkunci.
  // Di database, kehadiran sendiri diisi di halaman detail rapat; di sini peserta biasa hanya melihat informasinya.
  const selfOpen = (row: MeetingParticipant) => !database && row.name === access?.selfName;
  const canEditRow = (row: MeetingParticipant) => (access ? !!access.canEditAttendanceOf?.(meetingId, row.name) || selfOpen(row) : manage);
  const statuses = allowedStatuses(meeting);

  const isDirty = (id: string) => JSON.stringify(draft[id]) !== JSON.stringify(saved[id]);
  const dirty = isDirty(meetingId);

  const count = (...list: AttendanceStatus[]) => rows.filter((r) => list.includes(r.attendance)).length;

  // Database: hanya orang dalam lingkup unit penyelenggara rapat ini yang ditawarkan.
  const scoped = database?.allowed?.[meetingId];
  const candidates = PEOPLE.filter((p) => !rows.some((r) => r.name === p.name) && (!scoped || scoped.includes(p.name)));

  function selectMeeting(id: string) {
    setMeetingId(id);
    setErrors({});
    setNotice("");
  }

  function updateRow(name: string, patch: Partial<MeetingParticipant>) {
    setDraft((current) => ({
      ...current,
      [meetingId]: current[meetingId].map((r) => (r.name === name ? { ...r, ...patch } : r)),
    }));
    setErrors((current) => ({ ...current, [name]: "" }));
    setNotice("");
  }

  function changeStatus(name: string, attendance: AttendanceStatus) {
    // Alasan hanya relevan untuk izin/sakit/tidak hadir; hapus bila tidak lagi relevan.
    updateRow(name, { attendance, ...(SHOWS_NOTE.includes(attendance) ? {} : { note: undefined }) });
  }

  function addParticipant() {
    const person = PEOPLE.find((p) => p.name === addName);

    if (!person) return;

    setDraft((current) => ({
      ...current,
      [meetingId]: [
        ...current[meetingId],
        { name: person.name, position: person.position, attendance: "Belum konfirmasi" },
      ],
    }));
    setAddName("");
    setNotice("");
  }

  function requestRemoveParticipant(name: string) {
    // Mode Demo (onSave ada): minta konfirmasi lebih dulu. Prototipe produksi: perilaku lama (langsung ke draf).
    if (!onSave) {
      removeParticipant(name);
      return;
    }

    confirm.ask({
      title: "Hapus peserta dari daftar?",
      itemLabel: `${name} — ${meeting.title}`,
      warning: "Peserta dikeluarkan dari daftar rapat ini. Perubahan baru tersimpan setelah Anda menekan Simpan; Batalkan perubahan mengembalikannya.",
      confirmLabel: "Hapus Peserta",
      execute: () => removeParticipant(name),
    });
  }

  function removeParticipant(name: string) {
    setDraft((current) => ({
      ...current,
      [meetingId]: current[meetingId].filter((r) => r.name !== name),
    }));
    setNotice("");
  }

  async function save() {
    const found: Record<string, string> = {};

    rows.forEach((row) => {
      // Hanya baris yang boleh diisi pengguna ini yang dituntut beralasan.
      if (notesOn && NEEDS_REASON.includes(row.attendance) && !row.note?.trim() && (!database || canEditRow(row))) {
        found[row.name] = `Alasan wajib diisi untuk status ${row.attendance}.`;
      }
    });

    setErrors(found);

    if (Object.keys(found).length > 0) {
      setNotice("");
      return;
    }

    if (onSave) {
      if (saving) return;

      setSaving(true);
      const outcome = await onSave(meetingId, rows);
      setSaving(false);

      if (!outcome.ok) {
        setNotice(outcome.message);
        return;
      }

      setSaved((current) => ({ ...current, [meetingId]: rows.map((r) => ({ ...r })) }));
      setNotice(database ? "Daftar peserta dan kehadiran tersimpan." : "Daftar peserta dan kehadiran tersimpan di data demo.");
      return;
    }

    // TODO: Server Action — simpan ke tabel meeting_participants + audit_logs,
    // dan tolak bila notulen sudah Disetujui (aturan dijaga di server juga).
    setSaved((current) => ({ ...current, [meetingId]: rows.map((r) => ({ ...r })) }));
    setNotice(unsavedNotice("Daftar peserta dan kehadiran diperbarui."));
  }

  function discard() {
    setDraft((current) => ({ ...current, [meetingId]: saved[meetingId].map((r) => ({ ...r })) }));
    setErrors({});
    setNotice("Perubahan dibatalkan.");
  }

  /* ----------------------- Rekap kehadiran per orang ----------------------- */

  const recap = React.useMemo(() => {
    const finished = meetings.filter(
      (m) => m.status === "Selesai" && (unitFilter === "all" || m.unitId === unitFilter),
    );
    const people = new Map<
      string,
      { name: string; position: string; invited: number; present: number; excused: number; absent: number; pending: number }
    >();

    finished.forEach((m) => {
      (saved[m.id] ?? []).forEach((p) => {
        const entry =
          people.get(p.name) ??
          { name: p.name, position: p.position, invited: 0, present: 0, excused: 0, absent: 0, pending: 0 };

        entry.invited += 1;
        if (PRESENT.includes(p.attendance)) entry.present += 1;
        else if (p.attendance === "Izin" || p.attendance === "Sakit") entry.excused += 1;
        else if (p.attendance === "Tidak hadir") entry.absent += 1;
        else entry.pending += 1;

        people.set(p.name, entry);
      });
    });

    return {
      meetings: finished.length,
      list: [...people.values()].sort((a, b) => b.present / b.invited - a.present / a.invited || a.name.localeCompare(b.name)),
    };
  }, [saved, unitFilter, meetings]);

  const summary = [
    { label: "Diundang", value: rows.length, icon: Users, color: "text-blue-600", bg: "bg-blue-50" },
    { label: "Hadir", value: count(...PRESENT), icon: UserCheck, color: "text-emerald-600", bg: "bg-emerald-50" },
    { label: "Izin / Sakit", value: count("Izin", "Sakit"), icon: Clock3, color: "text-amber-600", bg: "bg-amber-50" },
    { label: "Tidak Hadir", value: count("Tidak hadir"), icon: UserMinus, color: "text-red-600", bg: "bg-red-50" },
    { label: "Belum Konfirmasi", value: count("Belum konfirmasi"), icon: AlertTriangle, color: "text-slate-600", bg: "bg-slate-100" },
  ];

  return (
    <div className="space-y-6">
      {onSave && confirm.dialog}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Manajemen Peserta Rapat</h1>
        <p className="text-sm text-muted-foreground">
          {database
            ? "Revisi kehadiran dan kelola daftar peserta per rapat (penanggung jawab), atau lihat informasinya (peserta). Mengisi kehadiran dilakukan di halaman detail rapat."
            : "Kelola undangan peserta dan catat kehadiran per rapat, serta lihat rekap kehadiran per orang."}
        </p>
      </div>

      <div role="tablist" aria-label="Tampilan peserta" className="flex gap-1.5">
        {(
          [
            ["rapat", "Per Rapat"],
            ["rekap", "Rekap Kehadiran"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              tab === value ? "bg-blue-600 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-blue-50"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "rapat" && (
        <>
          {/* PILIH RAPAT */}
          <Card className="border-card-edge shadow-sm">
            <CardContent className="space-y-3 p-5">
              <label htmlFor="meeting-select" className="text-sm font-medium text-slate-700">Rapat</label>
              <select
                id="meeting-select"
                value={meetingId}
                onChange={(e) => selectMeeting(e.target.value)}
                className={`${controlClass} w-full`}
              >
                {(() => {
                  const sorted = [...meetings].sort((a, b) => `${b.date}${b.startTime}`.localeCompare(`${a.date}${a.startTime}`));
                  const option = (m: Meeting) => (
                    <option key={m.id} value={m.id}>
                      {isDirty(m.id) ? "● " : ""}
                      {m.title} — {formatDate(m.date)} ({m.status})
                    </option>
                  );
                  const roles = database?.roles;

                  // Database: dikelompokkan menurut peran pengguna pada rapat itu, supaya jelas mana yang perlu dikerjakan.
                  if (!roles) return sorted.map(option);

                  return ROLE_GROUPS.map((g) => {
                    const list = sorted.filter((m) => (roles[m.id] ?? "peserta") === g.key);

                    return list.length ? <optgroup key={g.key} label={`${g.label} (${list.length})`}>{list.map(option)}</optgroup> : null;
                  });
                })()}
              </select>
              {database?.roles && (() => {
                const g = ROLE_GROUPS.find((x) => x.key === (database.roles?.[meetingId] ?? "peserta"));

                return g ? <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700"><strong>{g.label}.</strong> {g.help}</p> : null;
              })()}

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-500">
                <span className="flex items-center gap-1.5"><CalendarDays className="size-3.5" />{formatDate(meeting.date)}, {formatTimeRange(meeting.startTime, meeting.endTime)}</span>
                <span className="flex items-center gap-1.5"><MapPin className="size-3.5" />{meeting.location} ({meeting.mode})</span>
                <span>{unitNameOf(meeting)}</span>
                <Badge variant="outline" className={meetingStatusStyles[meeting.status]}>{meeting.status}</Badge>
                <Link href={`/meetings/${meeting.id}`} className="font-medium text-blue-600 hover:underline">Detail rapat</Link>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {summary.map((item) => (
              <Card key={item.label} className="gap-0 border-card-edge shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
            <CardHeader className="flex flex-row items-center justify-between gap-2 py-2.5">
              <p className="text-sm font-medium">{item.label}</p>
              <item.icon className="size-4 shrink-0" />
            </CardHeader>
            <CardContent className="px-5 pt-4 pb-1">
              <p className="text-3xl tracking-tight font-bold">{item.value}</p>
            </CardContent>
              </Card>
            ))}
          </div>

          {!!database && !fillAll && !locked && (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Halaman ini hanya untuk melihat daftar peserta dan kehadirannya. Kehadiran Anda sendiri diisi di <Link href={`/meetings/${meeting.id}`} className="font-medium text-blue-600 hover:underline">halaman detail rapat</Link>; kehadiran peserta lain diatur penanggung jawab atau moderator.
            </p>
          )}
          {!!database && fillAll && !locked && (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Mengisi kehadiran sehari-hari dilakukan di <Link href={`/meetings/${meeting.id}`} className="font-medium text-blue-600 hover:underline">halaman detail rapat</Link>. Halaman ini dipakai untuk merevisi kehadiran dan mengelola daftar peserta.
            </p>
          )}
          {locked && (
            <div role="status" className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
              <Lock className="mt-0.5 size-4 shrink-0" />
              <span>{locked}</span>
            </div>
          )}

          {notice && (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {notice}
            </div>
          )}

          {Object.values(errors).some(Boolean) && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              Lengkapi alasan untuk peserta yang izin atau sakit sebelum menyimpan.
            </div>
          )}

          {/* DAFTAR PESERTA */}
          <Card className="gap-0 overflow-hidden border-card-edge py-0 shadow-sm">
            <CardHeader className="border-b bg-card-header">
              <CardTitle className="text-base">Daftar Peserta ({rows.length})</CardTitle>
              {dirty && <p className="text-xs font-medium text-amber-700">Ada perubahan yang belum disimpan.</p>}
            </CardHeader>

            <CardContent className="p-0">
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel yang dapat digulir">
                <table className="w-full min-w-[820px] text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>
                      <th className="px-5 py-4 text-left font-semibold">Peserta</th>
                      <th className="px-5 py-4 text-left font-semibold">Kehadiran</th>
                      <th className="px-5 py-4 text-left font-semibold">Alasan / catatan</th>
                      <th className="px-5 py-4 text-center font-semibold">Aksi</th>
                    </tr>
                  </thead>

                  <tbody>
                    {rows.map((row) => {
                      const isLeader = row.name === meeting.leader;
                      const isNotetaker = row.name === meeting.notetaker;
                      const protectedRow = isLeader || isNotetaker || (!!database && row.name === meeting.moderator);
                      const noteId = `note-${row.name.replace(/\s+/g, "-")}`;

                      return (
                        <tr key={row.name} className="border-t border-slate-100 align-top transition hover:bg-(--identity-soft)">
                          <td className="px-5 py-4">
                            <p className="font-semibold text-slate-800">{row.name}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{row.position}</p>
                            <div className="mt-1 flex gap-1.5">
                              {isLeader && <Badge variant="outline" className="border-purple-200 bg-purple-50 text-purple-700">Pimpinan</Badge>}
                              {isNotetaker && <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-700">Notulis</Badge>}
                            </div>
                          </td>

                          <td className="px-5 py-4">
                            {canEditRow(row) && (
                            <select
                              aria-label={`Kehadiran ${row.name}`}
                              value={row.attendance}
                              onChange={(e) => changeStatus(row.name, e.target.value as AttendanceStatus)}
                              disabled={!!locked}
                              className={`${controlClass} h-8 text-xs`}
                            >
                              {statuses.map((s) => (<option key={s} value={s}>{s}</option>))}
                            </select>
                            )}
                            <div className="mt-1.5">
                              <Badge variant="outline" className={attendanceStyles[row.attendance]}>{row.attendance}</Badge>
                            </div>
                          </td>

                          <td className="px-5 py-4">
                            {notesOn && SHOWS_NOTE.includes(row.attendance) ? (
                              <>
                                <label htmlFor={noteId} className="sr-only">Alasan {row.name}</label>
                                {canEditRow(row) ? (
                                <Input
                                  id={noteId}
                                  value={row.note ?? ""}
                                  onChange={(e) => updateRow(row.name, { note: e.target.value })}
                                  readOnly={!!locked}
                                  placeholder={NEEDS_REASON.includes(row.attendance) ? "Alasan (wajib)" : "Alasan (opsional)"}
                                  aria-invalid={!!errors[row.name]}
                                  aria-describedby={errors[row.name] ? `${noteId}-error` : undefined}
                                  maxLength={200}
                                />
                                ) : (
                                  <p className="text-xs text-slate-600">{row.note || "\u2014"}</p>
                                )}
                                {errors[row.name] && (
                                  <p id={`${noteId}-error`} role="alert" className="mt-1 text-xs text-red-600">{errors[row.name]}</p>
                                )}
                              </>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>

                          <td className="px-5 py-4 text-center">
                            {manage ? (
                            <button
                              type="button"
                              onClick={() => requestRemoveParticipant(row.name)}
                              disabled={!!locked || protectedRow || meeting.status === "Selesai" || (!!database && meeting.status !== "Dijadwalkan")}
                              aria-label={`Hapus ${row.name} dari daftar peserta`}
                              title={
                                protectedRow
                                  ? "Pimpinan dan notulis tidak dapat dihapus"
                                  : meeting.status === "Selesai"
                                    ? "Rapat sudah selesai; peserta tidak dihapus agar riwayat utuh"
                                    : "Hapus dari daftar"
                              }
                              className="inline-flex size-8 items-center justify-center rounded-lg transition disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent btn-danger"
                            >
                              <Trash2 className="size-4" />
                            </button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}

                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-12 text-center text-muted-foreground">Belum ada peserta pada rapat ini.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col gap-3 border-t bg-slate-50/70 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                {manage ? (
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="add-participant" className="sr-only">Tambah peserta</label>
                  <select
                    id="add-participant"
                    value={addName}
                    onChange={(e) => setAddName(e.target.value)}
                    disabled={!!locked || candidates.length === 0}
                    className={`${controlClass} w-64`}
                  >
                    <option value="">{candidates.length === 0 ? "Semua pengguna sudah diundang" : "Tambah peserta…"}</option>
                    {candidates.map((p) => (<option key={p.id} value={p.name}>{p.name} — {p.position}</option>))}
                  </select>
                  <button type="button" onClick={addParticipant} disabled={!addName || !!locked} className={`${secondaryButton} btn-create`}>
                    <Plus className="size-4" />
                    Tambah
                  </button>
                </div>
                ) : (
                  <p className="text-xs text-muted-foreground">{database && meeting.status !== "Dijadwalkan" ? "Peserta tidak dapat ditambah atau dihapus setelah rapat dimulai; kehadiran masih dapat diisi." : database ? "Daftar peserta dikelola oleh penanggung jawab rapat." : "Anda dapat memperbarui kehadiran Anda sendiri. Daftar peserta dikelola oleh pengelola rapat."}</p>
                )}

                {/* Database: peserta biasa hanya melihat; tombol simpan hanya untuk yang berhak merevisi. */}
                {(!database || fillAll || manage) && (
                <div className="flex gap-2">
                  <button type="button" onClick={discard} disabled={!dirty} className={`${secondaryButton} btn-neutral`}>Batalkan perubahan</button>
                  <button type="button" onClick={save} disabled={!dirty || !!locked || saving} className={`${primaryButton} btn-primary`}>
                    <CheckCircle2 className="size-4" />
                    Simpan
                  </button>
                </div>
                )}
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {tab === "rekap" && (
        <Card className="gap-0 overflow-hidden border-card-edge py-0 shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">Rekap Kehadiran per Orang</CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  Dihitung dari {recap.meetings} rapat berstatus Selesai. Hadir = hadir, online, atau terlambat.
                </p>
              </div>

              <select aria-label="Saring unit" value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)} className={controlClass}>
                <option value="all">Semua Unit</option>
                {unitOptions(meetings).map((u) => (<option key={u.id} value={u.id}>{u.name}</option>))}
              </select>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel yang dapat digulir">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-5 py-4 text-left font-semibold">Nama</th>
                    <th className="px-5 py-4 text-center font-semibold">Diundang</th>
                    <th className="px-5 py-4 text-center font-semibold">Hadir</th>
                    <th className="px-5 py-4 text-center font-semibold">Izin / Sakit</th>
                    <th className="px-5 py-4 text-center font-semibold">Tidak Hadir</th>
                    <th className="px-5 py-4 text-left font-semibold">Tingkat Kehadiran</th>
                  </tr>
                </thead>

                <tbody>
                  {recap.list.map((p) => {
                    const rate = Math.round((p.present / p.invited) * 100);

                    return (
                      <tr key={p.name} className="border-t border-slate-100 transition hover:bg-(--identity-soft)">
                        <td className="px-5 py-3">
                          <p className="font-medium text-slate-800">{p.name}</p>
                          <p className="text-xs text-muted-foreground">{p.position}</p>
                        </td>
                        <td className="px-5 py-3 text-center text-slate-600">{p.invited}</td>
                        <td className="px-5 py-3 text-center text-slate-600">{p.present}</td>
                        <td className="px-5 py-3 text-center text-slate-600">{p.excused}</td>
                        <td className="px-5 py-3 text-center text-slate-600">{p.absent}</td>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            <div
                              role="progressbar"
                              aria-valuenow={rate}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`Tingkat kehadiran ${p.name}`}
                              className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200"
                            >
                              <div className={`h-full rounded-full ${rate >= 75 ? "bg-emerald-500" : rate >= 50 ? "bg-amber-500" : "bg-red-500"}`} style={{ width: `${rate}%` }} />
                            </div>
                            <span className="text-xs font-medium text-slate-600">{rate}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {recap.list.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-muted-foreground">Belum ada rapat selesai pada unit ini.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <p className="text-xs text-muted-foreground">
        Daftar peserta dikelola oleh pengelola rapat dalam cakupannya. Notulis rapat dapat mengisi kehadiran semua peserta tetapi tidak dapat menambah atau menghapus peserta. Peserta lain hanya mengisi kehadirannya sendiri. {database ? "Pembatasan hak ini ditegakkan oleh database." : "Pembatasan hak ini ditegakkan oleh aturan Mode Demo; di produksi akan ditegakkan di server."}{database && !database.notesSupported ? " Catatan ketidakhadiran belum diaktifkan di lingkungan ini." : ""}
      </p>
    </div>
  );
}