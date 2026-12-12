import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createMeeting, saveRoster, updateMeeting, type MeetingInput } from "@/domain/commands/meetings";
import { parentNodeUsers, parentQuorum, parentQuorumSwitch } from "@/domain/policy";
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

describe("demo: at least three users of the parent in every meeting (Tahap F)", () => {
  beforeAll(() => {
    parentQuorumSwitch.enforced = true;
  });
  afterAll(() => {
    parentQuorumSwitch.enforced = false;
  });

  it("the parent of a department is its unit; its active users are required (up to three)", () => {
    const db = buildSeed();
    const users = parentNodeUsers(db, "laz-program");
    const q = parentQuorum(db, "laz-program", []);

    expect(users.length).toBeGreaterThan(0);
    expect(q?.required).toBe(Math.min(3, users.length));
    expect(q?.included).toBe(0);
    expect(q?.missing.sort()).toEqual([...users].sort());
    expect(parentQuorum(db, "laz-program", users)?.included).toBe(users.length);
    // A unit's parent is the group; the group node itself has none.
    expect(parentNodeUsers(db, "grup")).toEqual([]);
  });

  it("creating or editing a meeting without enough parent users is refused; with them it works; any classification", () => {
    const db = buildSeed();
    const users = parentNodeUsers(db, "laz-program");
    const need = Math.min(3, users.length);

    for (const classification of ["umum", "internal"] as const) {
      expect(createMeeting(db, manager, { ...baseInput(db, ["demo-staff"]), classification }).ok, classification).toBe(false);
    }

    const created = must(createMeeting(db, manager, baseInput(db, ["demo-staff", ...users.slice(0, need)])));
    const id = created.data.meetingId;

    // Editing: dropping the parent users again is refused.
    expect(updateMeeting(created.db, manager, id, baseInput(db, ["demo-staff"])).ok).toBe(false);
    expect(updateMeeting(created.db, manager, id, { ...baseInput(db, ["demo-staff", ...users.slice(0, need)]), title: "UJI Induk (ubah)" }).ok).toBe(true);

    // The roster: removing a parent user is refused; changing only attendance is not checked.
    const rows = created.db.participants.filter((p) => p.meetingId === id).map((p) => ({ userId: p.userId, attendanceStatus: p.attendanceStatus, absenceNote: p.absenceNote ?? "" }));
    const withoutParent = rows.filter((r) => r.userId !== users[0]);

    expect(saveRoster(created.db, manager, id, withoutParent).ok).toBe(false);
    expect(saveRoster(created.db, manager, id, rows.map((r) => (r.userId === "demo-staff" ? { ...r, attendanceStatus: "Hadir" } : r))).ok).toBe(true);
  });

  it("the check is only for scheduled meetings", () => {
    const db = buildSeed();
    const users = parentNodeUsers(db, "laz-program");
    const created = must(createMeeting(db, manager, baseInput(db, ["demo-staff", ...users.slice(0, 3)])));
    const finished: DemoDb = { ...created.db, meetings: created.db.meetings.map((m) => (m.id === created.data.meetingId ? { ...m, status: "selesai" as const } : m)) };

    expect(parentQuorum(finished, "laz-program", [])).not.toBeNull(); // the rule itself is the same
    expect(updateMeeting(finished, manager, created.data.meetingId, baseInput(db, ["demo-staff"])).ok).toBe(false); // finished meetings cannot be edited anyway
  });
});
