/**
 * Selektor: memetakan rekaman domain (bentuk database, relasi lewat ID) ke model tampilan yang sudah dipakai
 * layar (src/lib/meetings.ts, minutes.ts, actions.ts). SATU pemetaan untuk semua halaman, sehingga dasbor,
 * kalender, laporan, notifikasi, dan pencarian selalu menurunkan angkanya dari data yang sama.
 *
 * Semua hasil hanya memuat data yang boleh dilihat pelaku (keterlihatan dari policy.ts). Nama tampilan muncul
 * HANYA di sini (model tampilan), tidak pernah menjadi identitas atau dasar otorisasi.
 */

import {
  ACTION_STATUS_LABEL,
  CLASSIFICATION_LABEL,
  MEETING_MODE_LABEL,
  MEETING_STATUS_LABEL,
  MINUTE_STATUS_LABEL,
  PRIORITY_LABEL,
} from "@/domain/labels";
import { dateOfIso, timeOfIso } from "@/domain/core";
import { canManageMeeting, canViewAction, canViewMeeting, getProfile, responsibleManagers, unitOf } from "@/domain/policy";
import type { ActionRec, Actor, DemoDb, MeetingRec, MinuteRec } from "@/domain/types";
import type { ActionItem, ActionUpdate } from "@/lib/actions";
import type { Meeting } from "@/lib/meeting-data/model";
import type { Minute, MinuteContent, MinuteEvent, MinuteVersion } from "@/lib/minutes";

const nameOf = (db: DemoDb, id: string | null | undefined) => (id ? (getProfile(db, id)?.fullName ?? id) : "");

/** Departemen terdekat dari sebuah node (untuk model tampilan unit + departemen). */
function departmentOf(db: DemoDb, nodeId: string): string | undefined {
  const seen = new Set<string>();
  let node = db.orgNodes.find((n) => n.id === nodeId);

  while (node && !seen.has(node.id)) {
    if (node.kind === "departemen") return node.id;

    seen.add(node.id);
    node = node.parentId ? db.orgNodes.find((n) => n.id === node!.parentId) : undefined;
  }

  return undefined;
}

export function toMeetingModel(db: DemoDb, rec: MeetingRec): Meeting {
  const minute = db.minutes.find((m) => m.meetingId === rec.id);

  return {
    id: rec.id,
    number: rec.number ?? "",
    title: rec.title,
    purpose: rec.purpose ?? "",
    typeId: rec.meetingTypeId,
    typeName: db.meetingTypes.find((t) => t.id === rec.meetingTypeId)?.name,
    unitId: unitOf(db, rec.orgNodeId) ?? rec.orgNodeId,
    departmentId: departmentOf(db, rec.orgNodeId),
    date: dateOfIso(rec.startsAt),
    startTime: timeOfIso(rec.startsAt),
    endTime: rec.endsAt ? timeOfIso(rec.endsAt) : "",
    endMode: rec.endsAt ? "fixed" : "open",
    mode: MEETING_MODE_LABEL[rec.mode],
    location: rec.location ?? "",
    link: rec.meetingUrl ?? undefined,
    leader: nameOf(db, rec.leaderId),
    notetaker: nameOf(db, rec.notetakerId),
    moderator: rec.moderatorId ? nameOf(db, rec.moderatorId) : undefined,
    responsible: responsibleManagers(db, rec).map((id) => ({ name: nameOf(db, id), primary: (db.meetingManagers ?? []).some((m) => m.meetingId === rec.id && m.userId === id && m.isPrimary) })).sort((a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name, "id")),
    classification: CLASSIFICATION_LABEL[rec.classification],
    status: MEETING_STATUS_LABEL[rec.status],
    minuteStatus: MINUTE_STATUS_LABEL[minute?.status ?? "belum_dibuat"],
    decisionCount: minute?.content.decisions.length ?? 0,
    actionItemCount: db.actions.filter((a) => a.meetingId === rec.id && a.status !== "dibatalkan").length,
    agenda: db.agendas
      .filter((a) => a.meetingId === rec.id)
      .sort((a, b) => a.position - b.position)
      .map((a) => ({ order: a.position, topic: a.topic, owner: nameOf(db, a.ownerId), durationMinutes: a.durationMinutes ?? undefined })),
    participants: db.participants
      .filter((p) => p.meetingId === rec.id)
      .map((p) => ({ name: nameOf(db, p.userId), position: p.positionLabel, attendance: p.attendanceStatus as Meeting["participants"][number]["attendance"], note: p.absenceNote ?? undefined })),
    // Identitas stabil (additif): dipakai formulir dan perintah demo, bukan nama.
    leaderId: rec.leaderId,
    notetakerId: rec.notetakerId ?? undefined,
    moderatorId: rec.moderatorId ?? undefined,
    participantIds: db.participants.filter((p) => p.meetingId === rec.id).map((p) => p.userId),
    agendaOwnerIds: db.agendas.filter((a) => a.meetingId === rec.id).sort((a, b) => a.position - b.position).map((a) => a.ownerId ?? ""),
    orgNodeId: rec.orgNodeId,
  };
}

/** Rapat yang boleh dilihat pelaku (padanan MeetingQueries.listVisible untuk sumber demo). */
export function selectVisibleMeetings(db: DemoDb, actor: Actor): Meeting[] {
  return db.meetings.filter((m) => canViewMeeting(db, actor, m)).map((m) => toMeetingModel(db, m));
}

export function selectMeetingDetail(db: DemoDb, actor: Actor, id: string): { meeting: Meeting; canManage: boolean } | null {
  const rec = db.meetings.find((m) => m.id === id);

  // Tidak ada dan tidak boleh dilihat sengaja tidak dibedakan (cegah penebakan ID).
  if (!rec || !canViewMeeting(db, actor, rec)) return null;

  return { meeting: toMeetingModel(db, rec), canManage: canManageMeeting(db, actor, rec) };
}

function toContent(content: MinuteRec["content"]): MinuteContent {
  return structuredClone(content);
}

export function toMinuteModel(db: DemoDb, rec: MinuteRec): Minute {
  const versions: MinuteVersion[] = db.minuteVersions
    .filter((v) => v.meetingId === rec.meetingId)
    .sort((a, b) => a.version - b.version)
    .map((v) => ({ version: v.version, savedAt: v.savedAt, savedBy: nameOf(db, v.savedById), reason: v.reason, content: toContent(v.content) }));

  // Urutan UI: peristiwa terbaru di atas.
  const events: MinuteEvent[] = db.minuteEvents
    .filter((e) => e.meetingId === rec.meetingId)
    .map((e) => ({ id: e.id, at: e.at, actor: nameOf(db, e.actorId), action: e.action, note: e.note ?? undefined }))
    .reverse();

  return {
    meetingId: rec.meetingId,
    status: MINUTE_STATUS_LABEL[rec.status],
    content: toContent(rec.content),
    versions,
    events,
    approvedBy: rec.approvedById ? nameOf(db, rec.approvedById) : undefined,
    approvedAt: rec.approvedAt ?? undefined,
  };
}

/** Notulen yang boleh dilihat pelaku (mengikuti keterlihatan rapat induknya). */
export function selectVisibleMinutes(db: DemoDb, actor: Actor): Minute[] {
  const visible = new Set(db.meetings.filter((m) => canViewMeeting(db, actor, m)).map((m) => m.id));

  return db.minutes.filter((m) => visible.has(m.meetingId)).map((m) => toMinuteModel(db, m));
}

export function toActionModel(db: DemoDb, rec: ActionRec): ActionItem {
  const updates: ActionUpdate[] = db.actionUpdates
    .filter((u) => u.actionId === rec.id)
    .map((u) => ({ id: u.id, at: u.at, actor: nameOf(db, u.actorId), action: u.action, status: ACTION_STATUS_LABEL[u.status], progress: u.progress, note: u.note ?? undefined, obstacle: u.obstacle ?? undefined, evidence: u.evidence ?? undefined }))
    .reverse();

  return {
    id: rec.id,
    number: rec.number,
    title: rec.title,
    meetingId: rec.meetingId ?? undefined,
    decisionId: rec.decisionId ?? undefined,
    pic: nameOf(db, rec.picId),
    supporters: rec.supporterIds.map((id) => nameOf(db, id)),
    deadline: rec.deadline,
    deadlineTime: rec.deadlineTime,
    priority: PRIORITY_LABEL[rec.priority],
    status: ACTION_STATUS_LABEL[rec.status],
    progress: rec.progress,
    expectedResult: rec.expectedResult,
    verifier: nameOf(db, rec.verifierId),
    completedAt: rec.completedAt ?? undefined,
    updates,
  };
}

export function selectVisibleActions(db: DemoDb, actor: Actor): ActionItem[] {
  return db.actions.filter((a) => canViewAction(db, actor, a)).map((a) => toActionModel(db, a));
}

export function selectActionDetail(db: DemoDb, actor: Actor, id: string): ActionItem | null {
  const rec = db.actions.find((a) => a.id === id);

  return rec && canViewAction(db, actor, rec) ? toActionModel(db, rec) : null;
}

/** Orang yang dapat dipilih pada formulir: pengguna aktif. Nama + jabatan hanya untuk tampilan pilihan. */
export function selectDirectory(db: DemoDb) {
  return db.profiles
    .filter((p) => p.isActive)
    .map((p) => {
      const assignment = db.assignments.find((a) => a.userId === p.id);
      const position = assignment?.positionLabel ?? [db.positions.find((x) => x.id === assignment?.positionId)?.name, db.orgNodes.find((n) => n.id === assignment?.orgNodeId)?.name].filter(Boolean).join(" ");

      return { id: p.id, name: p.fullName, position, role: p.role, unitId: assignment ? (unitOf(db, assignment.orgNodeId) ?? "grup") : "grup", orgNodeIds: db.assignments.filter((a) => a.userId === p.id).map((a) => a.orgNodeId) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "id"));
}
