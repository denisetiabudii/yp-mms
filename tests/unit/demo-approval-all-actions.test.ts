import { describe, expect, it } from "vitest";

import { addOrgNode, renameOrgNode, saveMeetingType, saveTeam, setCompletionRule, setOrgNodeActive, setReviewSla, updateUserProfile } from "@/domain/commands/admin";
import { decideAdminApproval, requestAdminApproval } from "@/domain/approvals";
import { describeApproval } from "@/domain/approvals";
import { buildSeed } from "@/data/demo/seed";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

/** Tahap I (M71): semua tindakan Super Admin di Demo wajib persetujuan, termasuk organisasi, pengaturan, tim, jenis rapat, dan profil akun. */
const group: Actor = { id: "demo-super-admin", role: "super_admin" };
const ceo: Actor = { id: "demo-ceo", role: "ceo" };
const world = (): DemoDb => ({ ...buildSeed(), approvalsOff: false });

const needsApproval = (r: CommandResult<unknown>) => (!r.ok && r.error.code === "approval_required" ? r.error.approval?.action : r.ok ? "OK" : `ERR:${r.error.code}`);

describe("demo: approval of all Super Admin actions", () => {
  it("every remaining action asks for approval first, with the action the approver sees", () => {
    const db = world();
    const unit = db.orgNodes.find((n) => n.kind === "unit")!;
    const dept = db.orgNodes.find((n) => n.kind === "departemen" && n.parentId === unit.id)!;
    const staff = db.assignments.find((a) => db.profiles.find((p) => p.id === a.userId)?.role === "staff")!.userId;

    expect(needsApproval(addOrgNode(db, group, { parentId: unit.id, kind: "departemen", name: "Dept Uji Baru", code: "DUB" }))).toBe("tambah_node");
    expect(needsApproval(renameOrgNode(db, group, dept.id, { name: "Nama Departemen Baru", code: dept.code ?? "" }))).toBe("ubah_node");
    expect(needsApproval(setOrgNodeActive(db, group, dept.id, false))).toBe("aktif_node");
    expect(needsApproval(setReviewSla(db, group, 4))).toBe("ubah_pengaturan");
    expect(needsApproval(setCompletionRule(db, group, unit.id, "evidence_required"))).toBe("ubah_pengaturan");
    expect(needsApproval(saveMeetingType(db, group, { id: null, code: "uji_baru", name: "Rapat Uji Baru", isActive: true, sortOrder: 50 }))).toBe("simpan_jenis_rapat");
    expect(needsApproval(saveTeam(db, group, { id: null, name: "Tim Uji Baru", description: "", isActive: true }))).toBe("simpan_tim");
    expect(needsApproval(updateUserProfile(db, group, staff, { fullName: "Nama Diubah Uji", employeeNo: "" }))).toBe("ubah_profil_akun");
  });

  it("an approved request lets exactly that change through, once; the unit Director decides inside the unit, the CEO for a unit itself", () => {
    const db = world();
    const unit = db.orgNodes.find((n) => n.kind === "unit")!;
    const input = { parentId: unit.id, kind: "departemen" as const, name: "Dept Uji Baru", code: "DUB" };

    const asked = requestAdminApproval(db, group, "tambah_node", { parent: unit.id, name: "Dept Uji Baru", code: "DUB" }, "Alasan uji untuk persetujuan");

    if (!asked.ok) throw new Error(asked.error.message);

    const decided = decideAdminApproval(asked.db, ceo, asked.data.approvalId, true);

    if (!decided.ok) throw new Error(decided.error.message);

    const added = addOrgNode(decided.db, group, input);

    expect(added.ok).toBe(true);
    expect(needsApproval(added.ok ? addOrgNode(added.db, group, { ...input, name: "Dept Uji Dua", code: "DU2" }) : added)).toBe("tambah_node"); // single use

    expect(describeApproval(db, "tambah_node", { parent: unit.id, name: "X", code: "XXX" }).ceoOnly).toBe(false);
    expect(describeApproval(db, "aktif_node", { node: unit.id, active: false }).ceoOnly).toBe(true);
    expect(describeApproval(db, "ubah_pengaturan", { setting: "minute_review_sla_days", value: 5 }).ceoOnly).toBe(true);
  });
});
