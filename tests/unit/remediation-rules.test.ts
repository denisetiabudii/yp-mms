import { describe, expect, it } from "vitest";

import { buildSeed } from "@/data/demo/seed";
import { canCreateAnyAction, canCreateAnyMeeting, mayPickPeople } from "@/domain/capabilities";
import { setCompletionRule, setReviewSla, saveMeetingType } from "@/domain/commands/admin";
import { cancelMeeting, saveRoster } from "@/domain/commands/meetings";
import type { Actor, DemoDb, MeetingRec } from "@/domain/types";
import { allowedStatuses, attendanceLockReason } from "@/lib/attendance";
import { parseAuditFilters } from "@/lib/audit";
import { buildSearchIndex, searchIndex } from "@/lib/global-search";
import { toSaveArgs, toWibIso, validateMeetingWrite, type MeetingWrite } from "@/lib/meeting-data/write";
import { buildReport, EMPTY_FILTERS } from "@/lib/reports";
import { meetingTypeCode, reviewSlaDays } from "@/lib/workflow-settings";

/** Regresi untuk temuan yang diperbaiki (audit 66 butir dan celah PRD). Aturan database diuji di tests/db/remediation. */

const actorOf = (db: DemoDb, id: string): Actor => ({ id, role: db.profiles.find((p) => p.id === id)!.role });
const rowsOf = (db: DemoDb, meetingId: string) => db.participants.filter((p) => p.meetingId === meetingId).map((p) => ({ userId: p.userId, attendanceStatus: p.attendanceStatus, absenceNote: p.absenceNote ?? "" }));
const admin = (db: DemoDb) => actorOf(db, "demo-super-admin");

/** Rapat yang dapat dikelola seseorang pada data benih, dalam status tertentu. */
function managed(db: DemoDb, change: Partial<MeetingRec>) {
  for (const meeting of db.meetings.filter((m) => m.status === "dijadwalkan" && !m.deletedAt && m.classification !== "rahasia" && !db.minutes.some((n) => n.meetingId === m.id))) {
    for (const profile of db.profiles.filter((p) => ["manager", "direktur_unit"].includes(p.role))) {
      const actor = actorOf(db, profile.id);
      const next: DemoDb = { ...db, meetings: db.meetings.map((m) => (m.id === meeting.id ? { ...m, ...change } : m)) };

      if (saveRoster(db, actor, meeting.id, rowsOf(db, meeting.id).slice(0)).ok) return { db: next, actor, meetingId: meeting.id };
    }
  }

  throw new Error("no manageable meeting in seed");
}

describe("N30: membership is frozen once a meeting starts (Demo matches the database)", () => {
  const seed = buildSeed();
  const outsider = (db: DemoDb, id: string) => db.profiles.find((p) => p.isActive && p.role === "staff" && !db.participants.some((x) => x.meetingId === id && x.userId === p.id))!.id;

  it.each(["berlangsung", "selesai"] as const)("refuses adding a participant when the meeting is %s", (status) => {
    const { db, actor, meetingId } = managed(seed, { status });
    const result = saveRoster(db, actor, meetingId, [...rowsOf(db, meetingId), { userId: outsider(db, meetingId), attendanceStatus: "Belum konfirmasi", absenceNote: "" }]);

    expect(result.ok).toBe(false);
  });

  it("refuses any roster change on a cancelled meeting", () => {
    const { db, actor, meetingId } = managed(seed, {});
    const cancelled = cancelMeeting(db, actor, meetingId, "Uji pembatalan");

    expect(cancelled.ok).toBe(true);
    if (cancelled.ok) expect(saveRoster(cancelled.db, actor, meetingId, rowsOf(db, meetingId)).ok).toBe(false);
  });
});

describe("N62: Demo audit never carries a confidential meeting's title", () => {
  it("uses the neutral label and drops the reason", () => {
    const { db, actor, meetingId } = managed(buildSeed(), {});
    const secret: DemoDb = {
      ...db,
      meetings: db.meetings.map((m) => (m.id === meetingId ? { ...m, classification: "rahasia" } : m)),
      meetingManagers: [...db.meetingManagers, { meetingId, userId: actor.id } as DemoDb["meetingManagers"][number]],
    };
    const result = cancelMeeting(secret, actor, meetingId, "Alasan yang sangat rahasia");

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const added = result.db.audit.slice(secret.audit.length);
    const title = secret.meetings.find((m) => m.id === meetingId)!.title;

    expect(added.length).toBeGreaterThan(0);
    expect(added.every((a) => a.objectLabel === "Rapat Rahasia")).toBe(true);
    expect(JSON.stringify(added)).not.toContain(title);
    expect(JSON.stringify(added)).not.toContain("sangat rahasia");
  });
});

describe("people lists follow the Production boundary", () => {
  const db = buildSeed();

  it("only those who can assign work get the list; Super Admin never", () => {
    expect(mayPickPeople(db, admin(db))).toBe(false);

    for (const profile of db.profiles.filter((p) => p.isActive)) {
      const actor = actorOf(db, profile.id);

      if (canCreateAnyMeeting(db, actor) || canCreateAnyAction(db, actor)) expect(mayPickPeople(db, actor), profile.id).toBe(true);
    }
  });
});

describe("one attendance rule for every screen", () => {
  it("no early Terlambat; approved minutes and cancellation lock the roster", () => {
    expect(allowedStatuses({ status: "Dijadwalkan" })).not.toContain("Terlambat");
    expect(allowedStatuses({ status: "Berlangsung" })).toContain("Terlambat");
    expect(attendanceLockReason({ status: "Selesai", minuteStatus: "Disetujui" })).toMatch(/terkunci/);
    expect(attendanceLockReason({ status: "Dibatalkan", minuteStatus: "Belum dibuat" })).toMatch(/dibatalkan/);
    expect(attendanceLockReason({ status: "Selesai", minuteStatus: "Draf" })).toBeNull();
  });
});

describe("Super Admin settings (Demo)", () => {
  // Persetujuan semua tindakan Super Admin (M71) diuji di demo-approval-all-actions.test.ts; di sini yang diuji batas dan kewenangan.
  const db: DemoDb = { ...buildSeed(), approvalsOff: true };
  const unit = db.orgNodes.find((n) => n.kind === "unit")!.id;

  it("only Super Admin may change them, within limits", () => {
    const manager = actorOf(db, "demo-manager");

    expect(setReviewSla(db, manager, 3).ok).toBe(false);
    expect(setReviewSla(db, admin(db), 0).ok).toBe(false);
    expect(setReviewSla(db, admin(db), 31).ok).toBe(false);
    expect(setReviewSla(db, admin(db), 3).ok).toBe(true);
    expect(setCompletionRule(db, manager, unit, "evidence_required").ok).toBe(false);
    expect(setCompletionRule(db, admin(db), unit, "evidence_required").ok).toBe(true);
    expect(saveMeetingType(db, manager, { id: null, code: "uji", name: "Uji", isActive: true, sortOrder: 9 }).ok).toBe(false);
    expect(saveMeetingType(db, admin(db), { id: null, code: "uji", name: "Uji", isActive: true, sortOrder: 9 }).ok).toBe(true);
  });

  it("keeps at least one active meeting type", () => {
    let current = db;

    for (const type of db.meetingTypes.slice(0, -1)) {
      const result = saveMeetingType(current, admin(db), { id: type.id, code: type.id, name: type.name, isActive: false, sortOrder: 1 });

      expect(result.ok).toBe(true);
      if (result.ok) current = result.db;
    }

    const last = db.meetingTypes.at(-1)!;

    expect(saveMeetingType(current, admin(db), { id: last.id, code: last.id, name: last.name, isActive: false, sortOrder: 1 }).ok).toBe(false);
  });

  it("derives unique codes and falls back to the default review deadline", () => {
    expect(meetingTypeCode("Rapat Darurat!", [])).toBe("rapat_darurat");
    expect(meetingTypeCode("Rutin", ["rutin"])).toBe("rutin_2");
    expect(meetingTypeCode("%", [])).toMatch(/^[a-z0-9_]{2,30}$/);
    expect(reviewSlaDays(5)).toBe(5);
    expect(reviewSlaDays("x")).toBe(2);
    expect(reviewSlaDays(99)).toBe(2);
  });
});

describe("open-ended meetings in Production writes", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const input: MeetingWrite = { title: "Rapat uji", typeCode: "rutin", orgNodeId: id, classification: "internal", mode: "luring", location: "R", startsAt: toWibIso("2026-12-10", "09:00"), endsAt: null, leaderId: id, participantIds: [], agenda: [{ topic: "Satu" }] };

  it("accepts and sends a null end time", () => {
    expect(validateMeetingWrite(input)).toBeNull();
    expect(toSaveArgs(id, 1, null, input).p_ends).toBeNull();
  });
});

describe("search index and SLA report", () => {
  const meeting = { id: "m1", number: "YP/X/001", title: "Rapat Anggaran", typeId: "rutin", unitId: "u", date: "2026-12-01", startTime: "09:00", endTime: "10:00", mode: "Luring", location: "R", leader: "Lina", notetaker: "Nia", classification: "Internal", status: "Selesai", minuteStatus: "Menunggu Tinjauan", decisionCount: 0, actionItemCount: 0, agenda: [], participants: [], purpose: "" } as never;
  const minute = { meetingId: "m1", status: "Menunggu Tinjauan", content: { agendaNotes: [{ agendaOrder: 1, discussion: "", facts: "defisit kas" }], conclusion: "", obstacles: "", recommendations: "", decisions: [] }, versions: [], events: [{ id: "e", at: "2026-12-01T10:00:00+07:00", actor: "Nia", action: "Diajukan untuk tinjauan" }] } as never;

  it("finds minute detail fields and requires every word", () => {
    const index = buildSearchIndex({ meetings: [meeting], minutes: [minute], actions: [] });

    expect(searchIndex(index, "defisit").map((e) => e.kind)).toEqual(["notulen"]);
    expect(searchIndex(index, "anggaran").map((e) => e.kind)).toContain("rapat");
    expect(searchIndex(index, "anggaran tidakada")).toEqual([]);
    expect(searchIndex(index, "a")).toEqual([]);
  });

  it("flags a review that exceeded the configured days", () => {
    const data = { meetings: [meeting], minutes: [minute], actions: [], slaDays: 3 };
    const viewer = { id: "v", name: "V", role: "ceo" } as never;

    expect(buildReport("sla", EMPTY_FILTERS, viewer, "2026-12-10", data).rows[0]).toContain("Lewat batas");
    expect(buildReport("sla", EMPTY_FILTERS, viewer, "2026-12-02", data).rows[0]).toContain("Dalam batas");
  });

  it("filters audit by actor role and ignores unknown values", () => {
    expect(parseAuditFilters({ role: "staff" }).role).toBe("staff");
    expect(parseAuditFilters({ role: "root" }).role).toBe("");
  });
});
