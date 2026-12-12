import { describe, expect, it } from "vitest";

import { setMeetingScopeNodes } from "@/domain/commands/meetings";
import { canViewMeeting } from "@/domain/policy";
import { buildSeed } from "@/data/demo/seed";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

function must<T>(result: CommandResult<T>): { db: DemoDb; data: T } {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return { db: result.db, data: result.data };
}

/** Rapat Umum milik unit LAZ, dikelola Direktur LAZ; tidak ada peserta, supaya yang menentukan hanya cakupan node. */
function world() {
  const db: DemoDb = buildSeed();
  const meeting = db.meetings.find((m) => m.id === "mtg-102")!;

  Object.assign(meeting, { orgNodeId: "laz", classification: "umum", leaderId: "demo-pimpinan", notetakerId: "demo-notulis", scopeNodes: [] });
  db.participants = db.participants.filter((p) => p.meetingId !== meeting.id);
  db.accessGrants = db.accessGrants.filter((g) => g.meetingId !== meeting.id);
  db.meetingManagers = [...db.meetingManagers.filter((m) => m.meetingId !== meeting.id), { meetingId: meeting.id, userId: "demo-direktur", assignedBy: null, createdAt: meeting.createdAt, isPrimary: true }];

  const at = (node: string) => {
    const a = db.assignments.find((x) => x.orgNodeId === node && db.profiles.find((p) => p.id === x.userId)?.role === "staff");

    return a ? ({ id: a.userId, role: "staff" } as Actor) : null;
  };

  return { db, meeting, director: { id: "demo-direktur", role: "direktur_unit" } as Actor, crm: at("laz-crm"), fundraising: at("laz-fundraising"), unitStaff: at("laz") };
}

describe("demo: rights go down, not up; a meeting includes chosen nodes (Tahap E)", () => {
  it("a unit meeting is not seen by its departments unless they are included", () => {
    const w = world();

    expect(w.crm, "seed has staff in laz-crm").not.toBeNull();
    expect(canViewMeeting(w.db, w.director, w.meeting)).toBe(true);
    expect(canViewMeeting(w.db, w.crm!, w.meeting)).toBe(false); // a child does not see its parent's meeting

    const included = must(setMeetingScopeNodes(w.db, w.director, w.meeting.id, ["laz-crm"])).db;
    const meeting = included.meetings.find((m) => m.id === w.meeting.id)!;

    expect(canViewMeeting(included, w.crm!, meeting)).toBe(true);
    if (w.fundraising) expect(canViewMeeting(included, w.fundraising, meeting)).toBe(false); // a sibling that is not included
    expect(included.audit.some((l) => l.action === "Ubah cakupan")).toBe(true);
  });

  it("who may set the scope and what it may contain", () => {
    const w = world();

    expect(setMeetingScopeNodes(w.db, w.crm!, w.meeting.id, ["laz-crm"]).ok).toBe(false); // cannot even see it, so not found
    expect(setMeetingScopeNodes(w.db, w.director, w.meeting.id, ["wakaf"]).ok).toBe(false); // not below the owner node
    expect(setMeetingScopeNodes(w.db, w.director, w.meeting.id, ["laz"]).ok).toBe(false); // the owner node itself
    expect(setMeetingScopeNodes(w.db, w.director, w.meeting.id, ["laz-crm", "laz-fundraising"]).ok).toBe(true);

    const secret = w.db.meetings.find((m) => m.id === "mtg-103")!;

    expect(setMeetingScopeNodes(w.db, w.director, secret.id, ["laz-crm"]).ok).toBe(false); // confidential: no node scope
  });
});
