"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { toast as sonner } from "sonner";
import Link from "@/components/plain-link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, Plus, Trash2 } from "lucide-react";

import { useToast } from "@/components/feedback/toast-provider";
import { createMeetingAction, updateMeetingAction } from "@/app/(dashboard)/meetings/actions";
import { closeWorkDraftAction, saveWorkDraftAction } from "@/app/(dashboard)/work-drafts/actions";
import { scheduleRequestAction } from "@/app/(dashboard)/pengajuan-rapat/actions";
import { OrgPeoplePicker } from "@/components/meetings/org-people-picker";
import { RequiredAttendees } from "@/components/meetings/required-attendees";
import { PersonCombobox } from "@/components/meetings/person-combobox";
import { ScopeCheckboxList } from "@/components/meetings/meeting-scope-card";
import { saveMeetingScopeAction } from "@/app/(dashboard)/meetings/scope-actions";
import { scopeOptionsBelow } from "@/lib/scope-options";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { labelPeople, organizerChoices, type MeetingDirectory } from "@/lib/meeting-data/directory";
import type { Meeting } from "@/lib/meeting-data/model";
import { usePrototypeViewer } from "@/components/auth/viewer-provider";
import { unstable_rethrow } from "next/navigation";
import { emptyLevelNames, groupAllPeopleByOrg, levelQuorumsFor, type OrgNodeLite, subtreeIds } from "@/domain/org-selection";
import { directoryTree, participantScope } from "@/lib/participant-scope";
import { MEETING_FIELD_ORDER, type MeetingFieldErrors } from "@/domain/validation";
import { meetingFormSchema, needsChangeReason, type MeetingFormValues } from "@/lib/meeting-data/form-schema";
import { firstInvalid, focusField, meetingErrorField } from "@/lib/form-focus";
import { describeMeetingChanges } from "@/lib/meetings";

import { MeetingCreated } from "./meeting-created";
import { DRAFT_AUTOSAVE_MS, isBlankDraft, type MeetingDraftPayload } from "@/lib/work-drafts/model";
import { toWibIso, validateMeetingWrite, type DbClassification, type DbMode, type MeetingWrite } from "@/lib/meeting-data/write";

/**
 * Formulir rapat PRODUKSI: membuat (`meeting_create`) atau, bila `meeting` diberikan, mengubah (`meeting_save`: data,
 * peserta, dan agenda dalam satu transaksi, dengan versi yang diharapkan).
 * Semua orang dan unit dirujuk dengan ID dari database (bukan nama, bukan slug prototipe). Jam selesai boleh "Sampai
 * Selesai". Tidak ada pembatasan unit bagi peserta (PD-10 terbuka); daftar hanya dikelompokkan menurut organisasi.
 * Susunan bagian sama dengan formulir Mode Demo. Tidak memakai data dummy dan tidak memakai state Mode Demo.
 *
 * Validasi di sini hanya kenyamanan; server dan database memeriksa ulang semuanya.
 */

const control = "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 aria-[invalid=true]:border-red-400";
const area = "min-h-20 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20";
const primary = "inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium disabled:opacity-60 btn-primary";
const secondary = "inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium";

type Agenda = { key: number; topic: string; ownerId: string; duration: string };
type FieldErrors = MeetingFieldErrors & Partial<Record<"notetaker" | "moderator" | "participants" | "purpose" | "typeId", string>>;

/** Urutan logis formulir: galat pertama menurut urutan ini yang difokuskan. */
const FIELD_ORDER = [...MEETING_FIELD_ORDER.filter((k) => k !== "reason"), "typeId", "notetaker", "moderator", "participants", "purpose", "reason"] as const;
const FIELD_ID: Record<string, string> = { title: "field-title", typeId: "field-type", unitId: "field-unit", date: "field-date", startTime: "field-time", endTime: "field-endtime", location: "field-location", link: "field-link", leader: "field-leader", notetaker: "field-notetaker", moderator: "field-moderator", participants: "field-participants", agenda: "field-agenda", purpose: "field-purpose", reason: "field-reason" };


/** Nilai awal formulir dari rapat database; semua orang dirujuk dengan ID. */
function initialValues(meeting: Meeting | undefined, directory: MeetingDirectory, initialDate: string) {
  if (!meeting) return null;

  const node = meeting.orgNodeId ?? "";
  const isGroup = !!directory.group && node === directory.group.id;
  const parent = directory.units.find((u) => u.id === node || u.sub.some((x) => x.id === node));

  return {
    title: meeting.title,
    purpose: meeting.purpose,
    typeCode: meeting.typeId,
    unitId: parent?.id ?? node,
    subId: parent && parent.id !== node ? node : "",
    unknownUnit: parent || isGroup ? "" : node,
    classification: meeting.classification.toLowerCase() as DbClassification,
    mode: meeting.mode.toLowerCase() as DbMode,
    location: meeting.location,
    link: meeting.link ?? "",
    date: meeting.date || initialDate,
    start: meeting.startTime,
    end: meeting.endTime,
    endMode: (meeting.endTime ? "fixed" : "open") as "fixed" | "open",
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
      {React.isValidElement(children) && error ? React.cloneElement(children as React.ReactElement<Record<string, unknown>>, { "aria-describedby": `${id}-error`, "aria-invalid": true }) : children}
      {error && <p id={`${id}-error`} role="alert" className="text-xs font-medium text-red-700">{error}</p>}
    </div>
  );
}

/** Draf yang dipulihkan menimpa nilai awal; orang dan unit yang tidak ada lagi di direktori dikosongkan, bukan dipercaya. */
function applyDraft(base: ReturnType<typeof initialValues>, draft: MeetingDraftPayload, directory: MeetingDirectory, initialDate: string) {
  const knownPeople = new Set(directory.people.map((p) => p.id));
  const person = (id: string) => (knownPeople.has(id) ? id : "");
  const unit = directory.units.find((u) => u.id === draft.unitId) || (!!directory.group && directory.group.id === draft.unitId) ? draft.unitId : "";
  const sub = unit && directory.units.find((u) => u.id === unit)?.sub.some((x) => x.id === draft.subId) ? draft.subId : "";

  return {
    ...(base ?? { unknownUnit: "" }),
    title: draft.title,
    purpose: draft.purpose,
    typeCode: directory.types.some((t) => t.code === draft.typeCode) ? draft.typeCode : (directory.types[0]?.code ?? ""),
    unitId: unit,
    subId: sub,
    classification: (["umum", "internal", "rahasia"].includes(draft.classification) ? draft.classification : "internal") as DbClassification,
    mode: (["luring", "daring", "hybrid"].includes(draft.mode) ? draft.mode : "luring") as DbMode,
    location: draft.location,
    link: draft.link,
    date: draft.date || initialDate,
    start: draft.start || "09:00",
    end: draft.end,
    endMode: draft.endMode,
    leaderId: person(draft.leaderId),
    notetakerId: person(draft.notetakerId),
    moderatorId: person(draft.moderatorId),
    participantIds: draft.participantIds.filter((id) => knownPeople.has(id)),
    agenda: draft.agenda.length ? draft.agenda.map((a, i) => ({ key: i + 1, topic: a.topic, ownerId: person(a.ownerId), duration: a.duration })) : [{ key: 1, topic: "", ownerId: "", duration: "" }],
  } as NonNullable<ReturnType<typeof initialValues>>;
}

type RestoredDraft = { id: string; version: number; payload: MeetingDraftPayload };

/** Pengajuan rapat lintas unit yang sedang dijadwalkan oleh tingkat grup. */
export type FromRequest = { id: string; title: string; purpose: string; groupId: string; requesterId: string; unitIds: string[]; date: string; start: string };

/** Satu toast untuk kegagalan menyimpan rapat, supaya dapat ditutup otomatis setelah diperbaiki. */
const SAVE_TOAST = "meeting-save";

export function ProductionMeetingForm({ directory, initialDate, meeting, draft, request }: { directory: MeetingDirectory; initialDate: string; meeting?: Meeting; draft?: RestoredDraft; request?: FromRequest }) {
  const viewer = usePrototypeViewer();
  const [init] = React.useState(() => {
    const base = initialValues(meeting, directory, initialDate);

    if (request) {
      const blank = applyDraft(base, { title: request.title, purpose: request.purpose, typeCode: "", unitId: request.groupId, subId: "", classification: "internal", mode: "luring", location: "", link: "", date: request.date, start: request.start, end: "", endMode: "open", leaderId: "", notetakerId: "", moderatorId: "", participantIds: [request.requesterId], reason: "", agenda: [] }, directory, request.date || initialDate);

      return blank;
    }

    return draft ? applyDraft(base, draft.payload, directory, initialDate) : base;
  });
  // Versi yang sama dengan isi formulir. Bila halaman dirender ulang dengan data lebih baru, penyimpanan tetap ditolak database.
  const [loadedVersion] = React.useState(meeting?.version ?? 0);
  const people = React.useMemo(() => labelPeople(directory.people), [directory.people]);
  const router = useRouter();
  const toast = useToast();
  const requestId = React.useRef<string>(crypto.randomUUID());
  const nextKey = React.useRef((init?.agenda.length ?? 1) + 1);

  const [teamId, setTeamId] = React.useState("");
  const [teamNote, setTeamNote] = React.useState("");
  // Isian formulir dikelola React Hook Form; aturan dari skema Zod yang memakai aturan bisnis yang sama dengan Demo (PRD §11).
  // Alasan perubahan hanya untuk MENGUBAH rapat (bukan draf rapat baru yang dipulihkan).
  // Pembanding "apa yang berubah" adalah rapat yang TERSIMPAN, bukan draf yang dipulihkan: setelah draf dipulihkan, isian sama
  // dengan draf, sehingga membandingkan dengan draf menyembunyikan kolom alasan padahal database tetap memintanya.
  const [stored] = React.useState(() => (meeting ? initialValues(meeting, directory, initialDate) : null));
  const schema = React.useMemo(() => meetingFormSchema(stored), [stored]);
  const form = useForm<MeetingFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: init?.title ?? "",
      purpose: init?.purpose ?? "",
      typeCode: init?.typeCode ?? directory.types[0]?.code ?? "",
      unitId: init?.unitId ?? "",
      subId: init?.subId ?? "",
      classification: init?.classification ?? "internal",
      mode: init?.mode ?? "luring",
      location: init?.location ?? "",
      link: init?.link ?? "",
      date: init?.date ?? initialDate,
      start: init?.start ?? "09:00",
      end: init ? init.end : "10:00",
      endMode: init?.endMode ?? "fixed",
      leaderId: init?.leaderId ?? "",
      notetakerId: init?.notetakerId ?? "",
      moderatorId: init?.moderatorId ?? "",
      participantIds: init?.participantIds ?? [],
      agenda: init?.agenda.length ? init.agenda : [{ key: 1, topic: "", ownerId: "", duration: "" }],
      reason: "",
    },
  });
  const values = useWatch({ control: form.control }) as MeetingFormValues;
  const { title, purpose, typeCode, unitId, subId, classification, mode, location, link, date, start, end, endMode, leaderId, notetakerId, moderatorId, participantIds, agenda, reason } = values;
  const update = <K extends keyof MeetingFormValues>(name: K, next: MeetingFormValues[K] | ((current: MeetingFormValues[K]) => MeetingFormValues[K])) => {
    form.setValue(name, (typeof next === "function" ? (next as (c: MeetingFormValues[K]) => MeetingFormValues[K])(form.getValues(name)) : next) as never, { shouldDirty: true });
    // Seluruh formulir divalidasi ulang: nama galat (leader, startTime, participants) tidak sama dengan nama isian (leaderId, start,
    // participantIds), jadi validasi per isian tidak pernah menghapusnya.
    if (form.formState.isSubmitted) void form.trigger();
  };
  const setTitle = (v: string) => update("title", v);
  const setPurpose = (v: string) => update("purpose", v);
  const setTypeCode = (v: string) => update("typeCode", v);
  const setUnitId = (v: string) => update("unitId", v);
  const setSubId = (v: string) => update("subId", v);
  const setClassification = (v: DbClassification) => update("classification", v);
  const setMode = (v: DbMode) => update("mode", v);
  const setLocation = (v: string) => update("location", v);
  const setLink = (v: string) => update("link", v);
  const setDate = (v: string) => update("date", v);
  const setStart = (v: string) => update("start", v);
  const setEnd = (v: string) => update("end", v);
  const setEndMode = (v: "fixed" | "open") => update("endMode", v);
  const setLeaderId = (v: string) => update("leaderId", v);
  const setNotetakerId = (v: string) => update("notetakerId", v);
  const setModeratorId = (v: string) => update("moderatorId", v);
  const setParticipantIds = (v: string[] | ((c: string[]) => string[])) => update("participantIds", v);
  // Pembuat rapat baru otomatis ikut sebagai peserta dan dihitung memenuhi kuorum; tidak perlu memilih dirinya sendiri.
  // Saat mengubah rapat: pembuat yang masih tercatat sebagai peserta tetap terkunci ikut (seperti saat membuat), supaya tidak
  // tercabut tanpa sengaja. Yang sudah keluar dari daftar sebelumnya tidak dipaksa masuk lagi.
  const storedCreatorId = meeting?.createdById && (meeting.participantIds ?? []).includes(meeting.createdById) && directory.people.some((p) => p.id === meeting.createdById) ? meeting.createdById : "";
  const creatorId = meeting ? storedCreatorId : viewer && directory.people.some((p) => p.id === viewer.id) ? viewer.id : "";
  const creatorIsViewer = !!viewer && creatorId === viewer.id;
  const setAgenda = (v: Agenda[] | ((c: Agenda[]) => Agenda[])) => update("agenda", v);
  const setReason = (v: string) => update("reason", v);
  const [saved, setSaved] = React.useState(false);
  // Galat per isian (kunci logis yang sama dengan Demo: title, unitId, startTime, leader, agenda, reason, …).
  const errors = Object.fromEntries(Object.entries(form.formState.errors).map(([k, e]) => [k, (e as { message?: string; root?: { message?: string } } | undefined)?.message ?? (e as { root?: { message?: string } } | undefined)?.root?.message])) as FieldErrors;
  const [serverError, setServerError] = React.useState("");
  const [created, setCreated] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  // Simpan otomatis ke server (pekerjaan belum selesai). Hanya setelah ada isian; dua tab tidak saling menimpa (versi).
  const draftPayload: MeetingDraftPayload = {
    title, purpose, typeCode, unitId, subId, classification, mode, location, link, date, start, end, endMode, leaderId, notetakerId, moderatorId, participantIds, reason,
    agenda: agenda.map((a) => ({ topic: a.topic, ownerId: a.ownerId, duration: a.duration })),
  };
  const snapshot = JSON.stringify(draftPayload);
  const auto = React.useRef<{ id: string | null; version: number | null; last: string | null; busy: boolean; stopped: boolean }>({ id: draft?.id ?? null, version: draft?.version ?? null, last: null, busy: false, stopped: false });
  const [autoTick, setAutoTick] = React.useState(0);
  const [draftNote, setDraftNote] = React.useState<{ tone: "ok" | "warn"; text: string } | null>(null);

  React.useEffect(() => {
    const state = auto.current;

    // Nilai pertama (formulir baru dibuka, belum diubah) adalah acuan; hanya perubahan sesudahnya yang disimpan.
    if (state.last === null) {
      state.last = draft ? JSON.stringify(draft.payload) : snapshot;

      return;
    }
    if (saved || created || state.stopped || snapshot === state.last) return;

    const timer = setTimeout(async () => {
      // Tidak menyimpan draf saat atau setelah formulir dikirim (mencegah draf baru tepat setelah rapat dibuat).
      if (state.busy || state.stopped) return;
      if (!state.id && isBlankDraft(JSON.parse(snapshot) as MeetingDraftPayload)) return;

      state.busy = true;

      const result = await saveWorkDraftAction({ id: state.id, kind: meeting ? "meeting_edit" : "meeting_new", subjectId: meeting?.id ?? null, version: state.version, payload: JSON.parse(snapshot) as Record<string, unknown> });

      state.busy = false;

      if (result.ok) {
        state.id = result.id;
        state.version = result.version;
        state.last = snapshot;
        setDraftNote({ tone: "ok", text: `Draf tersimpan otomatis di server (${new Intl.DateTimeFormat("id-ID", { timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date())} WIB).` });
      } else if (result.conflict || result.ended) {
        state.stopped = true;
        setDraftNote({ tone: "warn", text: result.ended ? "Sesi atau hak akses Anda berubah: perubahan terakhir mungkin belum tersimpan. Draf yang sudah tersimpan dapat dilanjutkan setelah masuk kembali." : result.error });
      } else {
        setDraftNote({ tone: "warn", text: result.error });
      }

      setAutoTick((n) => n + 1);
    }, DRAFT_AUTOSAVE_MS);

    return () => clearTimeout(timer);
  }, [snapshot, saved, created, autoTick, draft, meeting]);

  /** Setelah rapat benar-benar tersimpan: draf ditutup (isinya dikosongkan di server). */
  function finishDraft() {
    const id = auto.current.id;

    auto.current.id = null;
    auto.current.version = null;
    if (id) void closeWorkDraftAction(id, "resumed");
  }

  const unit = directory.units.find((u) => u.id === unitId);
  // Penyelenggara dibatasi pada node yang boleh dipakai pengguna (cakupan role pengelola); penyelenggara rapat yang sedang diubah selalu ikut.
  const choices = React.useMemo(() => organizerChoices(directory, [meeting?.orgNodeId ?? ""]), [directory, meeting?.orgNodeId]);
  const subChoices = choices.subsOf(unitId);
  const unitIsChoice = !unit || choices.unitSelectable(unit.id);
  // Tidak berhak atas seluruh unit dan hanya satu departemen/divisi yang boleh: langsung terpilih, tidak perlu memilih apa pun.
  const onlySubId = !unitIsChoice && subChoices.length === 1 ? subChoices[0].id : "";
  const { setValue } = form;

  React.useEffect(() => {
    if (onlySubId && !subId) setValue("subId", onlySubId, { shouldDirty: true });
  }, [onlySubId, subId, setValue]);
  // Cakupan rapat (Tahap E): departemen/divisi di bawah node pemilik yang ikut menyertakan rapat. Hanya saat membuat; rapat Rahasia tidak memakainya.
  const [scopeIds, setScopeIds] = React.useState<string[]>(request?.unitIds ?? []);
  const ownerNode = subId || unitId;
  const scopeOptions = React.useMemo(
    () =>
      scopeOptionsBelow(
        [
          ...(directory.group ? [{ id: directory.group.id, name: directory.group.name, kind: "grup", parentId: null }] : []),
          ...directory.units.flatMap((u) => [{ id: u.id, name: u.name, kind: "unit", parentId: directory.group?.id ?? null }, ...u.sub.map((x) => ({ id: x.id, name: x.name, kind: x.kind, parentId: x.parentId ?? u.id }))]),
        ],
        ownerNode,
      ),
    [directory, ownerNode],
  );
  const scopeValid = React.useMemo(() => scopeIds.filter((id) => scopeOptions.some((o) => o.id === id)), [scopeIds, scopeOptions]);
  const [filter, setFilter] = React.useState("");
  const effectiveEnd = endMode === "open" ? "" : end;

  // Pilihan orang pada dropdown (pimpinan, notulis, moderator, pemilik agenda): dikelompokkan per node, tanpa saringan pencarian peserta.
  const pickGroups = React.useMemo(() => {
    const nodes: OrgNodeLite[] = directory.units.flatMap((u) => [
      { id: u.id, name: u.name, kind: "unit", parentId: null },
      ...u.sub.map((x) => ({ id: x.id, name: x.name, kind: x.kind, parentId: x.parentId ?? u.id })),
    ]);

    return groupAllPeopleByOrg(nodes, directory.people.map((p) => ({ id: p.id, name: p.name, position: p.position, orgNodeIds: p.orgNodeIds ?? [] })), unitId);
  }, [directory, unitId]);
  // Peta struktur untuk menentukan lingkup; node atasan diambil dari unit karena tidak semua pembuat melihat grup.
  const ownerNodeId = subId || unitId;
  const orgTree = React.useMemo(() => directoryTree(directory), [directory]);
  const organizer = orgTree.find((n) => n.id === ownerNodeId);
  const allowedIds = React.useMemo(() => participantScope(directory, ownerNodeId), [directory, ownerNodeId]);
  // Sebelum unit penyelenggara dipilih belum ada cakupan, jadi belum ada orang yang ditawarkan.
  const comboSource = React.useMemo(() => (ownerNodeId ? pickGroups.map((g) => ({ ...g, people: g.people.filter((p) => allowedIds.has(p.id)) })).filter((g) => g.people.length > 0) : []), [pickGroups, allowedIds, ownerNodeId]);

  // Kelompok untuk kotak pilih orang: judulnya menyebut unitnya, bukan "Langsung di unit".
  const comboGroups = React.useMemo(() => {
    const unitName = directory.units.find((u) => u.id === unitId)?.name ?? "Unit penyelenggara";

    return comboSource.map((g) => ({
      label: g.label === "Langsung di unit" ? `${unitName} · tingkat unit` : g.label.replace("Langsung di unit", "tingkat unit"),
      items: g.people.map((p) => ({ id: p.id, name: p.name, position: p.position })),
    }));
  }, [directory.units, comboSource, unitId]);
  // CEO pengendali, bukan pelaksana: tidak ditawarkan sebagai notulis.
  // Rapat Umum baru: semua orang di unit penyelenggara beserta turunannya otomatis diundang (CEO tidak termasuk; ia sudah melihat semua).
  const inviteAll = !meeting && classification === "umum" && !!ownerNodeId;
  const everyoneIds = React.useMemo(() => {
    if (!ownerNodeId) return [];
    const inside = subtreeIds(orgTree, ownerNodeId);

    return directory.people.filter((p) => !p.isCeo && (p.orgNodeIds ?? []).some((id) => inside.has(id))).map((p) => p.id);
  }, [directory.people, orgTree, ownerNodeId]);
  const notetakerGroups = React.useMemo(() => {
    const ceos = new Set(directory.people.filter((p) => p.isCeo).map((p) => p.id));

    // Dikenali sejak unit dipilih: semua orang dalam lingkup unit. Notulis otomatis ikut sebagai peserta (database yang menjamin),
    // jadi tidak perlu memilih peserta lebih dulu.
    return comboGroups.map((g) => ({ ...g, items: g.items.filter((p) => !ceos.has(p.id)) })).filter((g) => g.items.length > 0);
  }, [comboGroups, directory.people]);

  // Rapat wajib menyertakan minimal tiga pengguna dari SETIAP tingkat di atas penyelenggara, sampai grup (semua yang ada bila kurang dari tiga). Database menegakkan; ini hanya pemberitahuan.
  const levelNodes = React.useMemo<OrgNodeLite[]>(() => directory.units.flatMap((u) => [
    ...(u.parent ? [{ id: u.parent.id, name: u.parent.name, kind: "grup", parentId: null }] : []),
    { id: u.id, name: u.name, kind: "unit", parentId: u.parent?.id ?? null },
    ...u.sub.map((x) => ({ id: x.id, name: x.name, kind: x.kind, parentId: x.parentId ?? u.id })),
  ]), [directory]);
  const emptyLevels = React.useMemo(() => (ownerNode ? emptyLevelNames(levelNodes, directory.people.map((p) => ({ id: p.id, name: p.name, position: p.position, orgNodeIds: p.orgNodeIds ?? [], isCeo: p.isCeo })), ownerNode) : []), [directory, levelNodes, ownerNode]);
  const quorums = React.useMemo(() => {
    if (!ownerNode) return [];

    const nodes = levelNodes;

    return levelQuorumsFor(nodes, directory.people.map((p) => ({ id: p.id, name: p.name, position: p.position, orgNodeIds: p.orgNodeIds ?? [], isCeo: p.isCeo })), ownerNode, [...participantIds, leaderId, notetakerId, moderatorId, creatorId].filter(Boolean));
  }, [directory, levelNodes, ownerNode, participantIds, leaderId, notetakerId, moderatorId, creatorId]);

  // Orang di tingkat atas penyelenggara ditampilkan di bagiannya sendiri, jadi tidak diulang di daftar peserta lain.
  const requiredLevels = quorums.map((quorum) => ({ quorum, people: directory.people.filter((p) => !p.isCeo && (p.orgNodeIds ?? []).includes(quorum.nodeId)).sort((a, b) => a.name.localeCompare(b.name, "id")) }));
  const requiredIds = new Set(requiredLevels.flatMap((level) => level.people.map((p) => p.id)));
  const roleOf = (id: string) => (id === leaderId ? "pimpinan rapat" : id === notetakerId ? "notulis" : id === moderatorId ? "moderator" : id === creatorId ? "pembuat rapat (penanggung jawab awal)" : undefined);
  // Yang sudah ikut karena jabatan rapat (atau sebagai pembuat) tidak ditawarkan lagi di "Peserta lain": daftar itu hanya untuk yang belum dipilih.
  const autoIds = new Set([leaderId, notetakerId, moderatorId, creatorId].filter(Boolean));
  const otherGroups = comboSource.map((g) => ({ ...g, people: g.people.filter((p) => !requiredIds.has(p.id) && !autoIds.has(p.id)) })).filter((g) => g.people.length > 0);
  const otherSelected = participantIds.filter((id) => !requiredIds.has(id) && !autoIds.has(id));
  // Pemegang jabatan rapat yang belum tampil di daftar wajib: ditunjukkan tercentang dan terkunci.
  const roleHolders = [...autoIds].filter((id) => !requiredIds.has(id)).map((id) => ({
    id,
    roles: [id === leaderId && "pimpinan rapat", id === notetakerId && "notulis", id === moderatorId && "moderator", id === creatorId && "pembuat rapat (penanggung jawab awal)"].filter(Boolean).join(", "),
  }));
  const toggleParticipant = (id: string) => setParticipantIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  // Sudah terpilih sebelumnya (mis. rapat lama atau penyelenggara diganti) tetapi di luar lingkup: ditampilkan supaya bisa dilepas.
  const outside = participantIds.filter((id) => !allowedIds.has(id));

  // Peserta yang akunnya nonaktif tidak ada di daftar pilihan: tetap disebut namanya dari data rapat.
  const nameOf = (id: string) => {
    const found = directory.people.find((p) => p.id === id)?.name;

    if (found || !id) return found ?? "";

    const index = meeting?.participantIds?.indexOf(id) ?? -1;
    const stored = index >= 0 ? meeting?.participants[index]?.name : undefined;

    return stored ? `${stored} (akun nonaktif)` : "Akun telah dihapus";
  };
  const diff = meeting && init
    ? describeMeetingChanges(
        meeting,
        {
          title, purpose, typeId: typeCode, date, startTime: start, endTime: effectiveEnd, endMode,
          mode: (mode[0].toUpperCase() + mode.slice(1)) as Meeting["mode"],
          classification: (classification[0].toUpperCase() + classification.slice(1)) as Meeting["classification"],
          location, link,
          leader: leaderId === init.leaderId ? meeting.leader : nameOf(leaderId),
          notetaker: notetakerId === init.notetakerId ? meeting.notetaker : nameOf(notetakerId),
          moderator: moderatorId === init.moderatorId ? (meeting.moderator ?? "") : nameOf(moderatorId),
          participantNames: participantIds.map((id) => meeting.participants[init.participantIds.indexOf(id)]?.name ?? nameOf(id)),
          agenda: agenda.map((a) => {
            const i = a.ownerId ? (meeting.agendaOwnerIds ?? []).indexOf(a.ownerId) : -1;

            return { topic: a.topic, owner: i >= 0 ? meeting.agenda[i].owner : nameOf(a.ownerId), duration: a.duration };
          }),
        },
        (id) => directory.types.find((t) => t.code === id)?.name ?? id,
      )
    : null;
  const unitChanged = !!init && (subId || unitId) !== (meeting?.orgNodeId ?? "");

  const needsReason = needsChangeReason(values, stored);

  /** Tampilkan galat di isiannya dan fokuskan yang pertama menurut urutan formulir. Mengembalikan true bila ada galat. */
  function showErrors(next: FieldErrors): boolean {
    for (const [key, message] of Object.entries(next)) if (message) form.setError(key as keyof MeetingFormValues, { type: "server", message });

    const first = firstInvalid(FIELD_ORDER, next);

    if (!first) return false;

    // Setelah render: isian yang baru ditandai tidak valid sudah ada di DOM.
    requestAnimationFrame(() => focusField(FIELD_ID[first]));

    return true;
  }

  /** Galat dari server atau basis data: tempel pada isian yang dimaksud bila dikenali, selain itu pesan umum. */
  /**
   * Kegagalan menyimpan terakhir. Daftar di atas tombol Simpan mengikuti isian SAAT INI: galat isian hilang satu per satu begitu
   * diperbaiki, dan pesan umum (mis. dari server) hilang begitu ada isian yang diubah, supaya tidak tampak masih salah.
   */
  const [failure, setFailure] = React.useState<{ snapshot: string; general: string[] } | null>(null);
  const unchanged = !!failure && failure.snapshot === JSON.stringify(form.getValues());
  const saveIssues = failure ? [...new Set([...Object.values(errors), ...(unchanged ? failure.general : [])].filter((m): m is string => !!m))] : [];
  const hasIssues = saveIssues.length > 0;

  /** Setiap kegagalan menyimpan harus terlihat: toast dan daftar di atas tombol, selain galat pada isiannya. */
  function announceFailure(general: readonly string[]) {
    setFailure({ snapshot: JSON.stringify(form.getValues()), general: [...general] });
    sonner.error("Tidak berhasil", { id: SAVE_TOAST, duration: Number.POSITIVE_INFINITY, description: "Rapat belum tersimpan. Lihat daftar masalah di atas tombol Simpan." });
  }

  // Semua masalah sudah diperbaiki (atau formulir ditutup): toast ikut ditutup.
  React.useEffect(() => {
    if (!hasIssues) sonner.dismiss(SAVE_TOAST);
  }, [hasIssues]);
  React.useEffect(() => () => void sonner.dismiss(SAVE_TOAST), []);

  function showServerError(message: string) {
    announceFailure([message || "Penyebabnya tidak diketahui. Muat ulang halaman, lalu coba lagi."]);

    const field = meetingErrorField(message);

    if (field) {
      showErrors({ [field]: message });
      setServerError("");

      return;
    }

    setServerError(message);
    requestAnimationFrame(() => focusField("form-error"));
  }

  /** Isian tidak valid menurut skema: fokuskan yang pertama menurut urutan formulir. */
  function onInvalid(next: FieldErrors) {
    // Galat isian sudah terbaca dari formulir; daftar di atas tombol mengikutinya.
    announceFailure([]);

    const first = firstInvalid(FIELD_ORDER, next);

    if (first) requestAnimationFrame(() => focusField(FIELD_ID[first]));
  }

  function submit() {
    setServerError("");

    if (unit && !unitIsChoice && !subId) {
      showServerError("Pilih departemen atau divisi penyelenggara: Anda tidak dapat membuat rapat atas nama seluruh unit ini.");

      return;
    }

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
      endsAt: endMode === "open" ? null : toWibIso(date, end),
      leaderId,
      notetakerId: notetakerId || null,
      moderatorId: moderatorId || null,
      participantIds: [...new Set([...participantIds, ...(creatorId ? [creatorId] : []), ...(inviteAll ? everyoneIds : [])])],
      agenda: agenda.filter((a) => a.topic.trim()).map((a) => ({ topic: a.topic, ownerId: a.ownerId || null, durationMinutes: a.duration.trim() ? Number(a.duration) : null })),
    };
    const invalid = validateMeetingWrite(input);

    if (invalid) {
      showServerError(invalid);

      return;
    }

    // Hentikan simpan otomatis selama pengiriman; dilanjutkan lagi bila penyimpanan gagal.
    auto.current.stopped = true;

    startTransition(async () => {
      try {
        await send(input);
      } catch (error) {
        unstable_rethrow(error);
        auto.current.stopped = false;
        showServerError("Server tidak dapat dihubungi. Periksa sambungan internet lalu tekan Simpan lagi. Bila halaman ini sudah lama terbuka, muat ulang dulu (isian tersimpan sebagai draf).");
      }
    });
  }

  async function send(input: MeetingWrite) {
      if (meeting) {
        const updated = await updateMeetingAction(meeting.id, loadedVersion, needsReason ? reason : null, input);

        // Sukses hanya ditampilkan setelah database mengonfirmasi penyimpanan.
        if (updated.ok) {
          finishDraft();
          setSaved(true);
          toast.success("Perubahan rapat berhasil disimpan.");
        } else {
          auto.current.stopped = false;
          showServerError(updated.error);
        }

        return;
      }

      const result = await createMeetingAction(requestId.current, input);

      if (result.ok) {
        finishDraft();

        // Cakupan dipilih di formulir: disimpan setelah rapat ada. Gagal tidak membatalkan rapat; pengelola dapat mengubahnya di halaman rapat.
        if (scopeValid.length > 0 && classification !== "rahasia") {
          const scoped = await saveMeetingScopeAction(result.data.meetingId, scopeValid);

          if (!scoped.ok) toast.error(`Rapat dibuat, tetapi cakupan belum tersimpan: ${scoped.error}`);
        }

        if (request) {
          const marked = await scheduleRequestAction(request.id, result.data.meetingId);

          if (marked.error) toast.error(`Rapat dibuat, tetapi pengajuannya belum ditandai: ${marked.error}`);
        }

        setCreated(result.data.meetingId);
        // Konfirmasi dari URL: tetap ada walaupun halaman dirender ulang server setelah penyimpanan.
        router.replace(`/meetings/new?created=${result.data.meetingId}`);
      } else {
        auto.current.stopped = false;
        showServerError(result.error);
      }
  }

  if (saved && meeting) {
    return (
      <div role="status" className="mx-auto max-w-3xl space-y-4 rounded-xl border border-emerald-200 bg-emerald-50 p-6">
        <p className="flex items-center gap-2 text-base font-semibold text-emerald-900"><CheckCircle2 className="size-5" />Perubahan rapat tersimpan.</p>
        <p className="text-sm text-emerald-900">Data, peserta, dan agenda tersimpan di database.</p>
        <Link href={`/meetings/${meeting.id}`} className={primary}>Kembali ke detail rapat</Link>
      </div>
    );
  }

  if (created) return <MeetingCreated id={created} />;

  if (directory.units.length === 0) {
    return <p role="status" className="mx-auto max-w-3xl rounded-lg border border-dashed border-slate-300 p-6 text-sm text-slate-600">Belum ada unit aktif pada struktur organisasi. Minta Super Admin menambahkannya terlebih dahulu.</p>;
  }

  return (
    <form onSubmit={(event) => { setServerError(""); setFailure(null); void form.handleSubmit(submit, (e) => onInvalid(Object.fromEntries(Object.entries(e).map(([k, v]) => [k, (v as { message?: string } | undefined)?.message])) as FieldErrors))(event); }} noValidate className="mx-auto max-w-4xl space-y-6" aria-busy={pending}>
      <div className="space-y-3">
        <Link href={meeting ? `/meetings/${meeting.id}` : "/meetings"} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700">
          <ArrowLeft className="size-4" />
          {meeting ? "Kembali ke detail rapat" : "Kembali ke daftar rapat"}
        </Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{meeting ? "Ubah Rapat" : "Buat Rapat"}</h1>
          <p className="text-sm text-muted-foreground">
            Isi data rapat, peserta, dan agenda. Kolom bertanda <span className="text-red-500">*</span> wajib diisi.
          </p>
        </div>
      </div>

      {draftNote && <p role="status" className={`text-xs ${draftNote.tone === "ok" ? "text-slate-500" : "rounded-lg border border-amber-300 bg-amber-50 p-2 text-amber-900"}`}>{draftNote.text}</p>}

      {serverError && (!failure || unchanged) && <p id="form-error" tabIndex={-1} role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-900 outline-none focus:ring-2 focus:ring-red-400">{serverError}</p>}

      <Card className="border-card-edge shadow-sm">
        <CardHeader className="border-b bg-card-header">
          <CardTitle className="text-base">Identitas Rapat</CardTitle>
        </CardHeader>
        <CardContent className="grid min-w-0 gap-5 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field id="field-title" label="Judul rapat" required error={errors.title}>
            <input id="field-title" className={control} value={title} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!errors.title} maxLength={200} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field id="field-purpose" label="Tujuan" error={errors.purpose}>
            <textarea id="field-purpose" className={area} value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={2000} />
          </Field>
        </div>
        <Field id="field-type" label="Jenis rapat" required error={errors.typeId}>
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
        <Field id="field-unit" label="Unit penyelenggara" required error={errors.unitId}>
          <select id="field-unit" className={control} value={unitId} onChange={(e) => { const next = e.target.value; const subs = choices.subsOf(next); setUnitId(next); setSubId(!choices.unitSelectable(next) && subs.length === 1 ? subs[0].id : ""); }} aria-invalid={!!errors.unitId} aria-describedby={errors.unitId ? "field-unit-error" : undefined}>
            <option value="">Pilih unit…</option>
            {directory.group ? <option value={directory.group.id}>{directory.group.name} (tingkat grup)</option> : null}
            {choices.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            {init?.unknownUnit ? <option value={init.unknownUnit}>Unit saat ini (tidak aktif)</option> : null}
          </select>
        </Field>
        <Field id="field-sub" label="Departemen/divisi">
          <select id="field-sub" className={control} value={subId} onChange={(e) => setSubId(e.target.value)} disabled={!unit || subChoices.length === 0}>
            {/* Yang tidak berhak atas seluruh unit tidak ditawari pilihan itu; baris petunjuk hanya tampil selama belum memilih. */}
            {unitIsChoice ? <option value="">{!unit ? "Pilih unit dahulu" : "Seluruh unit / tanpa departemen"}</option> : <option value="" disabled hidden>Pilih departemen/divisi…</option>}
            {subChoices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        {!meeting && classification !== "rahasia" && scopeOptions.length > 0 && (
          <fieldset className="space-y-2 rounded-lg border border-card-edge px-4 py-3 sm:col-span-2">
            <legend className="px-1 text-sm font-medium text-slate-700">Cakupan rapat (opsional)</legend>
            <p className="text-xs text-slate-600">Centang departemen atau divisi di bawah penyelenggara yang ikut menyertakan rapat ini, supaya yang bertugas di sana dapat melihatnya. Tanpa centang, hanya penyelenggara dan induknya yang melihat. Dapat diubah nanti di halaman rapat.</p>
            <ScopeCheckboxList options={scopeOptions} chosen={scopeValid} onChange={setScopeIds} />
          </fieldset>
        )}
        <div className="rounded-lg border border-dashed border-card-edge bg-card-body px-4 py-3 sm:col-span-2">
          <p className="text-xs text-slate-500">Nomor rapat</p>
          <p className="mt-1 font-mono text-sm font-semibold text-blue-800">{meeting ? meeting.number || "Belum bernomor" : "(otomatis)"}</p>
          {!meeting && <p className="mt-1 text-xs text-slate-500">Nomor urut dibuat otomatis oleh sistem saat rapat disimpan.</p>}
        </div>
        </CardContent>
      </Card>

      <Card className="border-card-edge shadow-sm">
        <CardHeader className="border-b bg-card-header">
          <CardTitle className="text-base">Waktu dan Tempat</CardTitle>
        </CardHeader>
        <CardContent className="grid min-w-0 gap-5 p-5 sm:grid-cols-2">
        <Field id="field-date" label="Tanggal (WIB)" required error={errors.date}>
          <input id="field-date" type="date" className={control} value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date} />
        </Field>
        <Field id="field-time" label="Waktu mulai (WIB)" required error={errors.startTime}>
          <input id="field-time" type="time" aria-label="Waktu mulai" className={control} value={start} onChange={(e) => setStart(e.target.value)} aria-invalid={!!errors.startTime} />
        </Field>
        <fieldset className="min-w-0 space-y-1.5">
          <legend className="text-sm font-medium text-slate-700">Jam selesai</legend>
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {([["fixed", "Jam tertentu"], ["open", "Sampai Selesai"]] as const).map(([value, label]) => (
              <label key={value} className={`flex cursor-pointer items-center gap-2 text-sm ${endMode === value ? "font-semibold" : ""}`}>
                <input type="radio" name="end-mode" value={value} checked={endMode === value} onChange={() => setEndMode(value)} />
                {label}
              </label>
            ))}
          </div>
          {endMode === "fixed" ? (
            <input id="field-endtime" type="time" aria-label="Waktu selesai" className={control} value={end} onChange={(e) => setEnd(e.target.value)} aria-invalid={!!errors.endTime} aria-describedby={errors.endTime ? "field-endtime-error" : undefined} />
          ) : (
            <p className="text-xs text-slate-500">Tidak ada jam selesai terjadwal; sistem tidak memperkirakannya.</p>
          )}
          {errors.endTime && <p id="field-endtime-error" role="alert" className="text-xs font-medium text-red-700">{errors.endTime}</p>}
        </fieldset>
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
        </CardContent>
      </Card>

      <Card className="border-card-edge shadow-sm">
        <CardHeader className="border-b bg-card-header">
          <CardTitle className="text-base">Pengelola dan Peserta</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 p-5">
      <div className="grid min-w-0 gap-5 sm:grid-cols-3">
        <Field id="field-leader" label="Pimpinan rapat" required error={errors.leader}>
          <PersonCombobox id="field-leader" groups={comboGroups} value={leaderId} onChange={setLeaderId} placeholder={ownerNodeId ? "Cari atau pilih pimpinan…" : "Pilih unit penyelenggara dahulu"} fallbackName={nameOf(leaderId)} invalid={!!errors.leader} />
        </Field>
        <Field id="field-notetaker" label="Notulis" error={errors.notetaker}>
          <PersonCombobox id="field-notetaker" groups={notetakerGroups} value={notetakerId} onChange={setNotetakerId} placeholder={!ownerNodeId ? "Pilih unit penyelenggara dahulu" : "Belum ditetapkan"} fallbackName={nameOf(notetakerId)} />
        </Field>
        <Field id="field-moderator" label="Moderator (opsional)" error={errors.moderator}>
          <PersonCombobox id="field-moderator" groups={comboGroups} value={moderatorId} onChange={setModeratorId} placeholder={ownerNodeId ? "Tanpa moderator" : "Pilih unit penyelenggara dahulu"} fallbackName={nameOf(moderatorId)} />
        </Field>
      </div>
      {classification === "rahasia" && <p className="text-xs text-amber-800">Rapat Rahasia hanya dapat dibuka oleh yang terlibat, diberi izin, atau menjadi penanggung jawab, dan oleh CEO yang melihat semua rapat. Anda menjadi penanggung jawab pertamanya.</p>}

      {organizer && emptyLevels.length > 0 && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          Tingkat {emptyLevels.join(" dan ")} belum punya anggota terdaftar, jadi tidak ada yang diwajibkan dari tingkat itu. Bila seharusnya ada, minta administrator menempatkan anggotanya di organisasi.
        </p>
      )}
      {organizer && requiredLevels.map(({ quorum, people: levelPeople }, index) => (
        <RequiredAttendees
          key={quorum.nodeId}
          step={index + 1}
          organizerName={organizer.name}
          parentName={quorum.parentName}
          members={levelPeople.map((p) => ({ id: p.id, name: p.name, position: p.position }))}
          required={quorum.required}
          selectedIds={participantIds}
          roleOf={roleOf}
          onToggle={toggleParticipant}
          onFill={() => setParticipantIds((cur) => [...new Set([...cur, ...quorum.missingIds.slice(0, quorum.required - quorum.included)])])}
        />
      ))}

      {inviteAll ? (
        <p role="note" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
          <strong>Rapat Umum:</strong> semua orang di {organizer?.name ?? "unit penyelenggara"} dan bagian di bawahnya ({everyoneIds.length} orang) otomatis diundang saat disimpan. Peserta lain tidak perlu dipilih.
        </p>
      ) : (
      <fieldset className="min-w-0 space-y-2">
        <legend className="text-sm font-semibold text-slate-800">{quorums.length > 0 ? `${quorums.length + 1}. Peserta lain` : "Peserta"} ({otherSelected.length} dipilih)</legend>
        <p className="text-xs text-slate-600">Pimpinan, notulis, moderator{creatorId ? (creatorIsViewer ? ", dan Anda sebagai pembuat rapat" : ", dan pembuat rapat") : ""} sudah otomatis ikut (tercentang dan tidak bisa dilepas), jadi tidak ditawarkan lagi di sini. Ketik nama, jabatan, atau unit untuk mencari.</p>
        {roleHolders.length > 0 && (
          <ul aria-label="Sudah ikut karena jabatan rapat" className="grid gap-1.5 sm:grid-cols-2">
            {roleHolders.map((holder) => (
              <li key={holder.id}>
                <label className="flex min-h-11 items-start gap-2.5 rounded-lg border border-emerald-400 bg-emerald-50 px-3 py-2 text-sm">
                  <input type="checkbox" checked disabled readOnly className="mt-0.5 size-4" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-800">{nameOf(holder.id)}</span>
                    <span className="block truncate text-xs text-slate-600">Sudah ikut sebagai {holder.roles}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {organizer && organizer.kind !== "grup" && (
          <p role="note" className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
            Hanya menampilkan orang di <strong>{organizer.name}</strong> dan bagian di bawahnya. Rapat yang melibatkan unit lain <Link href="/pengajuan-rapat" className="font-semibold underline">diajukan ke tingkat grup</Link>.
          </p>
        )}
        {outside.length > 0 && (
          <p role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span>Di luar lingkup {organizer?.name}: {outside.map((id) => nameOf(id)).join(", ")}.</span>
            <button type="button" onClick={() => setParticipantIds((cur) => cur.filter((id) => allowedIds.has(id)))} className="inline-flex h-7 items-center rounded-lg px-2 text-xs font-medium btn-neutral">Keluarkan mereka</button>
          </p>
        )}
        {people.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada pengguna aktif yang dapat dipilih.</p>
        ) : (
          <>
            <input id="field-participants" aria-label="Cari peserta" type="search" className={control} placeholder="Cari nama, jabatan, atau unit…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            {errors.participants && <p id="field-participants-error" role="alert" className="text-xs font-medium text-red-700">{errors.participants}</p>}
            {(directory.teams?.length ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="field-team" className="text-xs text-slate-600">Tambah dari tim/komite</label>
                <select id="field-team" className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                  <option value="">Pilih tim…</option>
                  {directory.teams!.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.memberIds.length})</option>)}
                </select>
                <button type="button" disabled={!teamId} className="inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium btn-create"
                  onClick={() => {
                    const team = directory.teams!.find((t) => t.id === teamId);

                    if (team) {
                      const inScope = team.memberIds.filter((id) => allowedIds.has(id));
                      const already = new Set([...participantIds, ...autoIds]);
                      const added = inScope.filter((id) => !already.has(id));
                      const skipped = team.memberIds.length - inScope.length;

                      setParticipantIds((cur) => [...new Set([...cur, ...inScope])]);
                      setTeamNote(
                        [
                          added.length > 0 ? `${added.length} anggota "${team.name}" ditambahkan sebagai peserta (${added.map((id) => nameOf(id)).join(", ")}).` : `Tidak ada anggota baru dari "${team.name}": semua yang boleh ikut sudah terpilih.`,
                          skipped > 0 ? `${skipped} anggota di luar lingkup ${organizer?.name ?? "unit penyelenggara"} tidak ditambahkan.` : "",
                        ].filter(Boolean).join(" "),
                      );
                    }

                    setTeamId("");
                  }}>
                  Tambahkan anggota
                </button>
              </div>
            )}
            {teamNote && (
              <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">{teamNote}</p>
            )}
            <OrgPeoplePicker
              groups={otherGroups}
              query={filter}
              selectedIds={otherSelected}
              onToggle={toggleParticipant}
              onSetMany={(ids, selected) => setParticipantIds((cur) => (selected ? [...new Set([...cur, ...ids])] : cur.filter((x) => !ids.includes(x))))}
              emptyMessage={ownerNodeId ? "Tidak ada peserta lain yang dapat dipilih." : "Pilih unit penyelenggara dahulu."}
            />
          </>
        )}
      </fieldset>
      )}
        </CardContent>
      </Card>

      <Card className="border-card-edge shadow-sm">
        <CardHeader className="border-b bg-card-header">
          <CardTitle className="text-base">Agenda <span className="text-red-500">*</span></CardTitle>
        </CardHeader>
        <CardContent className="p-5">
      <fieldset className="min-w-0 space-y-2">
        <legend className="sr-only">Agenda</legend>
        {errors.agenda && <p id="field-agenda-error" role="alert" className="text-xs font-medium text-red-700">{errors.agenda}</p>}
        {agenda.map((a, index) => (
          <div key={a.key} className="grid min-w-0 gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[1fr_16rem_6rem_auto]">
            <input id={index === 0 ? "field-agenda" : undefined} aria-invalid={index === 0 && !!errors.agenda} aria-describedby={index === 0 && errors.agenda ? "field-agenda-error" : undefined} aria-label={`Topik agenda ${index + 1}`} className={control} placeholder="Topik" value={a.topic} onChange={(e) => setAgenda((cur) => cur.map((x) => (x.key === a.key ? { ...x, topic: e.target.value } : x)))} maxLength={200} />
            <PersonCombobox ariaLabel={`Pemilik agenda ${index + 1}`} groups={comboGroups} value={a.ownerId} placeholder="Tanpa pemilik" fallbackName={nameOf(a.ownerId)} onChange={(id) => setAgenda((cur) => cur.map((x) => (x.key === a.key ? { ...x, ownerId: id } : x)))} />
            <input aria-label={`Durasi agenda ${index + 1} (menit)`} className={control} inputMode="numeric" placeholder="Menit" value={a.duration} onChange={(e) => setAgenda((cur) => cur.map((x) => (x.key === a.key ? { ...x, duration: e.target.value.replace(/\D/g, "") } : x)))} />
            <button type="button" className={`${secondary} btn-danger`} aria-label={`Hapus agenda ${index + 1}`} disabled={agenda.length === 1} onClick={() => setAgenda((cur) => cur.filter((x) => x.key !== a.key))}><Trash2 className="size-4" /></button>
          </div>
        ))}
        <button type="button" className={`${secondary} btn-create`} onClick={() => setAgenda((cur) => [...cur, { key: nextKey.current++, topic: "", ownerId: "", duration: "" }])}><Plus className="size-4" />Tambah agenda</button>
      </fieldset>
        </CardContent>
      </Card>

      {needsReason && (
        <Field id="field-reason" label="Alasan perubahan (jadwal, tempat, atau klasifikasi berubah)" required error={errors.reason}>
          <textarea id="field-reason" className={area} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!errors.reason} maxLength={500} />
        </Field>
      )}

      {diff && (
        <section aria-label="Ringkasan perubahan" className="rounded-lg border border-card-edge bg-card-body p-4 text-sm">
          <h2 className="font-semibold text-slate-800">Ringkasan perubahan</h2>
          {diff.changes.length === 0 && !unitChanged ? (
            <p className="mt-1 text-slate-500">Belum ada perubahan.</p>
          ) : (
            <ul className="mt-1 list-disc space-y-0.5 break-words pl-5 text-slate-700">
              {unitChanged && <li>Unit/departemen penyelenggara diubah</li>}
              {diff.changes.map((c) => <li key={c}>{c}</li>)}
            </ul>
          )}
        </section>
      )}

      {saveIssues.length > 0 && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          <p className="font-semibold">Rapat belum tersimpan. Perbaiki dulu:</p>
          <ul className="mt-1 list-disc pl-5">{saveIssues.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}
      <div className="flex flex-col-reverse gap-3 sm:flex-row-reverse">
        <button type="submit" className={primary} disabled={pending}>{pending ? "Menyimpan…" : meeting ? "Simpan Perubahan" : "Simpan Rapat"}</button>
        <Link href={meeting ? `/meetings/${meeting.id}` : "/meetings"} className={`${secondary} btn-neutral`}>Batal</Link>
      </div>
    </form>
  );
}
