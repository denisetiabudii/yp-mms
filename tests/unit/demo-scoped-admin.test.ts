import { describe, expect, it } from "vitest";

import { decideAdminApproval, removeNodeAdmin, requestAdminApproval, setApprovalDelegate, setNodeAdmin, setReviewSla, setUnitAdminDepth, setUserActive, setUserAssignments, updateUserProfile, addOrgNode, setUserRole, setAuditor, realignAccountRoles } from "@/domain/commands/admin";
import { canApproveFor } from "@/domain/approvals";
import { auditVisibleTo, canAdminUser, canViewAdminUser, isGroupAdmin, nodeHasScopedAdmin } from "@/domain/policy";
import { buildSeed as seedWithApprovals } from "@/data/demo/seed";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

const group: Actor = { id: "demo-super-admin", role: "super_admin" };
const ceo: Actor = { id: "demo-ceo", role: "ceo" };

function must<T>(result: CommandResult<T>): { db: DemoDb; data: T } {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return { db: result.db, data: result.data };
}

/** Penegakan persetujuan dimatikan untuk menyiapkan data; `enforce` menyalakannya kembali. */
const enforce = (db: DemoDb): DemoDb => ({ ...db, approvalsOff: false });

/** Seed demo (persetujuan mati): unit LAZ (laz) dengan departemen, satu pengguna biasa sebagai calon Super Admin Unit. */
function world() {
  let db: DemoDb = { ...seedWithApprovals(), approvalsOff: true };
  const spare = db.profiles.filter((p) => p.isActive && !["super_admin", "ceo"].includes(p.role) && !db.assignments.some((a) => a.userId === p.id && a.orgNodeId === "laz"))[0];

  db = must(setUserAssignments(db, group, spare.id, [])).db;

  return { db, spare };
}

const lazMember = (db: DemoDb) => db.assignments.find((a) => a.orgNodeId.startsWith("laz-") && db.profiles.find((p) => p.id === a.userId)?.role !== "super_admin")!;

describe("demo: scoped Super Admin (Tahap C)", () => {
  it("the group appoints a unit administrator; the unit administrator is not a full administrator (fail-closed)", () => {
    const { db: base, spare } = world();
    const db = must(setNodeAdmin(base, group, spare.id, "laz")).db;
    const usa: Actor = { id: spare.id, role: "super_admin" };

    expect(db.profiles.find((p) => p.id === spare.id)!.role).toBe("super_admin");
    expect(isGroupAdmin(db, usa)).toBe(false);
    expect(isGroupAdmin(db, group)).toBe(true);
    expect(setReviewSla(db, usa, 3).ok).toBe(false);
    expect(setUserRole(db, usa, lazMember(db).userId, "super_admin").ok).toBe(false);
    // The group only appoints units.
    expect(setNodeAdmin(base, group, spare.id, "laz-program").ok).toBe(false);
  });

  it("the unit administrator manages accounts and structure inside its unit only; the group cannot edit those accounts", () => {
    const { db: base, spare } = world();
    const db = must(setNodeAdmin(base, group, spare.id, "laz")).db;
    const usa: Actor = { id: spare.id, role: "super_admin" };
    const inside = lazMember(db).userId;
    const outsideAssignment = db.assignments.find((a) => !a.orgNodeId.startsWith("laz") && a.orgNodeId !== "laz" && !nodeHasScopedAdmin(db, a.orgNodeId))!;

    expect(canAdminUser(db, usa, inside)).toBe(true);
    expect(canViewAdminUser(db, usa, inside)).toBe(true);
    expect(canAdminUser(db, usa, outsideAssignment.userId)).toBe(false);
    expect(updateUserProfile(db, usa, inside, { fullName: "Nama Dalam Unit", employeeNo: "" }).ok).toBe(true);
    expect(updateUserProfile(db, usa, outsideAssignment.userId, { fullName: "Nama Luar Unit", employeeNo: "" }).ok).toBe(false);
    expect(setUserActive(db, usa, outsideAssignment.userId, false).ok).toBe(false);
    expect(addOrgNode(db, usa, { parentId: "laz", kind: "departemen", name: "Dept Baru", code: "DBR" }).ok).toBe(true);
    expect(addOrgNode(db, usa, { parentId: outsideAssignment.orgNodeId, kind: "divisi", name: "Luar", code: "" }).ok).toBe(false);

    // The group sees everyone but cannot edit an account inside a unit that has its own administrator.
    expect(canViewAdminUser(db, group, inside)).toBe(true);
    expect(canAdminUser(db, group, inside)).toBe(false);
    expect(updateUserProfile(db, group, inside, { fullName: "Dicoba Grup", employeeNo: "" }).ok).toBe(false);
    expect(canAdminUser(db, group, outsideAssignment.userId)).toBe(true);
  });

  it("depth: sub-administrators only when the group opens divisi; lowering is refused while they exist", () => {
    const { db: base, spare } = world();
    let db = must(setNodeAdmin(base, group, spare.id, "laz")).db;
    const usa: Actor = { id: spare.id, role: "super_admin" };
    const candidate = db.profiles.find((p) => p.isActive && p.role === "staff" && p.id !== spare.id)!;

    expect(setNodeAdmin(db, usa, candidate.id, "laz-program").ok).toBe(false);
    db = must(setUnitAdminDepth(db, group, "laz", "divisi")).db;
    expect(setUnitAdminDepth(db, usa, "laz", "unit").ok).toBe(false); // only the group
    db = must(setNodeAdmin(db, usa, candidate.id, "laz-program")).db;
    expect(setNodeAdmin(db, usa, candidate.id, "laz").ok).toBe(false);
    expect(setUnitAdminDepth(db, group, "laz", "unit").ok).toBe(false);
  });
});

describe("demo: approval of every access-right change (Tahap G / M62)", () => {
  it("each change is refused without an approval, and the refusal carries what to request", () => {
    const { db: off, spare } = world();
    const db = enforce(must(setNodeAdmin(off, group, spare.id, "laz")).db);
    const plain = db.profiles.find((p) => p.isActive && p.role === "staff" && p.id !== spare.id && db.assignments.some((x) => x.userId === p.id) && !db.assignments.some((x) => x.userId === p.id && (x.orgNodeId === "laz" || x.orgNodeId.startsWith("laz-"))))!;

    const refusals = [
      setUserAssignments(db, group, plain.id, []),
      setUserActive(db, group, plain.id, false),
      setUserRole(db, group, plain.id, "super_admin"),
      removeNodeAdmin(db, group, spare.id),
      setUnitAdminDepth(db, group, "laz", "divisi"),
      setAuditor(db, group, plain.id, true),
      realignAccountRoles(db, group),
    ];

    for (const [i, r] of refusals.entries()) {
      expect(r.ok, `refusal #${i}`).toBe(false);
      if (!r.ok) expect(r.error.approval?.action, r.error.code).toBeTruthy();
    }
  });

  it("the approver follows authority: the unit Director inside the unit, the CEO for the group and for Super Admins; delegates stand in for the CEO", () => {
    const { db: off, spare } = world();
    const db = enforce(off);
    const director = db.profiles.find((p) => p.role === "direktur_unit" && p.isActive)!;
    const dirNodes = db.assignments.filter((a) => a.userId === director.id).map((a) => a.orgNodeId);
    const scoped = [dirNodes[0]];

    expect(canApproveFor(db, director.id, group.id, scoped, false)).toBe(true);
    expect(canApproveFor(db, director.id, group.id, scoped, true)).toBe(false); // CEO-only item
    expect(canApproveFor(db, director.id, group.id, [...scoped, "grup"], false)).toBe(false); // outside the Director's scope
    expect(canApproveFor(db, ceo.id, group.id, scoped, true)).toBe(true);
    expect(canApproveFor(db, group.id, group.id, scoped, false)).toBe(false); // never the requester
    expect(canApproveFor(db, "demo-super-admin-x", group.id, scoped, false)).toBe(false);

    // The CEO appoints a delegate; nobody else can.
    expect(setApprovalDelegate(db, group, director.id, true).ok).toBe(false);

    const withDelegate = must(setApprovalDelegate(db, ceo, director.id, true)).db;

    expect(canApproveFor(withDelegate, director.id, group.id, scoped, true)).toBe(true);
    expect(spare.id).toBeTruthy();
  });

  it("with an approval the change works once; a different change, requester or expiry is not covered", () => {
    const { db: off, spare } = world();
    let db = enforce(must(setNodeAdmin(off, group, spare.id, "laz")).db);

    expect(removeNodeAdmin(db, group, spare.id).ok).toBe(false);
    expect(requestAdminApproval(db, group, "cabut_super_admin", spare.id, "ok").ok).toBe(false); // reason too short
    expect(requestAdminApproval(db, group, "cabut_super_admin", group.id, "Alasan yang cukup").ok).toBe(false); // itself

    const asked = must(requestAdminApproval(db, group, "cabut_super_admin", spare.id, "Pengganti sudah ditunjuk"));
    const id = asked.data.approvalId;

    db = asked.db;
    expect(requestAdminApproval(db, group, "cabut_super_admin", spare.id, "Pengganti sudah ditunjuk").ok).toBe(false); // duplicate pending
    expect(decideAdminApproval(db, group, id, true).ok).toBe(false); // the requester
    expect(removeNodeAdmin(db, group, spare.id).ok).toBe(false); // still pending

    db = must(decideAdminApproval(db, ceo, id, true)).db;
    expect(decideAdminApproval(db, ceo, id, true).ok).toBe(false); // already decided
    expect(setUserActive(db, group, spare.id, false).ok).toBe(false); // another action on the same account

    const removed = must(removeNodeAdmin(db, group, spare.id)).db;

    expect(removed.profiles.find((p) => p.id === spare.id)!.role).not.toBe("super_admin");
    expect(removed.adminApprovals!.find((a) => a.id === id)!.status).toBe("dipakai");
    expect(removed.audit.some((l) => l.action === "Gunakan persetujuan")).toBe(true);

    // Appointed again: the used approval does not open the door a second time.
    const again = enforce(must(setNodeAdmin({ ...removed, approvalsOff: true }, group, spare.id, "laz")).db);

    expect(removeNodeAdmin(again, group, spare.id).ok).toBe(false);
  });

  it("an assignment change is approved by the unit Director for exactly that change", () => {
    const { db: off } = world();
    const db = enforce(off);
    const director = db.profiles.find((p) => p.role === "direktur_unit" && p.isActive)!;
    const dirNode = db.assignments.find((a) => a.userId === director.id)!.orgNodeId;
    const plain = db.profiles.find((p) => p.isActive && p.role === "staff" && !db.assignments.some((a) => a.userId === p.id))
      ?? db.profiles.find((p) => p.isActive && p.role === "staff")!;
    const staffPos = db.positions.find((p) => p.name === "Staff")!.id;
    const items = [{ orgNodeId: dirNode, positionId: staffPos }];
    const refused = setUserAssignments(db, group, plain.id, items);

    expect(refused.ok).toBe(false);

    const rawArgs = !refused.ok ? refused.error.approval!.args : {};
    const asked = must(requestAdminApproval(db, group, "ubah_penugasan", rawArgs, "Penempatan karyawan baru"));
    const approved = must(decideAdminApproval(asked.db, { id: director.id, role: "direktur_unit" }, asked.data.approvalId, true));

    expect(setUserAssignments(approved.db, group, plain.id, [{ ...items[0], positionId: db.positions.find((p) => p.name === "Manager")!.id }]).ok).toBe(false); // different change
    expect(setUserAssignments(approved.db, group, plain.id, items).ok).toBe(true);
  });
});

describe("audit log per unit (demo)", () => {
  it("a unit Super Admin sees only events that touch its unit; the group Super Admin sees all", () => {
    const { db, spare } = world();
    const unitAdmin: Actor = { id: spare.id, role: "super_admin" };
    const withAdmin = must(setNodeAdmin(db, group, spare.id, "laz")).db;
    const staffInLaz = withAdmin.assignments.find((a) => a.orgNodeId === "laz" && a.userId !== spare.id)!.userId;
    const staffElsewhere = withAdmin.assignments.find((a) => !["laz"].includes(a.orgNodeId) && !withAdmin.orgNodes.some((n) => n.id === a.orgNodeId && n.parentId === "laz") && a.userId !== spare.id)!;
    const mk = (actorId: string, objectId: string | null, scopeNodes: string[]) => ({ id: `t${Math.random()}`, at: "2026-12-12T00:00:00.000Z", actorId, actorName: "x", actorRole: null, action: "Ubah", objectType: "Pengguna", objectId, objectLabel: "x", summary: "x", changes: null, outcome: "berhasil" as const, scopeNodes });
    const inLaz = mk(staffInLaz, null, ["laz"]);
    const elsewhere = mk(staffElsewhere.userId, null, [staffElsewhere.orgNodeId]);
    const global = mk(group.id, null, []);

    expect([inLaz, elsewhere, global].map((e) => auditVisibleTo(withAdmin, unitAdmin, e))).toEqual([true, false, false]);
    expect([inLaz, elsewhere, global].map((e) => auditVisibleTo(withAdmin, group, e))).toEqual([true, true, true]);
    expect(auditVisibleTo(withAdmin, { id: staffInLaz, role: "staff" }, inLaz)).toBe(false);
  });

  it("new audit entries carry the nodes they touched", () => {
    const { db, spare } = world();
    const staffInLaz = db.assignments.find((a) => a.orgNodeId === "laz" && a.userId !== spare.id)!.userId;
    const after = must(updateUserProfile(db, group, staffInLaz, { fullName: "Nama Baru Uji", employeeNo: "" })).db;
    const last = after.audit[after.audit.length - 1];

    expect(last.objectId).toBe(staffInLaz);
    expect(last.scopeNodes).toContain("laz"); // via the target account's assignment, although the actor (group Super Admin) has none there
  });
});
