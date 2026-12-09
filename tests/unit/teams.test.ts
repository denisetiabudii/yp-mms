import { describe, expect, it } from "vitest";

import { buildTeams } from "@/lib/meeting-data/directory";
import { teamInput, teamMembersInput } from "@/lib/schemas";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const T = "00000000-0000-4000-8000-0000000000f1";

describe("teams in the meeting form (PRD §6)", () => {
  it("keeps only members the meeting creator may select, and drops teams left empty", () => {
    const teams = buildTeams([{ id: T, name: "Komite" }, { id: "x", name: "Kosong" }], [{ team_id: T, user_id: A }, { team_id: T, user_id: B }, { team_id: "x", user_id: B }], new Set([A]));

    expect(teams).toEqual([{ id: T, name: "Komite", memberIds: [A] }]);
  });

  it("validates team input at the server-action boundary", () => {
    expect(teamInput.safeParse({ id: null, name: "Komite Audit", description: "", isActive: true }).success).toBe(true);
    expect(teamInput.safeParse({ id: null, name: " x ", description: "", isActive: true }).success).toBe(false);
    expect(teamInput.safeParse({ id: "bukan-uuid", name: "Komite", description: "", isActive: true }).success).toBe(false);
    expect(teamMembersInput.safeParse({ teamId: T, userIds: [A, B] }).success).toBe(true);
    expect(teamMembersInput.safeParse({ teamId: T, userIds: Array.from({ length: 201 }, () => A) }).success).toBe(false);
  });
});
