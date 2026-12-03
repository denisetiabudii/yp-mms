import { describe, expect, it } from "vitest";

import { createMeeting, updateMeeting, type MeetingInput } from "@/domain/commands/meetings";
import { eligiblePeople, groupPeopleByOrg, reconcileSelection, subtreeIds, type OrgNodeLite, type PersonLite } from "@/domain/org-selection";
import { selectMeetingDetail, selectVisibleMeetings } from "@/domain/selectors";
import { validateMeetingFields } from "@/domain/validation";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";
import { formatTimeRange } from "@/lib/meetings";
import { buildSeed } from "@/data/demo/seed";

const actorOf = (db: DemoDb, id: string): Actor => ({ id, role: db.profiles.find((p) => p.id === id)!.role });

function must<T>(result: CommandResult<T>): { db: DemoDb; data: T } {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return { db: result.db, data: result.data };
}

const input: MeetingInput = {
  title: "Rapat Jadwal Uji",
  purpose: "",
  meetingTypeId: "koordinasi",
  orgNodeId: "laz-program",
  classification: "internal",
  mode: "luring",
  location: "Ruang A",
  meetingUrl: "",
  date: "2026-11-16",
  startTime: "08:00",
  endTime: "16:00",
  endMode: "fixed",
  leaderId: "demo-pimpinan",
  notetakerId: "demo-notulis",
  participantIds: ["demo-staff"],
  agenda: [{ topic: "Pembukaan", ownerId: "demo-manager", durationMinutes: null }],
};

const fields = (over: Partial<Parameters<typeof validateMeetingFields>[0]>) => ({
  title: "Rapat uji", orgNodeId: "laz", date: "2026-11-16", startTime: "08:00", endTime: "16:00", endMode: "fixed" as const, mode: "luring" as const,
  location: "Ruang A", link: "", leaderId: "x", agendaTopics: ["Pembukaan"], ...over,
});

describe("scheduling modes: validation", () => {
  it("accepts scheduled end times 08-09, 08-12 and 08-16", () => {
    for (const end of ["09:00", "12:00", "16:00"]) expect(validateMeetingFields(fields({ endTime: end }))).toEqual({});
  });

  it("scheduled mode requires an end time later than the start", () => {
    expect(validateMeetingFields(fields({ endTime: "" })).endTime).toMatch(/wajib/i);
    expect(validateMeetingFields(fields({ endTime: "07:00" })).endTime).toMatch(/setelah/i);
    expect(validateMeetingFields(fields({ endTime: "08:00" })).endTime).toMatch(/setelah/i); // equal
  });

  it("until-finished mode needs no end time and ignores a stale one", () => {
    expect(validateMeetingFields(fields({ endMode: "open", endTime: "" }))).toEqual({});
    expect(validateMeetingFields(fields({ endMode: "open", endTime: "07:00" }))).toEqual({}); // stale value is not validated or used
  });
});

describe("scheduling modes: display", () => {
  it("formats a fixed range and an open-ended meeting without inventing an end time", () => {
    expect(formatTimeRange("08:00", "16:00")).toBe("08.00 - 16.00 WIB");
    expect(formatTimeRange("08:00", "")).toBe("08.00 WIB – Sampai Selesai");
    expect(formatTimeRange("13:00", null)).toBe("13.00 WIB – Sampai Selesai");
  });
});

describe("scheduling modes: commands", () => {
  it("stores an open-ended meeting with endsAt null and an explicit mode, ignoring any end time sent", () => {
    const { db, data } = must(createMeeting(buildSeed(), actorOf(buildSeed(), "demo-manager"), { ...input, endMode: "open", endTime: "09:00", startTime: "13:00" }));
    const rec = db.meetings.find((m) => m.id === data.meetingId)!;

    expect(rec.endMode).toBe("open");
    expect(rec.endsAt).toBeNull();

    const model = selectMeetingDetail(db, actorOf(db, "demo-manager"), data.meetingId)!.meeting;

    expect(model.endTime).toBe("");
    expect(model.endMode).toBe("open");
    expect(formatTimeRange(model.startTime, model.endTime)).toBe("13.00 WIB – Sampai Selesai");
  });

  it("rejects a scheduled meeting without a valid end time", () => {
    const seed = buildSeed();

    expect(createMeeting(seed, actorOf(seed, "demo-manager"), { ...input, endTime: "" }).ok).toBe(false);
    expect(createMeeting(seed, actorOf(seed, "demo-manager"), { ...input, endTime: "08:00" }).ok).toBe(false);
  });

  it("switching modes on edit never keeps a contradictory value", () => {
    const seed = buildSeed();
    const created = must(createMeeting(seed, actorOf(seed, "demo-manager"), input));
    const id = created.data.meetingId;
    const toOpen = must(updateMeeting(created.db, actorOf(created.db, "demo-manager"), id, { ...input, endMode: "open", endTime: "16:00", reason: "Jam selesai tidak pasti" }));

    expect(toOpen.db.meetings.find((m) => m.id === id)).toMatchObject({ endMode: "open", endsAt: null });

    const back = must(updateMeeting(toOpen.db, actorOf(toOpen.db, "demo-manager"), id, { ...input, endMode: "fixed", endTime: "12:00", reason: "Jam selesai ditetapkan" }));

    expect(back.db.meetings.find((m) => m.id === id)).toMatchObject({ endMode: "fixed" });
    expect(back.db.meetings.find((m) => m.id === id)!.endsAt).toContain("12:00");
  });

  it("an open-ended meeting is safe for list/sort consumers (no end time assumed)", () => {
    const seed = buildSeed();
    const { db } = must(createMeeting(seed, actorOf(seed, "demo-manager"), { ...input, endMode: "open" }));
    const list = selectVisibleMeetings(db, actorOf(db, "demo-manager"));

    expect(() => [...list].sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`))).not.toThrow();
    expect(list.every((m) => typeof m.endTime === "string")).toBe(true);
  });
});

describe("organization-based selection", () => {
  const nodes: OrgNodeLite[] = [
    { id: "g", name: "Grup", kind: "grup", parentId: null },
    { id: "u1", name: "Unit A", kind: "unit", parentId: "g" },
    { id: "d1", name: "Dept A1", kind: "departemen", parentId: "u1" },
    { id: "v1", name: "Divisi A1a", kind: "divisi", parentId: "d1" },
    { id: "u2", name: "Unit B", kind: "unit", parentId: "g" },
    { id: "d2", name: "Dept B1", kind: "departemen", parentId: "u2" },
  ];
  const person = (id: string, ...orgNodeIds: string[]): PersonLite => ({ id, name: id.toUpperCase(), position: "", orgNodeIds });
  const people = [person("a", "u1"), person("b", "d1"), person("c", "v1"), person("d", "d2"), person("e", "u1", "d1"), person("f", "g")];

  it("limits eligible people to the selected unit and its descendants (no global list)", () => {
    expect(eligiblePeople(nodes, people, "u1").map((p) => p.id).sort()).toEqual(["a", "b", "c", "e"]);
    expect(eligiblePeople(nodes, people, "u2").map((p) => p.id)).toEqual(["d"]);
    expect(eligiblePeople(nodes, people, "")).toEqual([]);
    expect(subtreeIds(nodes, "u1")).toEqual(new Set(["u1", "d1", "v1"]));
  });

  it("groups by unit/department/division in tree order and never lists a person twice", () => {
    const groups = groupPeopleByOrg(nodes, people, "u1");

    expect(groups.map((g) => [g.label, g.depth])).toEqual([["Langsung di unit", 0], ["Dept A1", 1], ["Divisi A1a", 2]]);
    const all = groups.flatMap((g) => g.people.map((p) => p.id));

    expect(new Set(all).size).toBe(all.length);
    expect(all.sort()).toEqual(["a", "b", "c", "e"]);
    expect(groups.some((g) => g.people.some((p) => p.id === "d"))).toBe(false); // other unit never appears
  });

  it("invalidates stale selections and removes duplicates when the unit changes", () => {
    const eligible = new Set(eligiblePeople(nodes, people, "u2").map((p) => p.id));

    expect(reconcileSelection(["a", "d", "d", "b"], eligible)).toEqual({ kept: ["d"], removed: ["a", "b"] });
  });
});

describe("organization-based selection: domain validation (server-side rule)", () => {
  it("does NOT restrict leader, notetaker, moderator, participants or agenda owners to the meeting's unit (PRD 7 has no such rule)", () => {
    const seed = buildSeed();
    const actor = actorOf(seed, "demo-direktur"); // may create at the LAZ unit
    const wakaf = seed.profiles.find((p) => seed.assignments.some((a) => a.userId === p.id && a.orgNodeId === "wakaf"))!;
    const base: MeetingInput = { ...input, orgNodeId: "laz" };

    expect(wakaf).toBeTruthy();
    expect(createMeeting(seed, actor, base).ok).toBe(true);

    // A person from another unit, and the group-level CEO, are all valid: the only requirement is an active user.
    for (const patch of [{ leaderId: wakaf.id }, { notetakerId: wakaf.id }, { moderatorId: wakaf.id }, { participantIds: [wakaf.id] }, { participantIds: ["demo-ceo"] }, { agenda: [{ topic: "Topik", ownerId: wakaf.id, durationMinutes: null }] }]) {
      const result = createMeeting(seed, actor, { ...base, ...patch });

      expect(result.ok, JSON.stringify(Object.keys(patch))).toBe(true);
    }
  });

  it("still requires active users for every meeting role", () => {
    const seed = buildSeed();
    const actor = actorOf(seed, "demo-direktur");
    const inactive = structuredClone(seed);

    inactive.profiles.find((p) => p.id === "demo-staff")!.isActive = false;

    for (const patch of [{ leaderId: "demo-staff" }, { notetakerId: "demo-staff" }, { moderatorId: "demo-staff" }, { participantIds: ["demo-staff"] }]) {
      expect(createMeeting(inactive, actor, { ...input, orgNodeId: "laz", ...patch }).ok, JSON.stringify(Object.keys(patch))).toBe(false);
    }
  });

  it("the CEO (assigned at group level, above the unit) is not offered as a unit person", () => {
    const seed = buildSeed();
    const ids = eligiblePeople(seed.orgNodes, seed.profiles.map((p) => ({ id: p.id, name: p.fullName, position: "", orgNodeIds: seed.assignments.filter((a) => a.userId === p.id).map((a) => a.orgNodeId) })), "laz").map((p) => p.id);

    expect(ids).not.toContain("demo-ceo");
    expect(ids).toEqual(expect.arrayContaining(["demo-direktur", "demo-manager", "demo-kepala-divisi", "demo-notulis", "demo-staff", "demo-pimpinan"]));
  });
});
