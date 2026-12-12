import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { addActionNote, cancelAction, createAction, reassignAction, updateActionProgress, verifyAction, type ActionInput } from "@/domain/commands/actions";
import { setUserAssignments } from "@/domain/commands/admin";
import { advanceMeeting, assignNotetaker, createMeeting, saveRoster, updateMeeting, type MeetingInput } from "@/domain/commands/meetings";
import { decisionsAwaitingFollowUp, reviewMinute, saveMinuteDraft, submitMinute } from "@/domain/commands/minutes";
import { clockIso } from "@/domain/core";
import type { Actor, CommandResult, DemoDb, MinuteContentRec } from "@/domain/types";
import { buildSeed as seedWithApprovals } from "@/data/demo/seed";

/** Uji ini memeriksa aturan perintahnya sendiri; penegakan persetujuan administrasi (M62) dimatikan dan diuji di demo-scoped-admin.test.ts. */
const buildSeed = (): ReturnType<typeof seedWithApprovals> => ({ ...seedWithApprovals(), approvalsOff: true });
import { completedOnTime, isOverdue, type ActionItem } from "@/lib/actions";
import { completionMoment, deadlineMoment, isValidClockTime } from "@/lib/deadline";
import { setSimulatedNow, setSimulatedToday } from "@/lib/demo/clock";

/**
 * Keselarasan Mode Demo dengan PRD YP-MMS v1.0 (aturan yang dikoreksi setelah membaca PRD asli).
 * Tes ini memeriksa MAKNA BISNIS yang sama dengan PRD, bukan struktur data. Produksi (database) harus memenuhi hasil
 * bisnis yang sama dengan mekanisme berbeda; lihat docs/production/DEMO_PRODUCTION_ACCEPTANCE_MATRIX.md.
 */

const actorOf = (db: DemoDb, userId: string): Actor => ({ id: userId, role: db.profiles.find((p) => p.id === userId)!.role });

function must<T>(result: CommandResult<T>): { db: DemoDb; data: T } {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return { db: result.db, data: result.data };
}

const baseInput: MeetingInput = {
  title: "Rapat Koordinasi Uji PRD",
  purpose: "Uji keselarasan PRD",
  meetingTypeId: "koordinasi",
  orgNodeId: "laz-program",
  classification: "internal",
  mode: "luring",
  location: "Ruang A",
  meetingUrl: "",
  date: "2026-11-16",
  startTime: "09:00",
  endTime: "10:00",
  leaderId: "demo-pimpinan",
  notetakerId: "demo-notulis",
  participantIds: ["demo-staff"],
  agenda: [{ topic: "Pembukaan dan evaluasi", ownerId: "demo-manager", durationMinutes: 30 }],
};

const decisionContent = (decisions: MinuteContentRec["decisions"]): MinuteContentRec => ({
  agendaNotes: [{ agendaOrder: 1, discussion: "Evaluasi dibahas dan disepakati." }],
  conclusion: "Evaluasi diterima.",
  obstacles: "",
  recommendations: "",
  decisions,
});

/** Rapat selesai dengan notulen yang sudah diajukan untuk ditinjau. */
function submittedMinute(decisions: MinuteContentRec["decisions"]) {
  let db = buildSeed();
  const created = must(createMeeting(db, actorOf(db, "demo-manager"), baseInput));

  db = created.db;

  const meetingId = created.data.meetingId;

  db = must(advanceMeeting(db, actorOf(db, "demo-pimpinan"), meetingId, "berlangsung")).db;
  db = must(advanceMeeting(db, actorOf(db, "demo-pimpinan"), meetingId, "selesai")).db;
  db = must(submitMinute(db, actorOf(db, "demo-notulis"), meetingId, decisionContent(decisions))).db;

  return { db, meetingId };
}

const actionInput = (meetingId: string, over: Partial<ActionInput> = {}): ActionInput => ({
  title: "Perbaiki jadwal layanan",
  meetingId,
  decisionId: "d1",
  picId: "demo-staff",
  supporterIds: [],
  deadline: "2026-11-20",
  deadlineTime: "17:00",
  priority: "normal",
  expectedResult: "Jadwal baru berlaku",
  verifierId: "demo-pimpinan",
  ...over,
});

describe("PRD 10 aturan 6: keputusan yang memerlukan aksi wajib punya tindak lanjut sebelum persetujuan (PD-1, 2026-12-07)", () => {
  const decisions = [{ id: "d1", text: "Jadwal layanan diperbaiki", basis: "Keluhan peserta", needsAction: true }];

  it("approval is held while a needs-action decision has no follow-up; revise is never held", () => {
    const { db, meetingId } = submittedMinute(decisions);

    expect(decisionsAwaitingFollowUp(db, meetingId).map((d) => d.id)).toEqual(["d1"]);

    const held = reviewMinute(db, actorOf(db, "demo-pimpinan"), meetingId, "approve", "");

    expect(held.ok).toBe(false);
    expect(held.ok ? "" : held.error.message).toContain("belum memiliki tindak lanjut");
    expect(db.minutes.find((m) => m.meetingId === meetingId)!.status).toBe("menunggu_review");
    expect(reviewMinute(db, actorOf(db, "demo-pimpinan"), meetingId, "revise", "Perbaiki penanda keputusan").ok).toBe(true);
  });

  it("a follow-up created during review allows approval; a cancelled one does not count", () => {
    const { db, meetingId } = submittedMinute(decisions);
    const created = must(createAction(db, actorOf(db, "demo-pimpinan"), actionInput(meetingId)));
    let next = created.db;

    expect(decisionsAwaitingFollowUp(next, meetingId)).toEqual([]);

    const cancelled = must(cancelAction(next, actorOf(next, "demo-pimpinan"), created.data.actionId, "Tidak jadi")).db;

    expect(decisionsAwaitingFollowUp(cancelled, meetingId).map((d) => d.id)).toEqual(["d1"]);
    expect(reviewMinute(cancelled, actorOf(cancelled, "demo-pimpinan"), meetingId, "approve", "").ok).toBe(false);

    const approved = must(reviewMinute(next, actorOf(next, "demo-pimpinan"), meetingId, "approve", ""));

    next = approved.db;
    expect(approved.data).toMatchObject({ status: "disetujui", awaitingFollowUp: 0 });
    expect(next.minutes.find((m) => m.meetingId === meetingId)!.status).toBe("disetujui");
  });

  it("an unassigned note is not a follow-up: it does not satisfy the rule (open decision PD-3)", () => {
    const { db, meetingId } = submittedMinute(decisions);
    const withNote = must(addActionNote(db, actorOf(db, "demo-notulis"), { meetingId, decisionId: "d1", text: "Dipantau saja, tanpa PIC" }));

    expect(withNote.db.actionNotes).toHaveLength(1);
    expect(withNote.db.actions.length).toBe(db.actions.length); // no ActionRec was created
    expect(decisionsAwaitingFollowUp(withNote.db, meetingId).map((d) => d.id)).toEqual(["d1"]);
  });

  it("unassigned notes: only people who may create follow-ups; valid text and decision", () => {
    const { db, meetingId } = submittedMinute(decisions);

    expect(addActionNote(db, actorOf(db, "demo-staff"), { meetingId, decisionId: null, text: "Catatan uji" }).ok).toBe(false);
    expect(addActionNote(db, actorOf(db, "demo-notulis"), { meetingId, decisionId: null, text: "ab" }).ok).toBe(false);
    expect(addActionNote(db, actorOf(db, "demo-notulis"), { meetingId, decisionId: "d99", text: "Catatan uji" }).ok).toBe(false);
    expect(addActionNote(db, actorOf(db, "demo-notulis"), { meetingId: "tidak-ada", decisionId: null, text: "Catatan uji" }).ok).toBe(false);
    expect(addActionNote(db, actorOf(db, "demo-pimpinan"), { meetingId, decisionId: null, text: "Catatan uji" }).ok).toBe(true);
  });
});

describe("PRD 8.2: lima status tindak lanjut, perbaikan tanpa status baru", () => {
  it("rework returns the action to Berjalan; no status outside the five ever appears", () => {
    const { db, meetingId } = submittedMinute([{ id: "d1", text: "Jadwal layanan diperbaiki", basis: "", needsAction: true }]);
    let next = must(createAction(db, actorOf(db, "demo-pimpinan"), actionInput(meetingId))).db;
    const id = next.actions.at(-1)!.id;
    const staff = actorOf(next, "demo-staff");

    next = must(updateActionProgress(next, staff, id, { status: "menunggu_verifikasi", progress: 100, note: "Selesai", obstacle: "", evidence: "" })).db;
    next = must(verifyAction(next, actorOf(next, "demo-pimpinan"), id, "rework", "Belum lengkap")).db;

    const action = next.actions.find((a) => a.id === id)!;

    expect(action.status).toBe("berjalan");
    expect(action.completedAt).toBeNull();

    const allowed = ["belum_dimulai", "berjalan", "menunggu_verifikasi", "selesai", "dibatalkan"];

    expect(next.actions.every((a) => allowed.includes(a.status))).toBe(true);
    expect(next.actionUpdates.every((u) => allowed.includes(u.status))).toBe(true);
  });
});

describe("PRD 8.2 dan 14.3: tenggat = tanggal dan waktu", () => {
  it("a new follow-up needs both a date and a valid time", () => {
    const { db, meetingId } = submittedMinute([{ id: "d1", text: "Jadwal layanan diperbaiki", basis: "", needsAction: true }]);
    const leader = actorOf(db, "demo-pimpinan");

    expect(createAction(db, leader, actionInput(meetingId, { deadlineTime: "" })).ok).toBe(false);
    expect(createAction(db, leader, actionInput(meetingId, { deadlineTime: "25:00" })).ok).toBe(false);
    expect(createAction(db, leader, actionInput(meetingId, { deadlineTime: "9:5" })).ok).toBe(false);
    expect(createAction(db, leader, actionInput(meetingId, { deadline: "" })).ok).toBe(false);

    const created = must(createAction(db, leader, actionInput(meetingId)));

    expect(created.db.actions.find((a) => a.id === created.data.actionId)).toMatchObject({ deadline: "2026-11-20", deadlineTime: "17:00" });
    expect(created.db.audit.at(-1)!.summary).toContain("2026-11-20 17:00");
  });

  it("a deadline earlier today than the simulated clock is rejected; later today is accepted (demo simplification, open decision N15)", () => {
    const { db, meetingId } = submittedMinute([{ id: "d1", text: "Jadwal layanan diperbaiki", basis: "", needsAction: true }]);
    const leader = actorOf(db, "demo-pimpinan");
    const now = clockIso(db);
    const today = now.slice(0, 10);

    expect(createAction(db, leader, actionInput(meetingId, { deadline: today, deadlineTime: "00:01" })).ok).toBe(false);
    expect(createAction(db, leader, actionInput(meetingId, { deadline: today, deadlineTime: "23:59" })).ok).toBe(true);
  });

  it("changing only the time of an existing deadline counts as a change and needs a reason", () => {
    const { db, meetingId } = submittedMinute([{ id: "d1", text: "Jadwal layanan diperbaiki", basis: "", needsAction: true }]);
    const leader = actorOf(db, "demo-pimpinan");
    const created = must(createAction(db, leader, actionInput(meetingId)));

    expect(reassignAction(created.db, leader, created.data.actionId, { deadlineTime: "17:00" }, "Alasan cukup").ok).toBe(false); // nothing changed
    expect(reassignAction(created.db, leader, created.data.actionId, { deadlineTime: "15:30" }, " ").ok).toBe(false); // reason required

    const moved = must(reassignAction(created.db, leader, created.data.actionId, { deadlineTime: "15:30" }, "Rapat dimajukan"));
    const rec = moved.db.actions.find((a) => a.id === created.data.actionId)!;

    expect(rec).toMatchObject({ deadline: "2026-11-20", deadlineTime: "15:30" });
    expect(moved.db.actionUpdates.at(-1)!.note).toContain("17:00");
  });

  it("completion is stored as a moment and on-time is judged at the hour level", () => {
    const { db, meetingId } = submittedMinute([{ id: "d1", text: "Jadwal layanan diperbaiki", basis: "", needsAction: true }]);
    let next = must(createAction(db, actorOf(db, "demo-pimpinan"), actionInput(meetingId, { deadline: clockIso(db).slice(0, 10), deadlineTime: "23:59" }))).db;
    const id = next.actions.at(-1)!.id;

    next = must(updateActionProgress(next, actorOf(next, "demo-staff"), id, { status: "menunggu_verifikasi", progress: 100, note: "Selesai", obstacle: "", evidence: "" })).db;
    next = must(verifyAction(next, actorOf(next, "demo-pimpinan"), id, "ok", "")).db;

    const done = next.actions.find((a) => a.id === id)!;

    expect(done.completedAt).toMatch(/^2026-11-10T[0-9]{2}:[0-9]{2}:[0-9]{2}\+07:00$/);
    expect(completionMoment(done.completedAt!) <= deadlineMoment(done.deadline, done.deadlineTime)).toBe(true);
  });

  it("pure helpers: legacy date-only data ends at 23:59; invalid times fall back; ISO comparison is consistent", () => {
    expect(deadlineMoment("2026-11-14")).toBe("2026-11-14T23:59:00+07:00");
    expect(deadlineMoment("2026-11-14", "bad")).toBe("2026-11-14T23:59:00+07:00");
    expect(deadlineMoment("2026-11-14", "08:30")).toBe("2026-11-14T08:30:00+07:00");
    expect(completionMoment("2026-11-14")).toBe("2026-11-14T23:59:00+07:00");
    expect(completionMoment("2026-11-14T10:00:00+07:00")).toBe("2026-11-14T10:00:00+07:00");
    expect(["00:00", "23:59", "12:30"].every(isValidClockTime)).toBe(true);
    expect(["24:00", "9:00", "12:60", ""].some(isValidClockTime)).toBe(false);
  });

  it("overdue (PRD 14.3) compares against the current time, not only the date", () => {
    const item: ActionItem = {
      id: "t", number: "AI-T", title: "t", pic: "p", supporters: [], deadline: "2026-11-10", deadlineTime: "10:00", priority: "Normal",
      status: "Berjalan", progress: 10, expectedResult: "", verifier: "v", updates: [],
    };

    expect(isOverdue(item, "2026-11-10", "2026-11-10T09:30:00+07:00")).toBe(false);
    expect(isOverdue(item, "2026-11-10", "2026-11-10T10:30:00+07:00")).toBe(true);
    expect(isOverdue({ ...item, deadlineTime: undefined }, "2026-11-10", "2026-11-10T10:30:00+07:00")).toBe(false); // legacy: end of day
    expect(isOverdue({ ...item, status: "Selesai" }, "2026-11-10", "2026-11-10T10:30:00+07:00")).toBe(false);
    expect(completedOnTime({ ...item, completedAt: "2026-11-10T09:59:00+07:00" })).toBe(true);
    expect(completedOnTime({ ...item, completedAt: "2026-11-10T10:01:00+07:00" })).toBe(false);
    expect(completedOnTime({ ...item, deadlineTime: undefined, completedAt: "2026-11-10" })).toBe(true); // legacy date-only
  });

  it("the simulated clock feeds the UI overdue check and is reset on leaving demo", () => {
    const item: ActionItem = {
      id: "t", number: "AI-T", title: "t", pic: "p", supporters: [], deadline: "2026-11-10", deadlineTime: "10:00", priority: "Normal",
      status: "Berjalan", progress: 10, expectedResult: "", verifier: "v", updates: [],
    };

    setSimulatedToday("2026-11-10");
    setSimulatedNow("2026-11-10T11:00:00+07:00");
    expect(isOverdue(item)).toBe(true);
    setSimulatedNow("2026-11-10T09:00:00+07:00");
    expect(isOverdue(item)).toBe(false);
    setSimulatedToday(null); // leaving demo clears the simulated moment too
    setSimulatedNow(null);
  });
});

describe("PRD 5 dan 7: kehadiran diisi peserta, dilengkapi notulis", () => {
  const rosterOf = (db: DemoDb, meetingId: string) => db.participants.filter((p) => p.meetingId === meetingId);

  it("the notetaker completes attendance for every participant but cannot add or remove people", () => {
    const created = must(createMeeting(buildSeed(), actorOf(buildSeed(), "demo-manager"), baseInput));
    const { db } = created;
    const meetingId = created.data.meetingId;
    const rows = rosterOf(db, meetingId).map((p) => ({ userId: p.userId, attendanceStatus: "Hadir", absenceNote: "" }));
    const notetaker = actorOf(db, "demo-notulis");

    const filled = must(saveRoster(db, notetaker, meetingId, rows));

    expect(rosterOf(filled.db, meetingId).every((p) => p.attendanceStatus === "Hadir")).toBe(true);
    expect(saveRoster(db, notetaker, meetingId, rows.slice(1)).ok).toBe(false); // removal
    expect(saveRoster(db, notetaker, meetingId, [...rows, { userId: "demo-kepala-divisi", attendanceStatus: "Hadir", absenceNote: "" }]).ok).toBe(false); // addition
  });

  it("an ordinary participant still only fills their own row; the leader (not a manager) cannot fill others", () => {
    const created = must(createMeeting(buildSeed(), actorOf(buildSeed(), "demo-manager"), baseInput));
    const { db } = created;
    const meetingId = created.data.meetingId;
    const all = rosterOf(db, meetingId);
    const own = all.map((p) => ({ userId: p.userId, attendanceStatus: p.userId === "demo-staff" ? "Hadir" : p.attendanceStatus, absenceNote: "" }));
    const others = all.map((p) => ({ userId: p.userId, attendanceStatus: "Hadir", absenceNote: "" }));
    const staff = actorOf(db, "demo-staff");

    expect(saveRoster(db, staff, meetingId, own).ok).toBe(true);
    expect(saveRoster(db, staff, meetingId, others).ok).toBe(false);
    expect(saveRoster(db, actorOf(db, "demo-pimpinan"), meetingId, others).ok).toBe(false);
  });

  it("an unknown attendance status is still rejected for the notetaker", () => {
    const created = must(createMeeting(buildSeed(), actorOf(buildSeed(), "demo-manager"), baseInput));
    const rows = rosterOf(created.db, created.data.meetingId).map((p) => ({ userId: p.userId, attendanceStatus: "Ngopi", absenceNote: "" }));

    expect(saveRoster(created.db, actorOf(created.db, "demo-notulis"), created.data.meetingId, rows).ok).toBe(false);
  });
});

describe("PRD 10 aturan 3: notulis dapat ditetapkan kemudian oleh pengelola", () => {
  it("a manager assigns the notetaker after the meeting has started; others cannot; the new notetaker becomes a participant", () => {
    let db = buildSeed();
    const created = must(createMeeting(db, actorOf(db, "demo-manager"), { ...baseInput, notetakerId: null }));

    db = created.db;

    const meetingId = created.data.meetingId;

    expect(db.meetings.find((m) => m.id === meetingId)!.notetakerId).toBeNull();

    db = must(advanceMeeting(db, actorOf(db, "demo-pimpinan"), meetingId, "berlangsung")).db;
    expect(updateMeeting(db, actorOf(db, "demo-manager"), meetingId, { ...baseInput, notetakerId: "demo-notulis" }).ok).toBe(false); // full edit stays locked

    expect(assignNotetaker(db, actorOf(db, "demo-staff"), meetingId, "demo-notulis").ok).toBe(false);
    expect(assignNotetaker(db, actorOf(db, "demo-pimpinan"), meetingId, "demo-notulis").ok).toBe(false); // leader is not a manager

    const assigned = must(assignNotetaker(db, actorOf(db, "demo-manager"), meetingId, "demo-notulis"));

    expect(assigned.db.meetings.find((m) => m.id === meetingId)!.notetakerId).toBe("demo-notulis");
    expect(assigned.db.participants.some((p) => p.meetingId === meetingId && p.userId === "demo-notulis")).toBe(true);
    expect(assigned.db.audit.at(-1)).toMatchObject({ objectType: "Rapat", changes: [{ field: "Notulis", before: null, after: expect.any(String) }] });
    expect(assignNotetaker(assigned.db, actorOf(db, "demo-manager"), meetingId, "demo-notulis").ok).toBe(false); // unchanged
  });

  it("cannot be assigned on a cancelled meeting or to an inactive user", () => {
    const created = must(createMeeting(buildSeed(), actorOf(buildSeed(), "demo-manager"), { ...baseInput, notetakerId: null }));
    const inactive = structuredClone(created.db);

    inactive.profiles.find((p) => p.id === "demo-notulis")!.isActive = false;
    expect(assignNotetaker(inactive, actorOf(inactive, "demo-manager"), created.data.meetingId, "demo-notulis").ok).toBe(false);

    const cancelled = structuredClone(created.db);

    cancelled.meetings.find((m) => m.id === created.data.meetingId)!.status = "dibatalkan";
    expect(assignNotetaker(cancelled, actorOf(cancelled, "demo-manager"), created.data.meetingId, "demo-notulis").ok).toBe(false);
  });
});

describe("PRD 8.1: moderator opsional", () => {
  it("a meeting may have no moderator (default) or one active moderator who also becomes a participant", () => {
    const db = buildSeed();
    const none = must(createMeeting(db, actorOf(db, "demo-manager"), baseInput));

    expect(none.db.meetings.find((m) => m.id === none.data.meetingId)!.moderatorId ?? null).toBeNull();

    const withModerator = must(createMeeting(db, actorOf(db, "demo-manager"), { ...baseInput, moderatorId: "demo-kepala-divisi" }));
    const rec = withModerator.db.meetings.find((m) => m.id === withModerator.data.meetingId)!;

    expect(rec.moderatorId).toBe("demo-kepala-divisi");
    expect(withModerator.db.participants.some((p) => p.meetingId === rec.id && p.userId === "demo-kepala-divisi")).toBe(true);
  });

  it("an unknown or inactive moderator is rejected; changing the moderator is recorded in the audit changes", () => {
    const db = buildSeed();

    expect(createMeeting(db, actorOf(db, "demo-manager"), { ...baseInput, moderatorId: "tidak-ada" }).ok).toBe(false);

    const created = must(createMeeting(db, actorOf(db, "demo-manager"), baseInput));
    const updated = must(updateMeeting(created.db, actorOf(created.db, "demo-manager"), created.data.meetingId, { ...baseInput, moderatorId: "demo-kepala-divisi" }));

    expect(updated.db.audit.at(-1)!.changes).toEqual(expect.arrayContaining([expect.objectContaining({ field: "Moderator", before: null })]));
  });
});

describe("PRD FR-008 dan 8.1: kategori dan penanggung jawab keputusan", () => {
  it("are stored with the minute content, validated, and survive submission into the version history", () => {
    let db = buildSeed();
    const created = must(createMeeting(db, actorOf(db, "demo-manager"), baseInput));

    db = created.db;

    const meetingId = created.data.meetingId;
    const notulis = actorOf(db, "demo-notulis");
    const content = decisionContent([{ id: "d1", text: "Jadwal diperbaiki", basis: "", needsAction: true, category: "Operasional", ownerId: "demo-manager" }]);

    db = must(saveMinuteDraft(db, notulis, meetingId, content)).db;
    expect(db.minutes.find((m) => m.meetingId === meetingId)!.content.decisions[0]).toMatchObject({ category: "Operasional", ownerId: "demo-manager" });

    db = must(submitMinute(db, notulis, meetingId, content)).db;
    expect(db.minuteVersions.find((v) => v.meetingId === meetingId)!.content.decisions[0]).toMatchObject({ category: "Operasional", ownerId: "demo-manager" });
  });

  it("rejects an inactive or unknown owner and an over-long category; both attributes stay optional", () => {
    const db = buildSeed();
    const created = must(createMeeting(db, actorOf(db, "demo-manager"), baseInput));
    const notulis = actorOf(created.db, "demo-notulis");
    const id = created.data.meetingId;
    const inactive = structuredClone(created.db);

    inactive.profiles.find((p) => p.id === "demo-staff")!.isActive = false;

    expect(saveMinuteDraft(created.db, notulis, id, decisionContent([{ id: "d1", text: "x", basis: "", needsAction: false, ownerId: "tidak-ada" }])).ok).toBe(false);
    expect(saveMinuteDraft(inactive, actorOf(inactive, "demo-notulis"), id, decisionContent([{ id: "d1", text: "x", basis: "", needsAction: false, ownerId: "demo-staff" }])).ok).toBe(false);
    expect(saveMinuteDraft(created.db, notulis, id, decisionContent([{ id: "d1", text: "x", basis: "", needsAction: false, category: "k".repeat(61) }])).ok).toBe(false);
    expect(saveMinuteDraft(created.db, notulis, id, decisionContent([{ id: "d1", text: "x", basis: "", needsAction: false }])).ok).toBe(true);
  });
});

describe("PRD 19: riwayat penugasan organisasi (simulasi demo)", () => {
  it("records the baseline, ends removed assignments and starts new ones, without rewriting history", () => {
    let db = buildSeed();
    const admin = actorOf(db, "demo-super-admin");
    const before = db.assignments.filter((a) => a.userId === "demo-staff");

    expect(before.length).toBeGreaterThan(0);
    expect(db.assignmentHistory ?? []).toEqual([]);

    const keep = before.map((a) => ({ orgNodeId: a.orgNodeId, positionId: a.positionId }));
    const other = db.orgNodes.find((n) => n.kind === "departemen" && n.isActive && !before.some((a) => a.orgNodeId === n.id))!;

    // Move: end every current assignment, start a new one.
    db = must(setUserAssignments(db, admin, "demo-staff", [{ orgNodeId: other.id, positionId: before[0].positionId }])).db;

    const history = db.assignmentHistory!.filter((h) => h.userId === "demo-staff");
    const ended = history.filter((h) => h.endedAt !== null);
    const open = history.filter((h) => h.endedAt === null);

    expect(ended).toHaveLength(before.length);
    expect(ended.every((h) => h.changedBy === null)).toBe(true); // baseline (pre-history) rows
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ orgNodeId: other.id, changedBy: "demo-super-admin" });

    // Move back: the previous history stays, a new open row is added.
    db = must(setUserAssignments(db, admin, "demo-staff", keep)).db;

    const after = db.assignmentHistory!.filter((h) => h.userId === "demo-staff");

    expect(after.length).toBeGreaterThan(history.length);
    expect(after.filter((h) => h.endedAt === null)).toHaveLength(keep.length);
    expect(after.filter((h) => h.orgNodeId === other.id)[0].endedAt).not.toBeNull();
  });

  it("an unchanged assignment set writes no history and no audit", () => {
    const db = buildSeed();
    const current = db.assignments.filter((a) => a.userId === "demo-staff").map((a) => ({ orgNodeId: a.orgNodeId, positionId: a.positionId }));
    const result = must(setUserAssignments(db, actorOf(db, "demo-super-admin"), "demo-staff", current));

    expect(result.db.assignmentHistory ?? []).toEqual([]);
    expect(result.db.audit.length).toBe(db.audit.length);
  });
});

describe("batas demo: tetap mandiri dan tidak bergantung pada Supabase", () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

  it("the shared deadline helpers and the clock have no imports at all (no server, no Supabase)", () => {
    expect(read("src/lib/deadline.ts")).not.toMatch(/^\s*import\s/m);
    expect(read("src/lib/demo/clock.ts")).not.toMatch(/^\s*import\s/m);
  });

  it("the changed domain files do not import Supabase or server-only modules", () => {
    for (const file of ["src/domain/core.ts", "src/domain/commands/actions.ts", "src/domain/commands/meetings.ts", "src/domain/commands/minutes.ts", "src/domain/commands/admin.ts", "src/domain/notification-selectors.ts"]) {
      expect(read(file), file).not.toMatch(/supabase|server-only|next\/headers/);
    }
  });
});
