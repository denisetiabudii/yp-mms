/**
 * Perintah bisnis rapat (fungsi murni: data lama masuk, data baru keluar, tidak ada efek samping).
 * Setiap perintah: otorisasi -> validasi -> perubahan -> TEPAT SATU peristiwa audit -> notifikasi.
 * Perintah yang ditolak tidak mengubah data dan tidak memajukan jam simulasi.
 */

import { CLASSIFICATION_LABEL, MEETING_MODE_LABEL } from "@/domain/labels";
import { audit, begin, dateOfIso, fail, forbidden, nextId, nextMeetingNumber, notFound, notify, ok, timeOfIso, toIso, byId } from "@/domain/core";
import { canCreateMeetingAt, canManageAccess, canManageMeeting, canViewMeeting, descendantsOf, getProfile, isWorkflowPerson, parentQuorum, parentQuorumMessage, isEligibleManager, LAST_MANAGER_MESSAGE, responsibleManagers, unitOf, hasPrimaryManager, isPrimaryManager, primaryManagerId, canCancelMeeting } from "@/domain/policy";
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
  /** Moderator opsional (PRD 8.1 "moderator bila ada"). */
  moderatorId?: string | null;
  participantIds: string[];
  agenda: AgendaInput[];
  /** Wajib untuk perubahan jadwal/klasifikasi saat mengubah rapat. */
  reason?: string;
};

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

/*
 * Tidak ada pembatasan unit bagi pimpinan, moderator, notulis, dan peserta: PRD bagian 7 hanya menyebut "pengguna berwenang"
 * memilih peserta, pimpinan, dan notulis, dan tidak membatasinya pada unit rapat. Aturan "harus dari unit yang sama" (asumsi
 * demo A7) dicabut karena bukan persyaratan PRD (keputusan terbuka PD-10). Syaratnya hanya: pengguna aktif.
 */
function checkPeople(db: DemoDb, input: MeetingInput) {
  const leader = getProfile(db, input.leaderId);

  if (!leader || !isWorkflowPerson(db, leader.id)) return fail("invalid_leader", "Pimpinan rapat harus pengguna aktif.", "leader");

  if (input.notetakerId) {
    const notetaker = getProfile(db, input.notetakerId);

    if (!notetaker || !isWorkflowPerson(db, notetaker.id)) return fail("invalid_notetaker", "Notulis harus pengguna aktif.", "notetaker");
  }

  for (const userId of input.participantIds) {
    if (!isWorkflowPerson(db, userId)) return fail("invalid_participant", "Peserta harus pengguna aktif (bukan Super Admin).", "participants");
  }

  for (const item of input.agenda) {
    if (item.ownerId && (!getProfile(db, item.ownerId) || getProfile(db, item.ownerId)!.role === "super_admin")) return fail("invalid_agenda_owner", "Pemilik agenda tidak ditemukan.", "agenda");
  }

  if (input.moderatorId) {
    const moderator = getProfile(db, input.moderatorId);

    if (!moderator || !isWorkflowPerson(db, moderator.id)) return fail("invalid_moderator", "Moderator harus pengguna aktif.", "moderator");
  }

  return null;
}

function checkFields(db: DemoDb, input: MeetingInput, isEdit: boolean, needsReason: boolean, currentTypeId?: string) {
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

  const type = byId(db.meetingTypes, input.meetingTypeId);

  // Jenis nonaktif tidak dapat dipilih baru; rapat yang sudah memakainya tetap dapat diubah (sama dengan database).
  if (!type || (type.isActive === false && type.id !== currentTypeId)) return fail("invalid", "Jenis rapat tidak dikenal.", "typeId");

  return checkPeople(db, input);
}

/** Susun daftar peserta akhir: pilihan pengguna + pimpinan + notulis (selalu terlibat), tanpa duplikat. */
function finalParticipantIds(input: MeetingInput): string[] {
  return [...new Set([...input.participantIds, input.leaderId, ...(input.notetakerId ? [input.notetakerId] : []), ...(input.moderatorId ? [input.moderatorId] : [])])];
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
  const quorum = parentQuorum(next, input.orgNodeId, [...participantIds, input.moderatorId]);

  if (quorum && quorum.included < quorum.required) return fail("invalid", parentQuorumMessage(quorum), "participants");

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
    moderatorId: input.moderatorId ?? null,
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

  // Pembuat adalah penanggung jawab pertama; tanggung jawab itu juga memberinya akses melihat.
  next.meetingManagers.push({ meetingId: id, userId: actor.id, assignedBy: actor.id, createdAt: work.now, isPrimary: true });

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
  add("Moderator", name(before.moderatorId ?? null), name(input.moderatorId ?? null));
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
  if (input.classification !== meeting.classification && (input.classification === "rahasia" || meeting.classification === "rahasia") && !canManageAccess(db, actor, meeting)) return forbidden();
  if (responsibleManagers(db, meeting).length > 0 && responsibleManagers(db, { ...meeting, orgNodeId: input.orgNodeId }).length === 0) return fail("last_manager", LAST_MANAGER_MESSAGE, "unitId");

  const diff = meetingChanges(db, meeting, input);
  const invalid = checkFields(db, input, true, diff.schedule || diff.classification, meeting.meetingTypeId);

  if (invalid) return invalid;

  const work = begin(db);
  const next = work.db;
  const target = byId(next.meetings, meetingId)!;
  const participantIds = finalParticipantIds(input);
  const quorum = target.status === "dijadwalkan" ? parentQuorum(next, input.orgNodeId, [...participantIds, input.moderatorId]) : null;

  if (quorum && quorum.included < quorum.required) return fail("invalid", parentQuorumMessage(quorum), "participants");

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
    moderatorId: input.moderatorId ?? null,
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
  if (!canCancelMeeting(db, actor, meeting)) return forbidden();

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
 * Peserta biasa: hanya kehadiran barisnya sendiri (PRD 5: staf "mengisi kehadiran").
 * Notulis rapat itu: boleh mengisi kehadiran SEMUA peserta yang sudah terdaftar, tetapi tidak menambah atau
 * menghapus peserta (PRD 7: notulis "melengkapi daftar hadir"; PRD FR-006: tambah/hapus peserta tetap wewenang
 * pengelola). Pimpinan dan notulis tidak dapat dikeluarkan.
 */
export function saveRoster(db: DemoDb, actor: Actor, meetingId: string, rows: RosterRow[]): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");

  const manager = canManageMeeting(db, actor, meeting);
  const notetaker = meeting.notetakerId === actor.id;
  const current = db.participants.filter((p) => p.meetingId === meetingId);

  if (!manager && !notetaker && !current.some((p) => p.userId === actor.id)) return forbidden();

  if (meeting.status === "dibatalkan") return fail("locked", "Rapat sudah dibatalkan.");

  // Sama dengan database: setelah rapat dimulai hanya kehadiran yang diisi; keanggotaan tidak berubah.
  const membershipChanged = rows.some((r) => !current.some((p) => p.userId === r.userId)) || current.some((p) => !rows.some((r) => r.userId === p.userId));

  const statuses = db.settings.attendanceStatuses;
  // Aturan kehadiran yang sama dengan database (20261207000000), diperiksa pada baris yang berubah.
  const approved = db.minutes.some((m) => m.meetingId === meetingId && m.status === "disetujui");
  const changedRow = (row: RosterRow) => {
    const existing = current.find((p) => p.userId === row.userId);

    return !existing || existing.attendanceStatus !== row.attendanceStatus || (existing.absenceNote ?? "") !== row.absenceNote.trim();
  };

  if (approved && (rows.some(changedRow) || current.some((p) => !rows.some((r) => r.userId === p.userId)))) {
    return fail("locked", "Notulen sudah disetujui sehingga daftar hadir terkunci. Perubahan dilakukan lewat amandemen notulen.");
  }

  for (const row of rows.filter(changedRow)) {
    if (row.attendanceStatus === "Terlambat" && meeting.status === "dijadwalkan") return fail("invalid", "Status Terlambat hanya dapat diisi setelah rapat dimulai.", "attendance");
    if (["Izin", "Sakit"].includes(row.attendanceStatus) && !row.absenceNote.trim()) return fail("invalid", "Alasan wajib diisi untuk status Izin atau Sakit.", "note");
  }

  for (const row of rows) {
    if (!statuses.includes(row.attendanceStatus)) return fail("invalid", `Status kehadiran tidak dikenal: ${row.attendanceStatus}.`, "attendance");
    if (row.absenceNote.length > 500) return fail("invalid", "Catatan ketidakhadiran maksimal 500 karakter.", "note");
    if (!isWorkflowPerson(db, row.userId) && !current.some((p) => p.userId === row.userId)) return fail("invalid_participant", "Peserta harus pengguna aktif.", "participants");
  }

  const kept = new Set(rows.map((r) => r.userId));
  const setChanged = rows.length !== current.length || current.some((p) => !kept.has(p.userId));
  const rosterQuorum = setChanged && meeting.status === "dijadwalkan" ? parentQuorum(db, meeting.orgNodeId, [...kept, meeting.leaderId, meeting.notetakerId, meeting.moderatorId]) : null;

  if (rosterQuorum && rosterQuorum.included < rosterQuorum.required) return fail("invalid", parentQuorumMessage(rosterQuorum), "participants");

  for (const required of [meeting.leaderId, meeting.notetakerId]) {
    if (required && !kept.has(required)) return fail("invalid", "Pimpinan dan notulis rapat tidak dapat dikeluarkan dari daftar peserta.", "participants");
  }

  if (!manager) {
    const sameSet = rows.length === current.length && current.every((p) => kept.has(p.userId));
    const othersChanged = rows.some((row) => {
      const existing = current.find((p) => p.userId === row.userId);

      return row.userId !== actor.id && (!existing || existing.attendanceStatus !== row.attendanceStatus || (existing.absenceNote ?? "") !== row.absenceNote);
    });

    // Notulis melengkapi daftar hadir (tanpa mengubah keanggotaan); peserta biasa hanya barisnya sendiri.
    if (!sameSet || (!notetaker && othersChanged)) return forbidden();
  }

  if (meeting.status !== "dijadwalkan" && membershipChanged) return fail("locked", "Peserta tidak dapat ditambah atau dihapus setelah rapat dimulai; hanya kehadiran yang dapat diisi.");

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
    const note = ["Izin", "Sakit", "Tidak hadir"].includes(row.attendanceStatus) ? row.absenceNote.trim() || null : null;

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

/**
 * Tetapkan atau ganti notulis kapan pun selama rapat belum dibatalkan (PRD 10: notulis dapat ditetapkan saat membuat
 * rapat "atau kemudian oleh pengelola"). Berbeda dari updateMeeting, yang terkunci setelah rapat dimulai. Notulis
 * baru otomatis menjadi peserta. Hanya pengelola rapat.
 */
export function assignNotetaker(db: DemoDb, actor: Actor, meetingId: string, notetakerId: string | null): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");
  if (!canManageMeeting(db, actor, meeting)) return forbidden();
  if (meeting.status === "dibatalkan") return fail("locked", "Rapat ini sudah dibatalkan.");
  if (notetakerId && !isWorkflowPerson(db, notetakerId)) return fail("invalid_notetaker", "Notulis harus pengguna aktif.", "notetaker");
  if ((notetakerId ?? null) === (meeting.notetakerId ?? null)) return fail("invalid", "Notulis tidak berubah.", "notetaker");

  const work = begin(db);
  const target = byId(work.db.meetings, meetingId)!;
  const before = target.notetakerId;
  const nameOf = (id: string | null) => (id ? (getProfile(work.db, id)?.fullName ?? id) : null);

  target.notetakerId = notetakerId;
  target.updatedAt = work.now;

  if (notetakerId && !work.db.participants.some((p) => p.meetingId === meetingId && p.userId === notetakerId)) {
    work.db.participants.push({
      id: nextId(work.db, "mtp"),
      meetingId,
      userId: notetakerId,
      attendanceStatus: "Belum konfirmasi",
      absenceNote: null,
      respondedAt: null,
      positionLabel: positionLabelFor(work.db, notetakerId),
    });
  }

  audit(work, actor, {
    action: "Ubah",
    objectType: "Rapat",
    objectId: meetingId,
    objectLabel: target.title,
    summary: notetakerId ? "Notulis ditetapkan." : "Notulis dihapus dari rapat.",
    changes: [{ field: "Notulis", before: nameOf(before), after: nameOf(notetakerId) }],
  });
  notify(work, [notetakerId], { kind: "undangan", entityType: "meeting", entityId: meetingId, message: `Anda ditetapkan sebagai notulis rapat "${target.title}".` }, actor.id);

  return ok(work.db, { meetingId });
}

/** Beri atau cabut izin akses eksplisit (satu-satunya jalur selain keterlibatan untuk rapat Rahasia). */
export function grantMeetingAccess(db: DemoDb, actor: Actor, meetingId: string, userId: string, note: string, canEdit = false): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");
  if (!canManageAccess(db, actor, meeting)) return forbidden();
  // PRD §5 (M45): Super Admin aktif boleh diberi akses untuk MEMBACA (bukan peserta); selain itu pengguna alur kerja aktif.
  const superAdminReader = getProfile(db, userId)?.role === "super_admin" && !!getProfile(db, userId)?.isActive;

  if (!isWorkflowPerson(db, userId) && !superAdminReader) return fail("invalid", "Pengguna harus aktif.", "user");
  if (canEdit && superAdminReader) return fail("invalid", "Super Admin hanya dapat diberi akses baca.", "user");
  // Sama dengan database (20270223000000): selain Super Admin, hanya orang di unit rapat, di bawahnya, atau di tingkat atasnya.
  const inMeetingScope = db.assignments.some((a) => a.userId === userId && (descendantsOf(db, [meeting.orgNodeId]).has(a.orgNodeId) || descendantsOf(db, [a.orgNodeId]).has(meeting.orgNodeId)));

  if (!superAdminReader && !inMeetingScope) return fail("invalid", "Pengguna di luar unit rapat ini tidak dapat diberi akses.", "user");
  if (responsibleManagers(db, meeting).includes(userId)) return fail("duplicate", "Penanggung jawab rapat sudah memiliki akses.");
  if (db.accessGrants.some((g) => g.meetingId === meetingId && g.userId === userId)) return fail("duplicate", "Pengguna ini sudah memiliki izin akses.");
  if (note.length > 300) return fail("invalid", "Catatan maksimal 300 karakter.", "note");

  const work = begin(db);

  work.db.accessGrants.push({ id: nextId(work.db, "acc"), meetingId, userId, grantedBy: actor.id, note: note.trim() || null, createdAt: work.now, canEdit });
  audit(work, actor, {
    action: "Beri akses rapat",
    objectType: "Akses Rapat",
    objectId: meetingId,
    objectLabel: meeting.title,
    summary: `Akses ke rapat diberikan kepada ${getProfile(work.db, userId)?.fullName ?? userId}.`,
    changes: [{ field: "Izin akses", before: null, after: getProfile(work.db, userId)?.fullName ?? userId }],
  });
  notify(work, [userId], { kind: "undangan", entityType: "meeting", entityId: meetingId, message: `Anda diberi akses ${canEdit ? "edit " : ""}ke rapat "${meeting.title}".` }, actor.id);

  return ok(work.db, { meetingId });
}

export function revokeMeetingAccess(db: DemoDb, actor: Actor, meetingId: string, userId: string): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");
  if (!canManageAccess(db, actor, meeting)) return forbidden();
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

/** Padanan meeting_set_scope_nodes: node turunan yang disertakan rapat (pengelola rapat). Rapat Rahasia tidak memakai cakupan node. */
export function setMeetingScopeNodes(db: DemoDb, actor: Actor, meetingId: string, nodeIds: string[]): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || meeting.deletedAt || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");
  if (!canManageMeeting(db, actor, meeting)) return forbidden();

  const nodes = [...new Set(nodeIds)];
  const below = descendantsOf(db, [meeting.orgNodeId]);

  below.delete(meeting.orgNodeId);

  if (nodes.length > 50) return fail("invalid", "Terlalu banyak node.");
  if (nodes.some((n) => !below.has(n))) return fail("invalid", "Cakupan rapat hanya boleh berisi node di bawah node pemilik rapat.");
  if (nodes.some((n) => byId(db.orgNodes, n)?.isActive === false)) return fail("invalid", "Node nonaktif tidak dapat disertakan.");
  if (meeting.classification === "rahasia" && nodes.length > 0) return fail("invalid", "Rapat Rahasia tidak memakai cakupan node.");
  if (JSON.stringify([...(meeting.scopeNodes ?? [])].sort()) === JSON.stringify([...nodes].sort())) return ok(db, { meetingId });

  const work = begin(db);
  const rec = byId(work.db.meetings, meetingId)!;

  rec.scopeNodes = nodes;
  audit(work, actor, { action: "Ubah cakupan", objectType: "Rapat", objectId: meetingId, objectLabel: meeting.title, summary: "Node yang disertakan rapat diubah.", changes: [{ field: "Jumlah node disertakan", before: String((meeting.scopeNodes ?? []).length), after: String(nodes.length) }] });

  return ok(work.db, { meetingId });
}

/* ---------------------------- Penanggung jawab ---------------------------- */

type ManagerChange = { add?: string; remove?: string };

/** Satu jalur untuk menambah, mencabut, dan mengalihkan: perubahan terjadi sekaligus atau tidak sama sekali. */
function changeManagers(db: DemoDb, actor: Actor, meetingId: string, change: ManagerChange): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");
  if (!isPrimaryManager(db, actor, meeting)) return forbidden();
  if (change.remove !== undefined && change.add === undefined) {
    if (change.remove === actor.id) return fail("invalid", "Anda tidak dapat mencabut diri sendiri. Alihkan penanggung jawab utama lebih dahulu.");
    if (change.remove === primaryManagerId(db, meeting) && hasPrimaryManager(db, meeting)) return fail("invalid", "Penanggung jawab utama tidak dapat dicabut.");
  }

  const listed = (userId: string) => db.meetingManagers.some((m) => m.meetingId === meetingId && m.userId === userId);

  if (change.add !== undefined) {
    if (!isEligibleManager(db, change.add, meeting)) return fail("invalid", "Penanggung jawab harus pengelola aktif yang cakupannya meliputi rapat.", "user");
    if (listed(change.add)) return fail("duplicate", "Pengguna ini sudah menjadi penanggung jawab.");
  }
  if (change.remove !== undefined && !listed(change.remove)) return notFound("Penanggung jawab");

  const work = begin(db);

  const movesPrimary = change.add !== undefined && change.remove !== undefined && change.remove === primaryManagerId(db, meeting);

  if (change.add !== undefined) {
    if (movesPrimary) for (const row of work.db.meetingManagers) if (row.meetingId === meetingId) row.isPrimary = false;
    work.db.meetingManagers.push({ meetingId, userId: change.add, assignedBy: actor.id, createdAt: work.now, isPrimary: movesPrimary });
    work.db.accessGrants = work.db.accessGrants.filter((g) => !(g.meetingId === meetingId && g.userId === change.add));
  }
  if (change.remove !== undefined) work.db.meetingManagers = work.db.meetingManagers.filter((m) => !(m.meetingId === meetingId && m.userId === change.remove));
  if (responsibleManagers(work.db, meeting).length === 0) return fail("last_manager", LAST_MANAGER_MESSAGE);

  const nameOf = (id?: string) => (id ? (getProfile(work.db, id)?.fullName ?? id) : null);
  const action = change.add !== undefined && change.remove !== undefined ? "Alihkan penanggung jawab" : change.add !== undefined ? "Tetapkan penanggung jawab" : "Cabut penanggung jawab";

  audit(work, actor, {
    action,
    objectType: "Rapat",
    objectId: meetingId,
    objectLabel: meeting.title,
    summary: `${action}.`,
    changes: [{ field: "Penanggung jawab", before: nameOf(change.remove), after: nameOf(change.add) }],
  });
  if (change.add !== undefined) notify(work, [change.add], { kind: "undangan", entityType: "meeting", entityId: meetingId, message: `Anda ditetapkan sebagai penanggung jawab rapat "${meeting.title}".` }, actor.id);

  return ok(work.db, { meetingId });
}

export const addMeetingManager = (db: DemoDb, actor: Actor, meetingId: string, userId: string) => changeManagers(db, actor, meetingId, { add: userId });
export const removeMeetingManager = (db: DemoDb, actor: Actor, meetingId: string, userId: string) => changeManagers(db, actor, meetingId, { remove: userId });
export const transferMeetingManager = (db: DemoDb, actor: Actor, meetingId: string, fromId: string, toId: string) => changeManagers(db, actor, meetingId, { add: toId, remove: fromId });

/** Alihkan peran utama ke penanggung jawab lain atau penerima akses yang layak; yang lama tetap penanggung jawab lain. */
export function setPrimaryManager(db: DemoDb, actor: Actor, meetingId: string, userId: string): CommandResult<{ meetingId: string }> {
  const meeting = byId(db.meetings, meetingId);

  if (!meeting || !canViewMeeting(db, actor, meeting)) return notFound("Rapat");
  if (!isPrimaryManager(db, actor, meeting)) return forbidden();
  if (!isEligibleManager(db, userId, meeting)) return fail("invalid", "Penanggung jawab harus pengelola aktif yang cakupannya meliputi rapat.", "user");
  if (primaryManagerId(db, meeting) === userId) return fail("duplicate", "Pengguna ini sudah menjadi penanggung jawab utama.");

  const work = begin(db);

  if (!work.db.meetingManagers.some((m) => m.meetingId === meetingId && m.userId === userId)) work.db.meetingManagers.push({ meetingId, userId, assignedBy: actor.id, createdAt: work.now });
  for (const row of work.db.meetingManagers) if (row.meetingId === meetingId) row.isPrimary = row.userId === userId;
  work.db.accessGrants = work.db.accessGrants.filter((g) => !(g.meetingId === meetingId && g.userId === userId));
  audit(work, actor, {
    action: "Alihkan penanggung jawab utama",
    objectType: "Rapat",
    objectId: meetingId,
    objectLabel: meeting.title,
    summary: "Penanggung jawab utama dialihkan.",
    changes: [{ field: "Penanggung jawab utama", before: null, after: getProfile(work.db, userId)?.fullName ?? userId }],
  });
  notify(work, [userId], { kind: "undangan", entityType: "meeting", entityId: meetingId, message: `Anda ditetapkan sebagai penanggung jawab utama rapat "${meeting.title}".` }, actor.id);

  return ok(work.db, { meetingId });
}
