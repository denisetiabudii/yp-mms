"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Plus, Trash2 } from "lucide-react";

import { createMeetingAction, updateMeetingAction } from "@/app/(dashboard)/meetings/actions";
import { labelPeople, type MeetingDirectory } from "@/lib/meeting-data/directory";
import type { Meeting } from "@/lib/meeting-data/model";
import { toWibIso, validateMeetingWrite, type DbClassification, type DbMode, type MeetingWrite } from "@/lib/meeting-data/write";

/**
 * Formulir rapat PRODUKSI: membuat (`meeting_create`) atau, bila `meeting` diberikan, mengubah (`meeting_save`: data,
 * peserta, dan agenda dalam satu transaksi, dengan versi yang diharapkan).
 * Semua orang dan unit dirujuk dengan ID dari database (bukan nama, bukan slug prototipe). Tidak ada "Sampai Selesai"
 * (jam selesai wajib; keputusan terbuka #18). Tidak ada pembatasan unit bagi peserta (PD-10 terbuka).
 * Tidak memakai data dummy dan tidak memakai state atau komponen Mode Demo.
 *
 * Validasi di sini hanya kenyamanan; server dan database memeriksa ulang semuanya.
 */

const control = "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 aria-[invalid=true]:border-red-400";
const area = "min-h-20 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20";
const primary = "inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60";
const secondary = "inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";

type Agenda = { key: number; topic: string; ownerId: string; duration: string };
type FieldErrors = Partial<Record<"title" | "unit" | "date" | "time" | "location" | "link" | "leader" | "agenda" | "reason", string>>;

/** Nilai awal formulir dari rapat database; semua orang dirujuk dengan ID. */
function initialValues(meeting: Meeting | undefined, directory: MeetingDirectory, initialDate: string) {
  if (!meeting) return null;

  const node = meeting.orgNodeId ?? "";
  const parent = directory.units.find((u) => u.id === node || u.sub.some((x) => x.id === node));

  return {
    title: meeting.title,
    purpose: meeting.purpose,
    typeCode: meeting.typeId,
    unitId: parent?.id ?? node,
    subId: parent && parent.id !== node ? node : "",
    unknownUnit: parent ? "" : node,
    classification: meeting.classification.toLowerCase() as DbClassification,
    mode: meeting.mode.toLowerCase() as DbMode,
    location: meeting.location,
    link: meeting.link ?? "",
    date: meeting.date || initialDate,
    start: meeting.startTime,
    end: meeting.endTime,
    leaderId: meeting.leaderId ?? "",
    notetakerId: meeting.notetakerId ?? "",
    moderatorId: meeting.moderatorId ?? "",
    participantIds: meeting.participantIds ?? [],
    agenda: meeting.agenda.map((a, i) => ({ key: i + 1, topic: a.topic, ownerId: meeting.agendaOwnerIds?.[i] ?? "", duration: a.durationMinutes ? String(a.durationMinutes) : "" })),
  };
}

function Field({ id, label, required, error, children }: { id: string; label: string; required?: boolean; error?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium text-slate-700">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </label>
      {children}
      {error && <p id={`${id}-error`} role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function ProductionMeetingForm({ directory, initialDate, meeting }: { directory: MeetingDirectory; initialDate: string; meeting?: Meeting }) {
  const [init] = React.useState(() => initialValues(meeting, directory, initialDate));
  // Versi yang sama dengan isi formulir. Bila halaman dirender ulang dengan data lebih baru, penyimpanan tetap ditolak database.
  const [loadedVersion] = React.useState(meeting?.version ?? 0);
  const people = React.useMemo(() => labelPeople(directory.people), [directory.people]);
  const requestId = React.useRef<string>(crypto.randomUUID());
  const nextKey = React.useRef((init?.agenda.length ?? 1) + 1);

  const [title, setTitle] = React.useState(init?.title ?? "");
  const [purpose, setPurpose] = React.useState(init?.purpose ?? "");
  const [typeCode, setTypeCode] = React.useState(init?.typeCode ?? directory.types[0]?.code ?? "");
  const [unitId, setUnitId] = React.useState(init?.unitId ?? "");
  const [subId, setSubId] = React.useState(init?.subId ?? "");
  const [classification, setClassification] = React.useState<DbClassification>(init?.classification ?? "internal");
  const [mode, setMode] = React.useState<DbMode>(init?.mode ?? "luring");
  const [location, setLocation] = React.useState(init?.location ?? "");
  const [link, setLink] = React.useState(init?.link ?? "");
  const [date, setDate] = React.useState(init?.date ?? initialDate);
  const [start, setStart] = React.useState(init?.start ?? "09:00");
  const [end, setEnd] = React.useState(init?.end ?? "10:00");
  const [leaderId, setLeaderId] = React.useState(init?.leaderId ?? "");
  const [notetakerId, setNotetakerId] = React.useState(init?.notetakerId ?? "");
  const [moderatorId, setModeratorId] = React.useState(init?.moderatorId ?? "");
  const [participantIds, setParticipantIds] = React.useState<string[]>(init?.participantIds ?? []);
  const [filter, setFilter] = React.useState("");
  const [agenda, setAgenda] = React.useState<Agenda[]>(init?.agenda.length ? init.agenda : [{ key: 1, topic: "", ownerId: "", duration: "" }]);
  const [reason, setReason] = React.useState("");
  const [saved, setSaved] = React.useState(false);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [serverError, setServerError] = React.useState("");
  const [created, setCreated] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  const unit = directory.units.find((u) => u.id === unitId);
  const visiblePeople = people.filter((p) => p.label.toLowerCase().includes(filter.trim().toLowerCase()));

  const needsReason =
    !!init &&
    (date !== init.date || start !== init.start || end !== init.end || mode !== init.mode || location.trim() !== init.location || link.trim() !== init.link || classification !== init.classification);

  function validateFields(): FieldErrors {
    const e: FieldErrors = {};

    if (title.trim().length < 3) e.title = "Judul rapat minimal 3 karakter.";
    if (!unitId) e.unit = "Pilih unit penyelenggara.";
    if (!date) e.date = "Tanggal rapat wajib diisi.";
    if (!start || !end) e.time = "Waktu mulai dan selesai wajib diisi.";
    else if (end <= start) e.time = "Waktu selesai harus setelah waktu mulai.";
    if (mode !== "daring" && !location.trim()) e.location = "Lokasi wajib diisi untuk rapat luring/hibrida.";
    if (mode !== "luring" && !link.trim()) e.link = "Tautan rapat wajib diisi untuk rapat daring/hibrida.";
    if (!leaderId) e.leader = "Pimpinan rapat wajib dipilih.";
    if (!agenda.some((a) => a.topic.trim())) e.agenda = "Minimal satu agenda harus diisi.";
    if (needsReason && reason.trim().length < 5) e.reason = "Alasan perubahan wajib diisi (minimal 5 karakter).";

    return e;
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setServerError("");

    const fieldErrors = validateFields();

    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) return;

    const input: MeetingWrite = {
      title,
      purpose,
      typeCode,
      orgNodeId: subId || unitId,
      classification,
      mode,
      location,
      meetingUrl: link,
      startsAt: toWibIso(date, start),
      endsAt: toWibIso(date, end),
      leaderId,
      notetakerId: notetakerId || null,
      moderatorId: moderatorId || null,
      participantIds,
      agenda: agenda.filter((a) => a.topic.trim()).map((a) => ({ topic: a.topic, ownerId: a.ownerId || null, durationMinutes: a.duration.trim() ? Number(a.duration) : null })),
    };
    const invalid = validateMeetingWrite(input);

    if (invalid) {
      setServerError(invalid);

      return;
    }

    startTransition(async () => {
      if (meeting) {
        const updated = await updateMeetingAction(meeting.id, loadedVersion, needsReason ? reason : null, input);

        // Sukses hanya ditampilkan setelah database mengonfirmasi penyimpanan.
        if (updated.ok) setSaved(true);
        else setServerError(updated.error);

        return;
      }

      const result = await createMeetingAction(requestId.current, input);

      if (result.ok) {
        setCreated(result.data.meetingId);
        requestId.current = crypto.randomUUID(); // pengiriman berikutnya adalah rapat baru
      } else {
        setServerError(result.error);
      }
    });
  }

  if (saved && meeting) {
    return (
      <div role="status" className="mx-auto max-w-3xl space-y-4 rounded-xl border border-emerald-200 bg-emerald-50 p-6">
        <p className="flex items-center gap-2 text-base font-semibold text-emerald-900"><CheckCircle2 className="size-5" />Perubahan rapat tersimpan.</p>
        <p className="text-sm text-emerald-900">Data, peserta, dan agenda tersimpan di database. Peserta belum diberi tahu otomatis (notifikasi belum tersedia).</p>
        <Link href={`/meetings/${meeting.id}`} className={primary}>Kembali ke detail rapat</Link>
      </div>
    );
  }

  if (created) {
    return (
      <div role="status" className="mx-auto max-w-3xl space-y-4 rounded-xl border border-emerald-200 bg-emerald-50 p-6">
        <p className="flex items-center gap-2 text-base font-semibold text-emerald-900"><CheckCircle2 className="size-5" />Rapat berhasil dibuat.</p>
        <p className="text-sm text-emerald-900">Rapat tersimpan di database. Peserta ditetapkan dan jejak audit dicatat.</p>
        <div className="flex flex-wrap gap-2">
          <Link href={`/meetings/${created}`} className={primary}>Buka rapat</Link>
          <Link href="/meetings" className={secondary}>Kembali ke daftar</Link>
          <button type="button" className={secondary} onClick={() => { setCreated(null); setTitle(""); setPurpose(""); setParticipantIds([]); setAgenda([{ key: 1, topic: "", ownerId: "", duration: "" }]); }}>Buat rapat lain</button>
        </div>
      </div>
    );
  }

  if (directory.units.length === 0) {
    return <p role="status" className="mx-auto max-w-3xl rounded-lg border border-dashed border-slate-300 p-6 text-sm text-slate-600">Belum ada unit aktif pada struktur organisasi. Minta Super Admin menambahkannya terlebih dahulu.</p>;
  }

  return (
    <form onSubmit={submit} noValidate className="mx-auto max-w-3xl space-y-6" aria-busy={pending}>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{meeting ? "Ubah Rapat" : "Buat Rapat"}</h1>
        <p className="text-sm text-muted-foreground">Rapat disimpan ke database dan diotorisasi di server.</p>
      </div>

      {serverError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{serverError}</p>}

      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <Field id="field-title" label="Judul rapat" required error={errors.title}>
            <input id="field-title" className={control} value={title} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!errors.title} maxLength={200} />
          </Field>
        </div>
        <div className="md:col-span-2">
          <Field id="field-purpose" label="Tujuan">
            <textarea id="field-purpose" className={area} value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={2000} />
          </Field>
        </div>
        <Field id="field-type" label="Jenis rapat" required>
          <select id="field-type" className={control} value={typeCode} onChange={(e) => setTypeCode(e.target.value)}>
            {directory.types.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
          </select>
        </Field>
        <Field id="field-class" label="Klasifikasi" required>
          <select id="field-class" className={control} value={classification} onChange={(e) => setClassification(e.target.value as DbClassification)}>
            <option value="umum">Umum</option>
            <option value="internal">Internal</option>
            <option value="rahasia">Rahasia</option>
          </select>
        </Field>
        <Field id="field-unit" label="Unit penyelenggara" required error={errors.unit}>
          <select id="field-unit" className={control} value={unitId} onChange={(e) => { setUnitId(e.target.value); setSubId(""); }} aria-invalid={!!errors.unit}>
            <option value="">Pilih unit…</option>
            {directory.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            {init?.unknownUnit ? <option value={init.unknownUnit}>Unit saat ini (tidak aktif)</option> : null}
          </select>
        </Field>
        <Field id="field-sub" label="Departemen/divisi">
          <select id="field-sub" className={control} value={subId} onChange={(e) => setSubId(e.target.value)} disabled={!unit || unit.sub.length === 0}>
            <option value="">{unit ? "Seluruh unit / tanpa departemen" : "Pilih unit dahulu"}</option>
            {unit?.sub.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field id="field-date" label="Tanggal (WIB)" required error={errors.date}>
          <input id="field-date" type="date" className={control} value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date} />
        </Field>
        <Field id="field-time" label="Waktu mulai - selesai (WIB)" required error={errors.time}>
          <div className="flex min-w-0 items-center gap-2">
            <input id="field-time" type="time" aria-label="Waktu mulai" className={control} value={start} onChange={(e) => setStart(e.target.value)} aria-invalid={!!errors.time} />
            <span aria-hidden="true">-</span>
            <input type="time" aria-label="Waktu selesai" className={control} value={end} onChange={(e) => setEnd(e.target.value)} aria-invalid={!!errors.time} />
          </div>
        </Field>
        <Field id="field-mode" label="Pelaksanaan" required>
          <select id="field-mode" className={control} value={mode} onChange={(e) => setMode(e.target.value as DbMode)}>
            <option value="luring">Luring</option>
            <option value="daring">Daring</option>
            <option value="hibrida">Hibrida</option>
          </select>
        </Field>
        {mode !== "daring" && (
          <Field id="field-location" label="Lokasi" required error={errors.location}>
            <input id="field-location" className={control} value={location} onChange={(e) => setLocation(e.target.value)} aria-invalid={!!errors.location} maxLength={200} />
          </Field>
        )}
        {mode !== "luring" && (
          <Field id="field-link" label="Tautan rapat" required error={errors.link}>
            <input id="field-link" className={control} value={link} onChange={(e) => setLink(e.target.value)} aria-invalid={!!errors.link} placeholder="https://" maxLength={500} />
          </Field>
        )}
      </div>

      <div className="grid min-w-0 gap-4 md:grid-cols-3">
        <Field id="field-leader" label="Pimpinan rapat" required error={errors.leader}>
          <select id="field-leader" className={control} value={leaderId} onChange={(e) => setLeaderId(e.target.value)} aria-invalid={!!errors.leader}>
            <option value="">Pilih pimpinan…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Field>
        <Field id="field-notetaker" label="Notulis">
          <select id="field-notetaker" className={control} value={notetakerId} onChange={(e) => setNotetakerId(e.target.value)}>
            <option value="">Belum ditetapkan</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Field>
        <Field id="field-moderator" label="Moderator (opsional)">
          <select id="field-moderator" className={control} value={moderatorId} onChange={(e) => setModeratorId(e.target.value)}>
            <option value="">Tanpa moderator</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Field>
      </div>
      {classification === "rahasia" && <p className="text-xs text-amber-800">Rapat Rahasia: Anda harus terlibat sebagai pimpinan, notulis, moderator, atau peserta agar tetap dapat membukanya.</p>}

      <fieldset className="min-w-0 space-y-2">
        <legend className="text-sm font-medium text-slate-700">Peserta ({participantIds.length} dipilih; pimpinan, notulis, dan moderator otomatis ikut)</legend>
        {people.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada pengguna aktif yang dapat dipilih.</p>
        ) : (
          <>
            <input aria-label="Cari peserta" type="search" className={control} placeholder="Cari nama…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <ul className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {visiblePeople.length === 0 && <li className="text-sm text-slate-500">Tidak ada yang cocok.</li>}
              {visiblePeople.map((p) => (
                <li key={p.id}>
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <input type="checkbox" checked={participantIds.includes(p.id)} onChange={(e) => setParticipantIds((cur) => (e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id)))} />
                    <span className="min-w-0 break-words">{p.label}</span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </fieldset>

      <fieldset className="min-w-0 space-y-2">
        <legend className="text-sm font-medium text-slate-700">Agenda <span className="text-red-500">*</span></legend>
        {errors.agenda && <p role="alert" className="text-xs text-red-600">{errors.agenda}</p>}
        {agenda.map((a, index) => (
          <div key={a.key} className="grid min-w-0 gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[1fr_12rem_6rem_auto]">
            <input aria-label={`Topik agenda ${index + 1}`} className={control} placeholder="Topik" value={a.topic} onChange={(e) => setAgenda((cur) => cur.map((x) => (x.key === a.key ? { ...x, topic: e.target.value } : x)))} maxLength={200} />
            <select aria-label={`Pemilik agenda ${index + 1}`} className={control} value={a.ownerId} onChange={(e) => setAgenda((cur) => cur.map((x) => (x.key === a.key ? { ...x, ownerId: e.target.value } : x)))}>
              <option value="">Tanpa pemilik</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <input aria-label={`Durasi agenda ${index + 1} (menit)`} className={control} inputMode="numeric" placeholder="Menit" value={a.duration} onChange={(e) => setAgenda((cur) => cur.map((x) => (x.key === a.key ? { ...x, duration: e.target.value.replace(/\D/g, "") } : x)))} />
            <button type="button" className={secondary} aria-label={`Hapus agenda ${index + 1}`} disabled={agenda.length === 1} onClick={() => setAgenda((cur) => cur.filter((x) => x.key !== a.key))}><Trash2 className="size-4" /></button>
          </div>
        ))}
        <button type="button" className={secondary} onClick={() => setAgenda((cur) => [...cur, { key: nextKey.current++, topic: "", ownerId: "", duration: "" }])}><Plus className="size-4" />Tambah agenda</button>
      </fieldset>

      {needsReason && (
        <Field id="field-reason" label="Alasan perubahan (jadwal, tempat, atau klasifikasi berubah)" required error={errors.reason}>
          <textarea id="field-reason" className={area} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!errors.reason} maxLength={500} />
        </Field>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primary} disabled={pending}>{pending ? "Menyimpan…" : meeting ? "Simpan Perubahan" : "Simpan Rapat"}</button>
        <Link href={meeting ? `/meetings/${meeting.id}` : "/meetings"} className={secondary}>Batal</Link>
      </div>
    </form>
  );
}
