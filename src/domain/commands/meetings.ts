/**
 * Perintah bisnis rapat (fungsi murni: data lama masuk, data baru keluar, tidak ada efek samping).
 * Setiap perintah: otorisasi -> validasi -> perubahan -> TEPAT SATU peristiwa audit -> notifikasi.
 * Perintah yang ditolak tidak mengubah data dan tidak memajukan jam simulasi.
 */

import { CLASSIFICATION_LABEL, MEETING_MODE_LABEL } from "@/domain/labels";
import {
  audit,
  begin,
  dateOfIso,
  fail,
  forbidden,
  nextId,
  nextMeetingNumber,
  notFound,
  notify,
  ok,
  timeOfIso,
  toIso,
} from "@/domain/core";
import {
  canCreateMeetingAt,
  canManageMeeting,
  canViewMeeting,
  getProfile,
  isActiveUser,
  unitOf,
} from "@/domain/policy";
import type {
  EndMode,
  Actor,
  AuditChange,
  Classification,
  CommandResult,
  DemoDb,
  MeetingMode,
  MeetingRec,
} from "@/domain/types";
import { eligiblePeople, type PersonLite } from "@/domain/org-selection";
import { firstMeetingError, validateMeetingFields, validateReason } from "@/domain/validation";

export type AgendaInput = { topic: string; ownerId: string | null; durationMinutes: number | null };

export type MeetingInput = {
  title: string;
  purpose: string;
  meetingTypeId: string;
  orgNodeId: string;
  classification: Classification;
  mode: MeetingMode;
  location: string;
  meetingUrl: string;
  date: string;
  startTime: string;
  /** Diabaikan (dan tidak disimpan) bila endMode "open". */
  endTime: string;
  /** Default "fixed". */
  endMode?: EndMode;
  leaderId: string;
  notetakerId: string | null;
  participantIds: string[];
  agenda: AgendaInput[];
  /** Wajib untuk perubahan jadwal/klasifikasi saat mengubah rapat. */
  reason?: string;
};

const byId = <T extends { id: string }>(list: readonly T[], id: string) => list.find((item) => item.id === id);

/** Departemen terdekat (leluhur atau dirinya) untuk kode di nomor rapat; null bila rapat setingkat unit. */
function deptCodeOf(db: DemoDb, nodeId: string): string | null {
  const seen = new Set<string>();
  let node = byId(db.orgNodes, nodeId);

  while (node && !seen.has(node.id)) {
    if (node.kind === "departemen") return node.code;

    seen.add(node.id);
    node = node.parentId ? byId(db.orgNodes, node.parentId) : undefined;
  }

  return null;
}

/** Label jabatan untuk daftar peserta: jabatan pertama pengguna + nama node, mis. "Manager Program". */
export function positionLabelFor(db: DemoDb, userId: string): string {
  const assignment = db.assignments.find((a) => a.userId === userId);

  if (!assignment) return "";
  if (assignment.positionLabel) return assignment.positionLabel;

  const position = byId(db.positions, assignment.positionId)?.name ?? "";
  const node = byId(db.orgNodes, assignment.orgNodeId);

  return [position, node && node.kind !== "grup" ? node.name : ""].filter(Boolean).join(" ");
}

/** Direktori ringkas untuk penyaringan per unit (penugasan -> node organisasi). */
function directoryOf(db: DemoDb): PersonLite[] {
  return db.profiles.map((p) => ({
    id: p.id,
    name: p.fullName,
    position: "",
    orgNodeIds: db.assignments.filter((a) => a.userId === p.id).map((a) => a.orgNodeId),
  }));
}

/**
 * Pimpinan, notulis, pemilik agenda, dan peserta harus ditugaskan pada unit rapat atau turunannya. Orang yang SUDAH
 * terlibat pada rapat yang sedang diubah tetap diizinkan (data awal tidak dipaksa berubah); yang baru ditambahkan harus sah.
 */
function checkUnitScope(db: DemoDb, input: MeetingInput, existing?: MeetingRec) {
  const unit = unitOf(db, input.orgNodeId);

  if (!unit) return null;

  const allowed = new Set(eligiblePeople(db.orgNodes, directoryOf(db), unit).map((p) => p.id));

  if (existing) {
    allowed.add(existing.leaderId);
    if (existing.notetakerId) allowed.add(existing.notetakerId);
    db.participants.filter((p) => p.meetingId === existing.id).forEach((p) => allowed.add(p.userId));
    db.agendas.filter((a) => a.meetingId === existing.id && a.ownerId).forEach((a) => allowed.add(a.ownerId as string));
  }

  const nameOf = (id: string) => getProfile(db, id)?.fullName ?? id;

  if (!allowed.has(input.leaderId)) return fail("outside_unit", `${nameOf(input.leaderId)} tidak ditugaskan pada unit rapat ini dan tidak dapat menjadi pimpinan.`, "leader");
  if (input.notetakerId && !allowed.has(input.notetakerId)) return fail("outside_unit", `${nameOf(input.notetakerId)} tidak ditugaskan pada unit rapat ini dan tidak dapat menjadi notulis.`, "notetaker");

  const stray = input.participantIds.find((id) => !allowed.has(id));

  if (stray) return fail("outside_unit", `${nameOf(stray)} tidak ditugaskan pada unit rapat ini dan tidak dapat menjadi peserta.`, "participants");

  const owner = input.agenda.find((a) => a.ownerId && !allowed.has(a.ownerId));

  if (owner?.ownerId) return fail("outside_unit", `${nameOf(owner.ownerId)} tidak ditugaskan pada unit rapat ini dan tidak dapat menjadi pemilik agenda.`, "agenda");

  return null;
}

function checkPeople(db: DemoDb, input: MeetingInput, existing?: MeetingRec) {
  const leader = getProfile(db, input.leaderId);

  if (!leader || !leader.isActive) return fail("invalid_leader", "Pimpinan rapat harus pengguna aktif.", "leader");

  if (input.notetakerId) {
    const notetaker = getProfile(db, input.notetakerId);

    if (!notetaker || !notetaker.isActive) return fail("invalid_notetaker", "Notulis harus pengguna aktif.", "notetaker");
  }

  for (const userId of input.participantIds) {
    if (!isActiveUser(db, userId)) return fail("invalid_participant", "Peserta harus pengguna aktif.", "participants");
  }

  for (const item of input.agenda) {
    if (item.ownerId && !getProfile(db, item.ownerId)) return fail("invalid_agenda_owner", "Pemilik agenda tidak ditemukan.", "agenda");
  }

  return checkUnitScope(db, input, existing);
}

function checkFields(db: DemoDb, input: MeetingInput, isEdit: boolean, needsReason: boolean, existing?: MeetingRec) {
  const errors = validateMeetingFields({
    title: input.title,
    orgNodeId: input.orgNodeId,
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    endMode: input.endMode ?? "fixed",
    mode: input.mode,
    location: input.location,
    link: input.meetingUrl,
    leaderId: input.leaderId,
    agendaTopics: input.agenda.map((a) => a.topic),
  });

  if (isEdit && needsReason) {
    const reasonError = validateReason(input.reason, "Alasan perubahan");

    if (reasonError) errors.reason = reasonError;
  }

  if (input.purpose.length > 2000) return fail("invalid", "Tujuan rapat maksimal 2000 karakter.", "purpose");

  const first = firstMeetingError(errors);

  if (first) return fail("invalid", first.message, first.field);

  if (!byId(db.meetingTypes, input.meetingTypeId)) return fail("invalid", "Jenis rapat tidak dikenal.", "typeId");

  return checkPeople(db, input, existing);
}

/** Susun daftar peserta akhir: pilihan pengguna + pimpinan + notulis (selalu terlibat), tanpa duplikat. */
function finalParticipantIds(input: MeetingInput): string[] {
  return [...new Set([...input.participantIds, input.leaderId, ...(input.notetakerId ? [input.notetakerId] : [])])];
}

export function createMeeting(db: DemoDb, actor: Actor, input: MeetingInput): CommandResult<{ meetingId: string }> {
  if (!canCreateMeetingAt(db, actor, input.orgNodeId)) return forbidden();

  const invalid = checkFields(db, input, false, false);

  if (invalid) return invalid;

  const work = begin(db);
  const next = work.db;
  const node = byId(next.orgNodes, input.orgNodeId)!;
  const unit = byId(next.orgNodes, unitOf(next, node.id) ?? "");
  const id = nextId(next, "mtg");
  const participantIds = finalParticipantIds(input);

  const meeting: MeetingRec = {
    id,
    number: nextMeetingNumber(next, unit?.code ?? "GRP", deptCodeOf(next, node.id), input.date),
    title: input.title.trim(),
    purpose: input.purpose.trim() || null,
    meetingTypeId: input.meetingTypeId,
    orgNodeId: input.orgNodeId,
    classification: input.classification,
    status: "dijadwalkan",
    mode: input.mode,
    location: input.location.trim() || null,
    meetingUrl: input.meetingUrl.trim() || null,
    startsAt: toIso(input.date, input.startTime),
    endsAt: (input.endMode ?? "fixed") === "open" ? null : toIso(input.date, input.endTime),
    endMode: input.endMode ?? "fixed",
    leaderId: input.leaderId,
    notetakerId: input.notetakerId,
    createdBy: actor.id,
    cancelledAt: null,
    cancelReason: null,
    deletedAt: null,
    createdAt: work.now,
    updatedAt: work.now,
  };

  next.meetings.push(meeting);

  for (const userId of participantIds) {
    next.participants.push({
      id: nextId(next, "mtp"),
      meetingId: id,
      userId,
      attendanceStatus: "Belum konfirmasi",
      absenceNote: null,
      respondedAt: null,
      positionLabel: positionLabelFor(next, userId),
    });
  }

  input.agenda
    .filter((a) => a.topic.trim())
    .forEach((a, index) => {
      next.agendas.push({
        id: nextId(next, "agd"),
        meetingId: id,
        position: index + 1,
        topic: a.topic.trim(),
        ownerId: a.ownerId,
        durationMinutes: a.durationMinutes,
      });
    });

  // Pembuat rapat Rahasia yang tidak terlibat tidak akan bisa membukanya lagi; beri izin eksplisit
  // (tercatat di audit). Ini asumsi demo terhadap keputusan terbuka D10.
  if (meeting.classification === "rahasia" && !participantIds.includes(actor.id)) {
    next.accessGrants.push({ id: nextId(next, "acc"), meetingId: id, userId: actor.id, grantedBy: actor.id, note: "Pembuat rapat", createdAt: work.now });
  }

  audit(work, actor, {
    action: "Buat",
    objectType: "Rapat",
    objectId: id,
    objectLabel: meeting.title,
    summary: `Rapat dijadwalkan (${meeting.number}).`,
    changes: [
      { field: "Klasifikasi", before: null, after: CLASSIFICATION_LABEL[meeting.classification] },
      { field: "Waktu", before: null, after: `${input.date} ${scheduleText(input.startTime, (input.endMode ?? "fixed") === "open" ? null : input.endTime)}` },
    ],
  });

  notify(work, participantIds, { kind: "undangan", entityType: "meeting", entityId: id, message: `Anda diundang ke rapat "${meeting.title}" pada ${input.date}.` }, actor.id);

  return ok(next, { meetingId: id });
}

/** Teks jadwal untuk audit: "08:00-16:00" atau "08:00-sampai selesai". */
function scheduleText(start: string, end: string | null) {
  return `${start}-${end ?? "sampai selesai"}`;
}

function meetingChanges(db: DemoDb, before: MeetingRec, input: MeetingInput): { changes: AuditChange[]; schedule: boolean; classification: boolean } {
  const changes: AuditChange[] = [];
  const add = (field: string, a: string | null, b: string | null) => {
    if ((a ?? "") !== (b ?? "")) changes.push({ field, before: a, after: b });
  };
  const name = (id: string | null) => (id ? (getProfile(db, id)?.fullName ?? id) : null);

  const date = dateOfIso(before.startsAt);
  const start = timeOfIso(before.startsAt);
  const end = before.endsAt ? timeOfIso(before.endsAt) : null;
  const nextEnd = (input.endMode ?? "fixed") === "open" ? null : input.endTime;

  add("Judul", before.title, input.title.trim());
  add("Tujuan", before.purpose, input.purpose.trim() || null);
  add("Jenis", before.meetingTypeId, input.meetingTypeId);
  add("Tanggal", date, input.date);
  add("Waktu", scheduleText(start, end), scheduleText(input.startTime, nextEnd));
  add("Pelaksanaan", MEETING_MODE_LABEL[before.mode], MEETING_MODE_LABEL[input.mode]);
  add("Lokasi", before.location, input.location.trim() || null);
  add("Tautan", before.meetingUrl, input.meetingUrl.trim() || null);
  add("Pimpinan", name(before.leaderId), name(input.leaderId));
  add("Notulis", name(before.notetakerId), name(input.notetakerId));
  add("Klasifikasi", CLASSIFICATION_LABEL[before.classification], CLASSIFICATION_LABEL[input.classification]);

  const schedule =
    date !== input.date ||
    start !== input.startTime ||
    end !== nextEnd ||
    before.mode !== input.mode ||
    (before.location ?? "") !== input.location.trim() ||
    (before.meetingUrl ?? "") !== input.meetingUrl.trim();

  return { changes, schedule, classification: before.classification !== input.classification };
}

/** Hanya rapat Dijadwalkan yang boleh diubah/dibatalkan; yang sudah berjalan dicatat lewat notulen. */
export function meetingLockMessage(meeting: MeetingRec): string | null {
  if (meeting.status === "dibatalkan") return "Rapat ini sudah dibatalkan.";
  if (meeting.status === "berlangsung") return "Rapat sedang berlangsung dan tidak dapat diubah.";
  if (meeting.status === "selesai") return "Rapat sudah selesai. Catat hasilnya di notulen.";

  return null;
}

export function updateMeeting(db: DemoDb, actor: Actor, meetingId: string, input: MeetingInput): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");
  if (!canManageMeeting(db, actor, meeting)) return forbidden();

  const lock = meetingLockMessage(meeting);

  if (lock) return fail("locked", lock);
  // Memindahkan rapat ke node lain: pengubah harus berwenang di node tujuan juga.
  if (input.orgNodeId !== meeting.orgNodeId && !canCreateMeetingAt(db, actor, input.orgNodeId)) return forbidden();

  const diff = meetingChanges(db, meeting, input);
  const invalid = checkFields(db, input, true, diff.schedule || diff.classification, meeting);

  if (invalid) return invalid;

  const work = begin(db);
  const next = work.db;
  const target = byId(next.meetings, meetingId)!;
  const participantIds = finalParticipantIds(input);

  Object.assign(target, {
    title: input.title.trim(),
    purpose: input.purpose.trim() || null,
    meetingTypeId: input.meetingTypeId,
    orgNodeId: input.orgNodeId,
    classification: input.classification,
    mode: input.mode,
    location: input.location.trim() || null,
    meetingUrl: input.meetingUrl.trim() || null,
    startsAt: toIso(input.date, input.startTime),
    endsAt: (input.endMode ?? "fixed") === "open" ? null : toIso(input.date, input.endTime),
    endMode: input.endMode ?? "fixed",
    leaderId: input.leaderId,
    notetakerId: input.notetakerId,
    updatedAt: work.now,
  });

  // Peserta: pertahankan kehadiran yang sudah ada, tambah yang baru, hapus yang dikeluarkan.
  const before = next.participants.filter((p) => p.meetingId === meetingId);
  const added = participantIds.filter((id) => !before.some((p) => p.userId === id));

  next.participants = next.participants.filter((p) => p.meetingId !== meetingId || participantIds.includes(p.userId));

  for (const userId of added) {
    next.participants.push({
      id: nextId(next, "mtp"),
      meetingId,
      userId,
      attendanceStatus: "Belum konfirmasi",
      absenceNote: null,
      respondedAt: null,
      positionLabel: positionLabelFor(next, userId),
    });
  }

  next.agendas = next.agendas.filter((a) => a.meetingId !== meetingId);
  input.agenda
    .filter((a) => a.topic.trim())
    .forEach((a, index) => {
      next.agendas.push({ id: nextId(next, "agd"), meetingId, position: index + 1, topic: a.topic.trim(), ownerId: a.ownerId, durationMinutes: a.durationMinutes });
    });

  const removed = before.filter((p) => !participantIds.includes(p.userId));
  const changes = [...diff.changes];

  if (added.length) changes.push({ field: "Peserta ditambah", before: null, after: added.map((id) => getProfile(next, id)?.fullName ?? id).join(", ") });
  if (removed.length) changes.push({ field: "Peserta dihapus", before: removed.map((p) => getProfile(next, p.userId)?.fullName ?? p.userId).join(", "), after: null });

  const summaryReason = diff.schedule || diff.classification ? (input.reason ?? "").trim() : "";

  if (diff.schedule || diff.classification) {
    next.meetingChanges.push({
      id: nextId(next, "chg"),
      meetingId,
      at: work.now,
      byId: actor.id,
      summary: diff.changes.map((c) => c.field).join(", "),
      reason: summaryReason || null,
    });
  }

  audit(work, actor, {
    action: "Ubah",
    objectType: "Rapat",
    objectId: meetingId,
    objectLabel: target.title,
    summary: summaryReason ? `Rapat diubah. Alasan: ${summaryReason}` : "Rapat diubah.",
    changes,
  });

  if (diff.schedule) {
    notify(work, participantIds, { kind: "pengingat", entityType: "meeting", entityId: meetingId, message: `Jadwal rapat "${target.title}" berubah menjadi ${input.date} ${input.startTime}.` }, actor.id);
  } else {
    notify(work, added, { kind: "undangan", entityType: "meeting", entityId: meetingId, message: `Anda diundang ke rapat "${target.title}" pada ${input.date}.` }, actor.id);
  }

  return ok(next, { meetingId });
}

export function cancelMeeting(db: DemoDb, actor: Actor, meetingId: string, reason: string): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");
  if (!canManageMeeting(db, actor, meeting)) return forbidden();

  const lock = meetingLockMessage(meeting);

  if (lock) return fail("locked", lock);

  const reasonError = validateReason(reason, "Alasan pembatalan");

  if (reasonError) return fail("invalid", reasonError, "reason");

  const work = begin(db);
  const target = byId(work.db.meetings, meetingId)!;

  target.status = "dibatalkan";
  target.cancelledAt = work.now;
  target.cancelReason = reason.trim();
  target.updatedAt = work.now;

  audit(work, actor, {
    action: "Ubah",
    objectType: "Rapat",
    objectId: meetingId,
    objectLabel: target.title,
    summary: `Rapat dibatalkan. Alasan: ${reason.trim()}`,
    changes: [{ field: "Status", before: "Dijadwalkan", after: "Dibatalkan" }],
  });

  notify(
    work,
    work.db.participants.filter((p) => p.meetingId === meetingId).map((p) => p.userId),
    { kind: "dibatalkan", entityType: "meeting", entityId: meetingId, message: `Rapat "${target.title}" dibatalkan. Alasan: ${reason.trim()}` },
    actor.id,
  );

  return ok(work.db, { meetingId });
}

/** Mulai/selesaikan rapat (maju satu arah). Pimpinan rapat atau pengelola rapat tersebut. */
export function advanceMeeting(db: DemoDb, actor: Actor, meetingId: string, to: "berlangsung" | "selesai"): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");
  if (meeting.leaderId !== actor.id && !canManageMeeting(db, actor, meeting)) return forbidden();

  const allowed = (meeting.status === "dijadwalkan" && to === "berlangsung") || (meeting.status === "berlangsung" && to === "selesai");

  if (!allowed) return fail("invalid_transition", "Perubahan status rapat tidak diizinkan dari status saat ini.");

  const work = begin(db);
  const target = byId(work.db.meetings, meetingId)!;
  const before = target.status;

  target.status = to;
  target.updatedAt = work.now;

  audit(work, actor, {
    action: "Ubah",
    objectType: "Rapat",
    objectId: meetingId,
    objectLabel: target.title,
    summary: to === "berlangsung" ? "Rapat dimulai." : "Rapat diselesaikan.",
    changes: [{ field: "Status", before, after: to }],
  });

  return ok(work.db, { meetingId });
}

export type RosterRow = { userId: string; attendanceStatus: string; absenceNote: string };

/**
 * Simpan daftar peserta dan kehadiran. Pengelola: boleh mengubah semuanya (tambah/hapus/kehadiran).
 * Peserta biasa: hanya kehadiran barisnya sendiri (PRD: staf mengisi kehadiran). Pimpinan dan notulis
 * tidak dapat dikeluarkan.
 */
export function saveRoster(db: DemoDb, actor: Actor, meetingId: string, rows: RosterRow[]): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");

  const manager = canManageMeeting(db, actor, meeting);
  const current = db.participants.filter((p) => p.meetingId === meetingId);

  if (!manager && !current.some((p) => p.userId === actor.id)) return forbidden();

  const statuses = db.settings.attendanceStatuses;

  for (const row of rows) {
    if (!statuses.includes(row.attendanceStatus)) return fail("invalid", `Status kehadiran tidak dikenal: ${row.attendanceStatus}.`, "attendance");
    if (row.absenceNote.length > 500) return fail("invalid", "Catatan ketidakhadiran maksimal 500 karakter.", "note");
    if (!isActiveUser(db, row.userId) && !current.some((p) => p.userId === row.userId)) return fail("invalid_participant", "Peserta harus pengguna aktif.", "participants");
  }

  const kept = new Set(rows.map((r) => r.userId));

  for (const required of [meeting.leaderId, meeting.notetakerId]) {
    if (required && !kept.has(required)) return fail("invalid", "Pimpinan dan notulis rapat tidak dapat dikeluarkan dari daftar peserta.", "participants");
  }

  if (!manager) {
    const sameSet = rows.length === current.length && current.every((p) => kept.has(p.userId));
    const othersChanged = rows.some((row) => {
      const existing = current.find((p) => p.userId === row.userId);

      return row.userId !== actor.id && (!existing || existing.attendanceStatus !== row.attendanceStatus || (existing.absenceNote ?? "") !== row.absenceNote);
    });

    if (!sameSet || othersChanged) return forbidden();
  }

  const work = begin(db);
  const next = work.db;
  const before = next.participants.filter((p) => p.meetingId === meetingId);
  const added = rows.filter((row) => !before.some((p) => p.userId === row.userId));
  const removed = before.filter((p) => !kept.has(p.userId));
  const changedAttendance = rows.filter((row) => {
    const existing = before.find((p) => p.userId === row.userId);

    return existing && (existing.attendanceStatus !== row.attendanceStatus || (existing.absenceNote ?? "") !== row.absenceNote);
  });

  next.participants = next.participants.filter((p) => p.meetingId !== meetingId || kept.has(p.userId));

  for (const row of rows) {
    const existing = next.participants.find((p) => p.meetingId === meetingId && p.userId === row.userId);
    const note = row.absenceNote.trim() || null;

    if (existing) {
      if (existing.attendanceStatus !== row.attendanceStatus) existing.respondedAt = work.now;

      existing.attendanceStatus = row.attendanceStatus;
      existing.absenceNote = note;
    } else {
      next.participants.push({
        id: nextId(next, "mtp"),
        meetingId,
        userId: row.userId,
        attendanceStatus: row.attendanceStatus,
        absenceNote: note,
        respondedAt: row.attendanceStatus === "Belum konfirmasi" ? null : work.now,
        positionLabel: positionLabelFor(next, row.userId),
      });
    }
  }

  if (!added.length && !removed.length && !changedAttendance.length) return ok(db, { meetingId });

  const nameOf = (id: string) => getProfile(next, id)?.fullName ?? id;
  const changes: AuditChange[] = [
    ...added.map((r) => ({ field: "Peserta ditambah", before: null, after: nameOf(r.userId) })),
    ...removed.map((p) => ({ field: "Peserta dihapus", before: nameOf(p.userId), after: null })),
    ...changedAttendance.map((r) => ({ field: `Kehadiran ${nameOf(r.userId)}`, before: before.find((p) => p.userId === r.userId)?.attendanceStatus ?? null, after: r.attendanceStatus })),
  ];

  audit(work, actor, { action: "Ubah", objectType: "Rapat", objectId: meetingId, objectLabel: byId(next.meetings, meetingId)!.title, summary: "Daftar peserta dan kehadiran diperbarui.", changes });
  notify(work, added.map((r) => r.userId), { kind: "undangan", entityType: "meeting", entityId: meetingId, message: `Anda diundang ke rapat "${meeting.title}".` }, actor.id);

  return ok(next, { meetingId });
}

/** Beri atau cabut izin akses eksplisit (satu-satunya jalur selain keterlibatan untuk rapat Rahasia). */
export function grantMeetingAccess(db: DemoDb, actor: Actor, meetingId: string, userId: string, note: string): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");
  if (!canManageMeeting(db, actor, meeting)) return forbidden();
  if (!isActiveUser(db, userId)) return fail("invalid", "Pengguna harus aktif.", "user");
  if (db.accessGrants.some((g) => g.meetingId === meetingId && g.userId === userId)) return fail("duplicate", "Pengguna ini sudah memiliki izin akses.");
  if (note.length > 300) return fail("invalid", "Catatan maksimal 300 karakter.", "note");

  const work = begin(db);

  work.db.accessGrants.push({ id: nextId(work.db, "acc"), meetingId, userId, grantedBy: actor.id, note: note.trim() || null, createdAt: work.now });
  audit(work, actor, {
    action: "Beri akses rapat",
    objectType: "Akses Rapat",
    objectId: meetingId,
    objectLabel: meeting.title,
    summary: `Akses ke rapat diberikan kepada ${getProfile(work.db, userId)?.fullName ?? userId}.`,
    changes: [{ field: "Izin akses", before: null, after: getProfile(work.db, userId)?.fullName ?? userId }],
  });
  notify(work, [userId], { kind: "undangan", entityType: "meeting", entityId: meetingId, message: `Anda diberi akses ke rapat "${meeting.title}".` }, actor.id);

  return ok(work.db, { meetingId });
}

export function revokeMeetingAccess(db: DemoDb, actor: Actor, meetingId: string, userId: string): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");
  if (!canManageMeeting(db, actor, meeting)) return forbidden();
  if (!db.accessGrants.some((g) => g.meetingId === meetingId && g.userId === userId)) return notFound("Izin akses");

  const work = begin(db);

  work.db.accessGrants = work.db.accessGrants.filter((g) => !(g.meetingId === meetingId && g.userId === userId));
  audit(work, actor, {
    action: "Cabut akses rapat",
    objectType: "Akses Rapat",
    objectId: meetingId,
    objectLabel: meeting.title,
    summary: `Akses ${getProfile(work.db, userId)?.fullName ?? userId} ke rapat dicabut.`,
    changes: [{ field: "Izin akses", before: getProfile(work.db, userId)?.fullName ?? userId, after: null }],
  });

  return ok(work.db, { meetingId });
}
