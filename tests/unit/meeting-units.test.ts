import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { mapMeetingRow, type MeetingRow } from "@/lib/meeting-data/database";
import { departmentNameOf, departmentOptions, unitNameOf, unitOptions } from "@/lib/meeting-units";
import { DEPARTMENTS, MEETINGS, UNITS } from "@/lib/meetings";

const ORG = [
  { id: "11111111-1111-4111-8111-111111111111", parent_id: null, kind: "unit", name: "LAZ Contoh", code: "LAZ" },
  { id: "22222222-2222-4222-8222-222222222222", parent_id: "11111111-1111-4111-8111-111111111111", kind: "divisi", name: "Keuangan Contoh", code: "KEU" },
  { id: "33333333-3333-4333-8333-333333333333", parent_id: null, kind: "unit", name: "Badan Contoh", code: "BDN" },
];

const row = (id: string, orgNodeId: string): MeetingRow =>
  ({
    id, meeting_number: null, title: "Rapat", purpose: null, org_node_id: orgNodeId, classification: "internal", status: "dijadwalkan", mode: "luring",
    location: "A", meeting_url: null, starts_at: "2026-12-10T02:00:00Z", ends_at: "2026-12-10T03:00:00Z", leader_id: "x", notetaker_id: null, moderator_id: null,
    row_version: 1, meeting_types: { code: "rutin" }, meeting_participants: [], meeting_agendas: [],
  }) as unknown as MeetingRow;

const database = [mapMeetingRow(row("a", ORG[1].id), new Map(), ORG), mapMeetingRow(row("b", ORG[0].id), new Map(), ORG), mapMeetingRow(row("c", ORG[2].id), new Map(), ORG)];

describe("unit and department names of a meeting", () => {
  it("database meetings use the names read from the organisation tree", () => {
    expect(database.map(unitNameOf)).toEqual(["LAZ Contoh", "LAZ Contoh", "Badan Contoh"]);
    expect(database.map(departmentNameOf)).toEqual(["Keuangan Contoh", undefined, undefined]);
  });

  it("filter options for database meetings come from those meetings, with the ids the filter compares", () => {
    expect(unitOptions(database)).toEqual([
      { id: ORG[2].id, name: "Badan Contoh", code: "BDN" },
      { id: ORG[0].id, name: "LAZ Contoh", code: "LAZ" },
    ]);
    expect(departmentOptions(database, ORG[0].id)).toEqual([{ id: ORG[1].id, name: "Keuangan Contoh" }]);
    expect(departmentOptions(database, ORG[2].id)).toEqual([]);
    expect(unitOptions([database[2]]).map((u) => u.id)).toEqual([ORG[2].id]); // nothing beyond what the viewer was given
  });

  it("prototype and Demo meetings behave as before", () => {
    const first = MEETINGS[0];

    expect(unitNameOf(first)).toBe(UNITS.find((u) => u.id === first.unitId)!.name);
    expect(departmentNameOf(first)).toBe(DEPARTMENTS.find((d) => d.id === first.departmentId)?.name);
    expect(unitOptions(MEETINGS)).toEqual(UNITS.map((u) => ({ id: u.id, name: u.name, code: u.code })));
    expect(unitOptions([])).toHaveLength(UNITS.length);
    expect(departmentOptions(MEETINGS, "laz").map((d) => d.id)).toEqual(DEPARTMENTS.filter((d) => d.unitId === "laz").map((d) => d.id));
  });

  it("no screen looks a meeting's unit up in the prototype list directly", () => {
    for (const file of [
      "app/(dashboard)/meetings/meetings-view.tsx", "app/(dashboard)/meetings/[id]/meeting-detail-view.tsx", "app/(dashboard)/calendar/calendar-view.tsx",
      "app/(dashboard)/dashboard/dashboard-view.tsx", "app/(dashboard)/archive/archive-view.tsx", "app/(dashboard)/minutes/minutes-view.tsx",
      "app/(dashboard)/approvals/approvals-view.tsx", "app/(dashboard)/decisions/decisions-view.tsx", "app/(dashboard)/participants/participants-view.tsx",
      "components/minutes/minute-editor.tsx",
    ]) {
      expect(readFileSync(join(process.cwd(), "src", file), "utf8"), file).not.toMatch(/getUnit\(|getDepartment\(|\bUNITS\.map|\bDEPARTMENTS\b/);
    }
  });
});
