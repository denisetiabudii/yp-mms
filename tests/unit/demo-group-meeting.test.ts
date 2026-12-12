import { describe, expect, it } from "vitest";

import { createMeeting, setMeetingScopeNodes, type MeetingInput } from "@/domain/commands/meetings";
import { canCreateMeetingAt, canViewMeeting } from "@/domain/policy";
import { buildSeed } from "@/data/demo/seed";
import type { Actor, DemoDb } from "@/domain/types";

/** Rapat tingkat grup (M70): grup induk dapat memiliki rapat; hak membuat ada pada role pengelola yang bertugas di grup. */
function world() {
  const db: DemoDb = buildSeed();
  const template = db.assignments.find((a) => a.userId === "demo-direktur")!;

  // Direktur LAZ juga bertugas di grup dengan jabatan yang sama (role pengelola), sehingga cakupan role-nya meliputi grup.
  db.assignments.push({ ...template, id: "t-group-assignment", orgNodeId: "grup" });

  return { db, director: { id: "demo-direktur", role: "direktur_unit" } as Actor, ceo: { id: "demo-ceo", role: "ceo" } as Actor };
}

const input = (db: DemoDb): MeetingInput => ({
  title: "Rapat Koordinasi Grup",
  purpose: "",
  meetingTypeId: db.meetingTypes[0].id,
  orgNodeId: "grup",
  classification: "umum",
  mode: "daring",
  location: "",
  meetingUrl: "https://meet.example.org/x",
  date: "2027-02-01",
  startTime: "09:00",
  endTime: "10:00",
  leaderId: "demo-direktur",
  notetakerId: null,
  participantIds: [],
  agenda: [{ topic: "Pembukaan", ownerId: null, durationMinutes: 10 }],
});

describe("demo: group-level meetings", () => {
  it("only a managing role assigned at the group may create there", () => {
    const w = world();

    expect(canCreateMeetingAt(w.db, w.director, "grup")).toBe(true);
    expect(canCreateMeetingAt(w.db, w.ceo, "grup")).toBe(false);
    expect(canCreateMeetingAt(buildSeed(), w.director, "grup")).toBe(false); // without a group assignment the unit director does not reach up
  });

  it("creates the meeting with the group code, and included units see it while others do not", () => {
    const w = world();
    const created = createMeeting(w.db, w.director, input(w.db));

    if (!created.ok) throw new Error(`${created.error.code}: ${created.error.message}`);

    const meeting = created.db.meetings.find((m) => m.id === created.data.meetingId)!;

    expect(meeting.number).toContain("/GRP/");

    const lazStaff = created.db.assignments.find((a) => a.orgNodeId === "laz" && created.db.profiles.find((p) => p.id === a.userId)?.role === "staff");

    if (!lazStaff) return;

    const staff = { id: lazStaff.userId, role: "staff" } as Actor;

    expect(canViewMeeting(created.db, staff, meeting)).toBe(false);

    const included = setMeetingScopeNodes(created.db, w.director, meeting.id, ["laz"]);

    if (!included.ok) throw new Error(included.error.message);

    expect(canViewMeeting(included.db, staff, included.db.meetings.find((m) => m.id === meeting.id)!)).toBe(true);
  });
});
