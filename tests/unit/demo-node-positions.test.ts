import { describe, expect, it } from "vitest";

import { addOrgNode, realignAccountRoles, removeNodePosition, saveNodePosition, setUserAssignments, setUserRole } from "@/domain/commands/admin";
import { assignmentMismatches, nodePositionsOf } from "@/domain/node-positions";
import { buildSeed as seedWithApprovals } from "@/data/demo/seed";

/** Uji ini memeriksa aturan perintahnya sendiri; penegakan persetujuan administrasi (M62) dimatikan dan diuji di demo-scoped-admin.test.ts. */
const buildSeed = (): ReturnType<typeof seedWithApprovals> => ({ ...seedWithApprovals(), approvalsOff: true });
import { positionsForNode, positionRoleMatches } from "@/lib/node-positions";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

const admin: Actor = { id: "demo-super-admin", role: "super_admin" };

function must<T>(result: CommandResult<T>): { db: DemoDb; data: T } {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return { db: result.db, data: result.data };
}

const names = (db: DemoDb, nodeId: string) =>
  nodePositionsOf(db)
    .filter((r) => r.orgNodeId === nodeId)
    .map((r) => `${db.positions.find((p) => p.id === r.positionId)!.name}:${r.role}`)
    .sort();

describe("demo: positions per organisation node (Tahap A)", () => {
  it("defaults follow the level: the group has CEO, a department does not; held pairs are always offered", () => {
    const db = buildSeed();
    const group = db.orgNodes.find((n) => n.parentId === null)!;
    const department = db.orgNodes.find((n) => n.kind === "departemen")!;

    expect(names(db, group.id)).toContain("CEO:ceo");
    expect(names(db, department.id)).not.toContain("CEO:ceo");
    expect(names(db, department.id)).toEqual(expect.arrayContaining(["Manager:manager", "Staff:staff"]));

    for (const a of db.assignments) expect(nodePositionsOf(db).some((r) => r.orgNodeId === a.orgNodeId && r.positionId === a.positionId), a.id).toBe(true);
  });

  it("an assignment must use a position offered at its node, and the account's role then follows the position (Tahap B1)", () => {
    const db = buildSeed();
    const department = db.orgNodes.find((n) => n.kind === "departemen" && n.isActive)!;
    const staff = db.profiles.find((p) => p.role === "staff" && p.isActive)!;
    const pos = (name: string) => db.positions.find((p) => p.name === name)!.id;

    expect(setUserAssignments(db, admin, staff.id, [{ orgNodeId: department.id, positionId: pos("CEO") }]).ok).toBe(false); // not offered in a department

    const asManager = must(setUserAssignments(db, admin, staff.id, [{ orgNodeId: department.id, positionId: pos("Manager") }])).db;

    expect(asManager.profiles.find((p) => p.id === staff.id)!.role).toBe("manager");
    expect(asManager.audit.some((l) => l.action === "Ubah role" && l.summary === "Role pengguna mengikuti jabatannya.")).toBe(true);

    const back = must(setUserAssignments(asManager, admin, staff.id, [{ orgNodeId: department.id, positionId: pos("Staff") }])).db;

    expect(back.profiles.find((p) => p.id === staff.id)!.role).toBe("staff");
    // By hand the role cannot go against the position; Super Admin can be granted (withdrawing it needs a CEO approval, see demo-scoped-admin).
    expect(setUserRole(back, admin, staff.id, "ceo").ok).toBe(false);
    expect(must(setUserRole(back, admin, staff.id, "super_admin")).db.profiles.find((p) => p.id === staff.id)!.role).toBe("super_admin");
  });

  it("changing a position's role re-aligns its holders, and realignAccountRoles fixes every out-of-step account", () => {
    const db = buildSeed();
    const department = db.orgNodes.find((n) => n.kind === "departemen" && n.isActive)!;
    const staff = db.profiles.find((p) => p.role === "staff" && p.isActive)!;
    const pos = (name: string) => db.positions.find((p) => p.name === name)!.id;
    const held = must(setUserAssignments(db, admin, staff.id, [{ orgNodeId: department.id, positionId: pos("Koordinator") }])).db;

    expect(held.profiles.find((p) => p.id === staff.id)!.role).toBe("kepala_divisi");
    expect(must(saveNodePosition(held, admin, department.id, pos("Koordinator"), "manager")).db.profiles.find((p) => p.id === staff.id)!.role).toBe("manager");

    held.profiles.find((p) => p.id === staff.id)!.role = "ceo";
    expect(assignmentMismatches(held).some((m) => m.userId === staff.id)).toBe(true);
    expect(realignAccountRoles(held, { id: "demo-manager", role: "manager" }).ok).toBe(false);

    const fixed = must(realignAccountRoles(held, admin));

    expect(fixed.data.changed).toBeGreaterThanOrEqual(1);
    expect(fixed.db.profiles.find((p) => p.id === staff.id)!.role).toBe("kepala_divisi");
  });

  it("only the Super Admin changes positions; a held position cannot be removed; changes are audited", () => {
    const db = buildSeed();
    const department = db.orgNodes.find((n) => n.kind === "departemen" && n.isActive)!;
    const ceo = db.positions.find((p) => p.name === "CEO")!;
    const staffPos = db.positions.find((p) => p.name === "Staff")!;

    expect(saveNodePosition(db, { id: "demo-manager", role: "manager" }, department.id, ceo.id, "ceo").ok).toBe(false);

    const added = must(saveNodePosition(db, admin, department.id, ceo.id, "ceo")).db;

    expect(names(added, department.id)).toContain("CEO:ceo");
    expect(added.audit.some((l) => l.objectType === "Jabatan" && l.action === "Tambah jabatan")).toBe(true);

    const held = added.assignments.find((a) => a.positionId === staffPos.id && nodePositionsOf(added).some((r) => r.orgNodeId === a.orgNodeId && r.positionId === a.positionId));

    if (held) expect(removeNodePosition(added, admin, held.orgNodeId, held.positionId).ok).toBe(false);

    const removed = must(removeNodePosition(added, admin, department.id, ceo.id)).db;

    expect(names(removed, department.id)).not.toContain("CEO:ceo");
    expect(removeNodePosition(removed, admin, department.id, ceo.id).ok).toBe(false);
  });

  it("a node added after the list was saved gets its level's defaults", () => {
    let db = buildSeed();
    const department = db.orgNodes.find((n) => n.kind === "departemen" && n.isActive)!;
    const ceo = db.positions.find((p) => p.name === "CEO")!;

    db = must(saveNodePosition(db, admin, department.id, ceo.id, "ceo")).db; // materialises the list

    const added = must(addOrgNode(db, admin, { parentId: department.id, kind: "divisi", name: "Divisi Baru", code: "" }));

    expect(names(added.db, added.data.nodeId)).toEqual(["Koordinator:kepala_divisi", "Kepala Divisi:kepala_divisi", "Notulis:staff", "Staff:staff"].sort());
  });

  it("role matching and the mismatch report", () => {
    expect(positionRoleMatches("staff", "staff")).toBe(true);
    expect(positionRoleMatches("notulis", "staff")).toBe(true);
    expect(positionRoleMatches("pimpinan_rapat", "staff")).toBe(true);
    expect(positionRoleMatches("staff", "manager")).toBe(false);
    expect(positionRoleMatches("super_admin", "ceo")).toBe(true);

    const db = buildSeed();
    const holder = db.assignments.find((a) => db.profiles.find((p) => p.id === a.userId)?.role === "staff")!;
    const before = assignmentMismatches(db).length;

    db.profiles.find((p) => p.id === holder.userId)!.role = "manager";
    expect(assignmentMismatches(db).length).toBeGreaterThan(before);
  });

  it("the position choice per node falls back to every position when the list is not enabled", () => {
    const list = [{ id: "a" }, { id: "b" }];

    expect(positionsForNode(list, null, "x")).toHaveLength(2);
    expect(positionsForNode(list, [], "")).toHaveLength(0);
    expect(positionsForNode(list, [{ nodeId: "x", positionId: "b", role: "staff" }], "x")).toEqual([{ id: "b" }]);
  });
});

describe("demo: rights follow the position of each assignment (Tahap B2)", () => {
  it("a Manager in one department and Staff in another has Manager rights only in the first; an out-of-step account keeps its account role", async () => {
    const { assignmentRoles, roleScope, canCreateMeetingAt } = await import("@/domain/policy");
    const db = buildSeed();
    const departments = db.orgNodes.filter((n) => n.kind === "departemen" && n.isActive).slice(0, 2);
    const pos = (name: string) => db.positions.find((p) => p.name === name)!.id;
    const user = db.profiles.find((p) => p.role === "staff" && p.isActive)!;

    let next = must(setUserAssignments(db, admin, user.id, [{ orgNodeId: departments[0].id, positionId: pos("Manager") }, { orgNodeId: departments[1].id, positionId: pos("Staff") }])).db;

    expect(next.profiles.find((p) => p.id === user.id)!.role).toBe("manager");
    expect(assignmentRoles(next, user.id).map((r) => r.role).sort()).toEqual(["manager", "staff"]);
    expect(roleScope(next, user.id, ["manager"]).has(departments[0].id)).toBe(true);
    expect(roleScope(next, user.id, ["manager"]).has(departments[1].id)).toBe(false);
    expect(canCreateMeetingAt(next, { id: user.id, role: "manager" }, departments[0].id)).toBe(true);
    expect(canCreateMeetingAt(next, { id: user.id, role: "manager" }, departments[1].id)).toBe(false);

    // Out of step (role Manager by hand while both positions are Staff-level): the account role applies to every assignment, as before the alignment.
    next = must(setUserAssignments(next, admin, user.id, [{ orgNodeId: departments[0].id, positionId: pos("Staff") }, { orgNodeId: departments[1].id, positionId: pos("Staff") }])).db;
    expect(next.profiles.find((p) => p.id === user.id)!.role).toBe("staff");
    next.profiles.find((p) => p.id === user.id)!.role = "manager";
    expect(roleScope(next, user.id, ["manager"]).has(departments[1].id)).toBe(true);
  });
});
