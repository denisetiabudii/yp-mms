/**
 * Alur tindak lanjut (PRD 7, 8.2, 10; FR-009, FR-010). Aturan disalin dari komponen detail dan formulir
 * yang sudah ada, lalu dipindahkan ke domain:
 *  - Wajib: judul, PIC, deadline, verifikator. Verifikator tidak boleh PIC-nya sendiri (asumsi A8/D6).
 *  - PIC (atau pengelola dalam cakupan) memperbarui progres; status Selesai wajib catatan atau bukti.
 *  - Verifikator memverifikasi (Selesai) atau meminta perbaikan (kembali Berjalan, komentar wajib).
 *  - Ubah PIC/deadline dan pembatalan wajib alasan, tercatat di riwayat.
 * "Hari ini" = tanggal simulasi pada data (settings.referenceDate), bukan jam sistem.
 */

import { audit, begin, fail, forbidden, nextId, notFound, notify, ok } from "@/domain/core";
import { ACTION_STATUS_LABEL } from "@/domain/labels";
import {
  canCreateAction,
  canManageAction,
  canUpdateActionProgress,
  canVerifyAction,
  canViewAction,
  canViewMeeting,
  getProfile,
  isActiveUser,
} from "@/domain/policy";
import type { ActionRec, ActionStatus, Actor, CommandResult, DemoDb, Priority } from "@/domain/types";

export const OPEN_STATUSES: ActionStatus[] = ["belum_dimulai", "berjalan", "menunggu_verifikasi"];
export const isOpenStatus = (status: ActionStatus) => OPEN_STATUSES.includes(status);

export type ActionInput = {
  title: string;
  meetingId: string | null;
  decisionId: string | null;
  picId: string;
  supporterIds: string[];
  deadline: string;
  priority: Priority;
  expectedResult: string;
  verifierId: string;
};

const byId = <T extends { id: string }>(list: readonly T[], id: string | null | undefined) => (id ? list.find((i) => i.id === id) : undefined);
const nameOf = (db: DemoDb, id: string) => getProfile(db, id)?.fullName ?? id;

export function createAction(db: DemoDb, actor: Actor, input: ActionInput): CommandResult<{ actionId: string }> {
  const meeting = input.meetingId ? byId(db.meetings, input.meetingId) : null;

  if (input.meetingId && (!meeting || !canViewMeeting(db, actor, meeting))) return notFound("Rapat");
  if (!canCreateAction(db, actor, meeting ?? null)) return forbidden();

  if (!input.title.trim()) return fail("invalid", "Judul tindak lanjut wajib diisi.", "title");
  if (input.title.trim().length > 200) return fail("invalid", "Judul maksimal 200 karakter.", "title");
  if (!input.picId) return fail("invalid", "PIC wajib dipilih.", "pic");
  if (!input.deadline) return fail("invalid", "Batas waktu wajib diisi.", "deadline");
  if (input.deadline < db.settings.referenceDate) return fail("invalid", "Batas waktu tidak boleh sebelum hari ini.", "deadline");
  if (!input.verifierId) return fail("invalid", "Verifikator wajib dipilih.", "verifier");
  if (input.verifierId === input.picId) return fail("invalid", "Verifikator tidak boleh sama dengan PIC.", "verifier");
  if (![input.picId, input.verifierId, ...input.supporterIds].every((id) => isActiveUser(db, id))) return fail("invalid", "PIC, pendukung, dan verifikator harus pengguna aktif.", "pic");
  if (input.supporterIds.includes(input.picId)) return fail("invalid", "PIC tidak perlu dipilih sebagai pendukung.", "supporters");

  if (input.decisionId) {
    const decision = db.minutes.find((m) => m.meetingId === input.meetingId)?.content.decisions.find((d) => d.id === input.decisionId);

    if (!input.meetingId || !decision) return fail("invalid", "Keputusan asal tidak ditemukan pada notulen rapat ini.", "decision");
  }

  const work = begin(db);
  const id = nextId(work.db, "act");
  const sequence = work.db.counters.actnum ?? 0;
  const number = `AI-${String(sequence + 1).padStart(3, "0")}`;

  work.db.counters.actnum = sequence + 1;

  const action: ActionRec = {
    id,
    number,
    title: input.title.trim(),
    meetingId: input.meetingId,
    decisionId: input.decisionId,
    picId: input.picId,
    supporterIds: [...new Set(input.supporterIds)],
    deadline: input.deadline,
    priority: input.priority,
    status: "belum_dimulai",
    progress: 0,
    expectedResult: input.expectedResult.trim(),
    verifierId: input.verifierId,
    completedAt: null,
    createdBy: actor.id,
    createdAt: work.now,
    updatedAt: work.now,
  };

  work.db.actions.push(action);
  work.db.actionUpdates.push({ id: nextId(work.db, "upd"), actionId: id, at: work.now, actorId: actor.id, action: "Tindak lanjut dibuat", status: "belum_dimulai", progress: 0, note: null, obstacle: null, evidence: null });

  audit(work, actor, {
    action: "Buat",
    objectType: "Action item",
    objectId: id,
    objectLabel: action.title,
    summary: `${number} dibuat untuk ${nameOf(work.db, action.picId)}, batas waktu ${action.deadline}.`,
    changes: [{ field: "PIC", before: null, after: nameOf(work.db, action.picId) }, { field: "Verifikator", before: null, after: nameOf(work.db, action.verifierId) }],
  });
  notify(work, [action.picId, ...action.supporterIds], { kind: "tugas-baru", entityType: "action", entityId: id, message: `Tugas baru ${number}: ${action.title} (batas waktu ${action.deadline}).` }, actor.id);

  return ok(work.db, { actionId: id });
}

export type ProgressInput = { status: "berjalan" | "menunggu_verifikasi"; progress: number; note: string; obstacle: string; evidence: string };

export function updateActionProgress(db: DemoDb, actor: Actor, actionId: string, input: ProgressInput): CommandResult<{ actionId: string }> {
  const action = byId(db.actions, actionId);

  if (!action || !canViewAction(db, actor, action)) return notFound("Tindak lanjut");
  if (!canUpdateActionProgress(db, actor, action)) return forbidden();
  if (action.status !== "belum_dimulai" && action.status !== "berjalan") return fail("locked", "Tindak lanjut ini tidak dapat diperbarui pada status saat ini.");

  const done = input.status === "menunggu_verifikasi";
  const value = Number(input.progress);

  if (!Number.isFinite(value) || value < 0 || value > 100) return fail("invalid", "Progres harus berupa angka 0–100.", "progress");

  if (done) {
    if (!input.note.trim() && !input.evidence.trim()) return fail("invalid", "Isi catatan atau bukti penyelesaian sebelum diajukan.", "note");
  } else if (!input.note.trim()) {
    return fail("invalid", "Catatan progres wajib diisi.", "note");
  }

  const evidence = input.evidence.trim();

  if (evidence && !/^https?:\/\/\S+$/i.test(evidence) && evidence.length < 5) return fail("invalid", "Isi tautan (https://…) atau uraian bukti yang jelas.", "evidence");
  if (input.note.length > 2000 || input.obstacle.length > 2000 || evidence.length > 1000) return fail("invalid", "Isian terlalu panjang.", "note");

  const work = begin(db);
  const target = byId(work.db.actions, actionId)!;
  const before = target.status;

  target.status = input.status;
  target.progress = done ? 100 : Math.round(value);
  target.updatedAt = work.now;

  work.db.actionUpdates.push({
    id: nextId(work.db, "upd"),
    actionId,
    at: work.now,
    actorId: actor.id,
    action: done ? "Diajukan untuk verifikasi" : "Progres diperbarui",
    status: target.status,
    progress: target.progress,
    note: input.note.trim() || null,
    obstacle: input.obstacle.trim() || null,
    evidence: evidence || null,
  });

  audit(work, actor, {
    action: done ? "Ajukan" : "Ubah",
    objectType: "Action item",
    objectId: actionId,
    objectLabel: target.title,
    summary: done ? `${target.number} diajukan untuk verifikasi.` : `Progres ${target.number} menjadi ${target.progress}%.`,
    changes: [{ field: "Status", before: ACTION_STATUS_LABEL[before], after: ACTION_STATUS_LABEL[target.status] }, { field: "Progres", before: null, after: `${target.progress}%` }],
  });

  if (done) notify(work, [target.verifierId], { kind: "verifikasi", entityType: "action", entityId: actionId, message: `${target.number} menunggu verifikasi Anda: ${target.title}` }, actor.id);

  return ok(work.db, { actionId });
}

export function verifyAction(db: DemoDb, actor: Actor, actionId: string, decision: "ok" | "rework", note: string): CommandResult<{ actionId: string }> {
  const action = byId(db.actions, actionId);

  if (!action || !canViewAction(db, actor, action)) return notFound("Tindak lanjut");
  if (!canVerifyAction(db, actor, action)) return forbidden();
  if (decision === "rework" && !note.trim()) return fail("invalid", "Komentar wajib diisi saat meminta perbaikan.", "verifyNote");
  if (note.length > 2000) return fail("invalid", "Komentar maksimal 2000 karakter.", "verifyNote");

  const work = begin(db);
  const target = byId(work.db.actions, actionId)!;
  const before = target.status;

  if (decision === "ok") {
    target.status = "selesai";
    target.progress = 100;
    target.completedAt = work.db.settings.referenceDate;
  } else {
    target.status = "berjalan";
    target.progress = Math.min(target.progress, 90);
    target.completedAt = null;
  }

  target.updatedAt = work.now;
  work.db.actionUpdates.push({ id: nextId(work.db, "upd"), actionId, at: work.now, actorId: actor.id, action: decision === "ok" ? "Diverifikasi selesai" : "Perbaikan diminta", status: target.status, progress: target.progress, note: note.trim() || null, obstacle: null, evidence: null });

  audit(work, actor, {
    action: "Verifikasi",
    objectType: "Action item",
    objectId: actionId,
    objectLabel: target.title,
    summary: decision === "ok" ? `${target.number} diverifikasi selesai.` : `${target.number} dikembalikan untuk diperbaiki. ${note.trim()}`,
    changes: [{ field: "Status", before: ACTION_STATUS_LABEL[before], after: ACTION_STATUS_LABEL[target.status] }],
  });
  notify(work, [target.picId, ...target.supporterIds.filter(() => decision === "ok")], decision === "ok"
    ? { kind: "tugas-selesai", entityType: "action", entityId: actionId, message: `${target.number} telah diverifikasi selesai: ${target.title}` }
    : { kind: "tugas-baru", entityType: "action", entityId: actionId, message: `${target.number} dikembalikan untuk diperbaiki: ${note.trim()}` }, actor.id);

  return ok(work.db, { actionId });
}

export function reassignAction(db: DemoDb, actor: Actor, actionId: string, change: { deadline?: string; picId?: string }, reason: string): CommandResult<{ actionId: string }> {
  const action = byId(db.actions, actionId);

  if (!action || !canViewAction(db, actor, action)) return notFound("Tindak lanjut");
  if (!canManageAction(db, actor, action)) return forbidden();
  if (!isOpenStatus(action.status)) return fail("locked", "Tindak lanjut ini sudah ditutup.");

  const deadlineChanged = !!change.deadline && change.deadline !== action.deadline;
  const picChanged = !!change.picId && change.picId !== action.picId;

  if (!deadlineChanged && !picChanged) return fail("invalid", "Pilih batas waktu atau PIC baru yang berbeda dari saat ini.", "reason");
  if (!reason.trim()) return fail("invalid", "Alasan perubahan wajib diisi.", "reason");
  if (deadlineChanged && change.deadline! < db.settings.referenceDate) return fail("invalid", "Batas waktu tidak boleh sebelum hari ini.", "deadline");
  if (picChanged && (!isActiveUser(db, change.picId!) || change.picId === action.verifierId)) return fail("invalid", "PIC baru harus pengguna aktif dan bukan verifikator.", "pic");

  const work = begin(db);
  const target = byId(work.db.actions, actionId)!;
  const parts: string[] = [];

  if (deadlineChanged) parts.push(`Batas Waktu ${target.deadline} → ${change.deadline}`);
  if (picChanged) parts.push(`PIC ${nameOf(work.db, target.picId)} → ${nameOf(work.db, change.picId!)}`);

  const previousPic = target.picId;

  if (deadlineChanged) target.deadline = change.deadline!;
  if (picChanged) {
    target.picId = change.picId!;
    target.supporterIds = target.supporterIds.filter((id) => id !== change.picId);
  }

  target.updatedAt = work.now;
  work.db.actionUpdates.push({ id: nextId(work.db, "upd"), actionId, at: work.now, actorId: actor.id, action: "Penugasan diubah", status: target.status, progress: target.progress, note: `${parts.join("; ")}. Alasan: ${reason.trim()}`, obstacle: null, evidence: null });

  audit(work, actor, { action: "Ubah", objectType: "Action item", objectId: actionId, objectLabel: target.title, summary: `Penugasan ${target.number} diubah. Alasan: ${reason.trim()}`, changes: parts.map((p) => ({ field: "Penugasan", before: null, after: p })) });
  notify(work, [target.picId, picChanged ? previousPic : null], { kind: "tugas-baru", entityType: "action", entityId: actionId, message: `Penugasan ${target.number} berubah: ${parts.join("; ")}.` }, actor.id);

  return ok(work.db, { actionId });
}

export function cancelAction(db: DemoDb, actor: Actor, actionId: string, reason: string): CommandResult<{ actionId: string }> {
  const action = byId(db.actions, actionId);

  if (!action || !canViewAction(db, actor, action)) return notFound("Tindak lanjut");
  if (!canManageAction(db, actor, action)) return forbidden();
  if (!isOpenStatus(action.status)) return fail("locked", "Tindak lanjut ini sudah ditutup.");
  if (!reason.trim()) return fail("invalid", "Alasan pembatalan wajib diisi.", "reason");

  const work = begin(db);
  const target = byId(work.db.actions, actionId)!;
  const before = target.status;

  target.status = "dibatalkan";
  target.updatedAt = work.now;
  work.db.actionUpdates.push({ id: nextId(work.db, "upd"), actionId, at: work.now, actorId: actor.id, action: "Dibatalkan", status: "dibatalkan", progress: target.progress, note: reason.trim(), obstacle: null, evidence: null });

  audit(work, actor, { action: "Ubah", objectType: "Action item", objectId: actionId, objectLabel: target.title, summary: `${target.number} dibatalkan. Alasan: ${reason.trim()}`, changes: [{ field: "Status", before: ACTION_STATUS_LABEL[before], after: ACTION_STATUS_LABEL.dibatalkan }] });
  notify(work, [target.picId, ...target.supporterIds], { kind: "tugas-baru", entityType: "action", entityId: actionId, message: `${target.number} dibatalkan: ${reason.trim()}` }, actor.id);

  return ok(work.db, { actionId });
}
