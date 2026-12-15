import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createMeeting, saveRoster, updateMeeting, type MeetingInput } from "@/domain/commands/meetings";
import { levelQuorums, parentNodeUsers, parentQuorum, parentQuorumSwitch } from "@/domain/policy";
import { buildSeed } from "@/data/demo/seed";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

const manager: Actor = { id: "demo-manager", role: "manager" };

function must<T>(result: CommandResult<T>): { db: DemoDb; data: T } {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return { db: result.db, data: result.data };
}

const baseInput = (db: DemoDb, participantIds: string[]): MeetingInput => ({
  title: "UJI Induk",
  purpose: "",
  meetingTypeId: "koordinasi",
  orgNodeId: "laz-program",
  classification: "internal",
  mode: "luring",
  location: "Ruang A",
  meetingUrl: "",
  date: "2026-11-20",
  startTime: "09:00",
  endTime: "10:00",
  endMode: "fixed",
  leaderId: "demo-pimpinan",
  notetakerId: "demo-notulis",
  participantIds,
  agenda: [{ topic: "Pembukaan", ownerId: null, durationMinutes: null }],
});

/** Pengguna yang cukup untuk memenuhi kewajiban SEMUA tingkat di atas node itu. */
const picks = (db: DemoDb, node: string) => levelQuorums(db, node, []).flatMap((q) => q.missing.slice(0, q.required));

describe("demo: at least three users of every level above in every meeting", () => {
  beforeAll(() => {
    parentQuorumSwitch.enforced = true;
  });
  afterAll(() => {
    parentQuorumSwitch.enforced = false;
  });

  it("every level above a department is required: the unit first, then the group (up to three each)", () => {
    const db = buildSeed();
    const users = parentNodeUsers(db, "laz-program");
    const levels = levelQuorums(db, "laz-program", []);

    expect(users.length).toBeGreaterThan(0);
    expect(levels[0].required).toBe(Math.min(3, users.length));
    expect(levels[0].included).toBe(0);
    expect(levels[0].missing.sort()).toEqual([...users].sort());
    expect(levels.length).toBeGreaterThanOrEqual(1);
    expect(levelQuorums(db, "laz-program", picks(db, "laz-program")).every((q) => q.included >= q.required)).toBe(true);
    expect(parentQuorum(db, "laz-program", picks(db, "laz-program"))?.included).toBe(users.length < 3 ? users.length : 3);
    // The group node itself has nobody above it.
    expect(levelQuorums(db, "grup", [])).toEqual([]);
  });

  it("creating or editing a meeting without enough parent users is refused; with them it works; any classification", () => {
    const db = buildSeed();
    const need = picks(db, "laz-program");
    const levels = levelQuorums(db, "laz-program", []);

    for (const classification of ["umum", "internal"] as const) {
      expect(createMeeting(db, manager, { ...baseInput(db, ["demo-staff"]), classification }).ok, classification).toBe(false);
    }

    const created = must(createMeeting(db, manager, baseInput(db, ["demo-staff", ...need])));
    const id = created.data.meetingId;

    // A meeting that satisfies only the nearest level is refused when a higher level (the group) also has users.
    if (levels.length > 1) expect(createMeeting(db, manager, baseInput(db, ["demo-staff", ...levels[0].missing.slice(0, levels[0].required)])).ok).toBe(false);

    // Editing: dropping the required users again is refused.
    expect(updateMeeting(created.db, manager, id, baseInput(db, ["demo-staff"])).ok).toBe(false);
    expect(updateMeeting(created.db, manager, id, { ...baseInput(db, ["demo-staff", ...need]), title: "UJI Induk (ubah)" }).ok).toBe(true);

    // The roster: removing a parent user is refused; changing only attendance is not checked.
    const rows = created.db.participants.filter((p) => p.meetingId === id).map((p) => ({ userId: p.userId, attendanceStatus: p.attendanceStatus, absenceNote: p.absenceNote ?? "" }));
    const withoutParent = rows.filter((r) => r.userId !== need[0]);

    expect(saveRoster(created.db, manager, id, withoutParent).ok).toBe(false);
    expect(saveRoster(created.db, manager, id, rows.map((r) => (r.userId === "demo-staff" ? { ...r, attendanceStatus: "Hadir" } : r))).ok).toBe(true);
  });

  it("the check is only for scheduled meetings", () => {
    const db = buildSeed();
    const created = must(createMeeting(db, manager, baseInput(db, ["demo-staff", ...picks(db, "laz-program")])));
    const finished: DemoDb = { ...created.db, meetings: created.db.meetings.map((m) => (m.id === created.data.meetingId ? { ...m, status: "selesai" as const } : m)) };

    expect(parentQuorum(finished, "laz-program", [])).not.toBeNull(); // the rule itself is the same
    expect(updateMeeting(finished, manager, created.data.meetingId, baseInput(db, ["demo-staff"])).ok).toBe(false); // finished meetings cannot be edited anyway
  });
});
