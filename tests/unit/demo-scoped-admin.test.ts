import { describe, expect, it } from "vitest";

import { decideAdminApproval, removeNodeAdmin, requestAdminApproval, setNodeAdmin, setReviewSla, setUnitAdminDepth, setUserActive, setUserAssignments, updateUserProfile, addOrgNode, setUserRole } from "@/domain/commands/admin";
import { canAdminUser, canViewAdminUser, isGroupAdmin, nodeHasScopedAdmin } from "@/domain/policy";
import { buildSeed } from "@/data/demo/seed";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

const group: Actor = { id: "demo-super-admin", role: "super_admin" };
const ceo: Actor = { id: "demo-ceo", role: "ceo" };

function must<T>(result: CommandResult<T>): { db: DemoDb; data: T } {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return { db: result.db, data: result.data };
}

/** Seed demo: unit LAZ (laz) dengan departemen, satu pengguna biasa sebagai calon Super Admin Unit. */
function world() {
  let db = buildSeed();
  const plain = db.profiles.filter((p) => p.isActive && !["super_admin", "ceo"].includes(p.role) && !db.assignments.some((a) => a.userId === p.id && a.orgNodeId === "laz"));
  const spare = plain[0];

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
    // The group only appoints units, and never itself or another group administrator.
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

describe("demo: approvals for actions against Super Admins (Tahap G)", () => {
  it("without approval nothing can be done; with a CEO approval the action works once", () => {
    const { db: base, spare } = world();
    let db = must(setNodeAdmin(base, group, spare.id, "laz")).db;

    expect(removeNodeAdmin(db, group, spare.id).ok).toBe(false);
    expect(setUserActive(db, group, spare.id, false).ok).toBe(false);
    expect(setUserRole(db, group, spare.id, "staff").ok).toBe(false);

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

    const removed = must(removeNodeAdmin(db, group, spare.id)).db;

    expect(removed.profiles.find((p) => p.id === spare.id)!.role).not.toBe("super_admin");
    expect((removed.adminScopes ?? []).length).toBe(0);
    expect(removed.adminApprovals!.find((a) => a.id === id)!.status).toBe("dipakai");
    expect(removed.audit.some((l) => l.action === "Gunakan persetujuan")).toBe(true);

    // Appointed again: the used approval does not open the door a second time.
    const again = must(setNodeAdmin(removed, group, spare.id, "laz")).db;

    expect(removeNodeAdmin(again, group, spare.id).ok).toBe(false);
  });

  it("a rejected request opens nothing; with no active CEO another group administrator approves, never the requester", () => {
    const { db: base, spare } = world();
    let db = must(setNodeAdmin(base, group, spare.id, "laz")).db;
    const asked = must(requestAdminApproval(db, group, "nonaktifkan_akun", spare.id, "Akun tidak lagi dipakai"));

    db = must(decideAdminApproval(asked.db, ceo, asked.data.approvalId, false)).db;
    expect(setUserActive(db, group, spare.id, false).ok).toBe(false);

    // Retire the CEO: another group administrator may approve.
    db.profiles.find((p) => p.id === ceo.id)!.isActive = false;
    db.profiles.push({ ...db.profiles.find((p) => p.id === group.id)!, id: "demo-super-admin-2", fullName: "Super Admin Dua", employeeNo: null });

    const second: Actor = { id: "demo-super-admin-2", role: "super_admin" };
    const asked2 = must(requestAdminApproval(db, group, "nonaktifkan_akun", spare.id, "Tidak ada CEO aktif"));

    db = asked2.db;
    expect(decideAdminApproval(db, group, asked2.data.approvalId, true).ok).toBe(false);
    db = must(decideAdminApproval(db, second, asked2.data.approvalId, true)).db;
    expect(must(setUserActive(db, group, spare.id, false)).db.profiles.find((p) => p.id === spare.id)!.isActive).toBe(false);
  });
});
