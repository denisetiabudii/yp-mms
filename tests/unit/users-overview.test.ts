import { describe, expect, it } from "vitest";

import { buildUnitOverview, SCOPE_SUPER_ADMIN, SCOPE_UNASSIGNED, scopeTitle, usersInScope, type OverviewInput, type OverviewNode, type OverviewUser } from "@/lib/users-overview";

const node = (id: string, parentId: string | null, kind: OverviewNode["kind"], name = id.toUpperCase()): OverviewNode => ({ id, parentId, kind, name, code: null, isActive: true });
const user = (id: string, role: string, assignments: [string, string][] = [], status = "Aktif"): OverviewUser => ({ id, name: `Nama ${id}`, role, status, assignments: assignments.map(([orgNodeId, positionId]) => ({ orgNodeId, positionId })) });

const input = (extra: Partial<OverviewInput> = {}): OverviewInput => ({
  nodes: [node("g", null, "grup", "Grup"), node("a", "g", "unit", "Unit A"), node("a1", "a", "departemen"), node("b", "g", "unit", "Unit B")],
  users: [
    user("ceo", "ceo", [["g", "p-ceo"]]),
    user("dirA", "direktur_unit", [["a", "p-dir"]]),
    user("mgrA1", "manager", [["a1", "p-mgr"]]),
    user("stfB", "staff", [["b", "p-stf"]]),
    user("sa", "super_admin"),
    user("saA", "super_admin"),
    user("new", "staff"),
  ],
  positionNames: new Map([["p-ceo", "CEO"], ["p-dir", "Direktur"], ["p-mgr", "Manager"], ["p-stf", "Staff"]]),
  scopes: [{ userId: "saA", nodeId: "a" }],
  ...extra,
});

describe("users overview: one selection at a time, never mixed", () => {
  it("a unit holds its own people and its departments' people, nobody from another unit; the group holds only people placed at the group", () => {
    const i = input();

    expect(usersInScope(i, "a").map((u) => u.id).sort()).toEqual(["dirA", "mgrA1"]);
    expect(usersInScope(i, "b").map((u) => u.id)).toEqual(["stfB"]);
    expect(usersInScope(i, "g").map((u) => u.id)).toEqual(["ceo"]);
    expect(usersInScope(i, SCOPE_SUPER_ADMIN).map((u) => u.id).sort()).toEqual(["sa", "saA"]);
    expect(usersInScope(i, SCOPE_UNASSIGNED).map((u) => u.id)).toEqual(["new"]);
    expect(usersInScope(i, "nope")).toEqual([]);
  });

  it("builds a card per node with counts, leaders, and the unit's Super Admin; extra cards only when they have people", () => {
    const cards = buildUnitOverview(input());

    expect(cards.map((c) => c.key)).toEqual(["g", "a", "b", SCOPE_SUPER_ADMIN, SCOPE_UNASSIGNED]);

    const a = cards.find((c) => c.key === "a")!;

    expect(a).toMatchObject({ total: 2, active: 2, unitAdmin: "Nama saA" });
    expect(a.leaders).toEqual([{ name: "Nama dirA", position: "Direktur" }]);
    expect(cards.find((c) => c.key === "b")!.warning).toContain("Direktur");
    expect(cards.find((c) => c.key === "b")!.unitAdmin).toBeNull();
    expect(buildUnitOverview(input({ users: input().users.filter((u) => u.id !== "sa" && u.id !== "saA" && u.id !== "new") })).map((c) => c.key)).toEqual(["g", "a", "b"]);
  });

  it("a new unit gets its own card automatically", () => {
    const base = input();
    const more = input({ nodes: [...base.nodes, node("c", "g", "unit", "Unit C")] });

    expect(buildUnitOverview(more).map((c) => c.name)).toContain("Unit C");
    expect(buildUnitOverview(more).length).toBe(buildUnitOverview(base).length + 1);
    expect(scopeTitle(more, "c")).toBe("Unit C");
    expect(scopeTitle(more, "g")).toBe("Grup (tingkat grup)");
  });
});
