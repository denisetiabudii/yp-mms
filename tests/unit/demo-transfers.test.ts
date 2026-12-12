import { describe, expect, it } from "vitest";

import { decideAdminApproval, requestAdminApproval, setNodeAdmin } from "@/domain/commands/admin";
import { cancelTransfer, decideTransferSource, executeTransfer, nominateTransfer, openTransfer, visibleTransfers } from "@/domain/commands/transfers";
import { descendantsOf } from "@/domain/policy";
import { buildSeed } from "@/data/demo/seed";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

const group: Actor = { id: "demo-super-admin", role: "super_admin" };
const ceo: Actor = { id: "demo-ceo", role: "ceo" };

function must<T>(result: CommandResult<T>): { db: DemoDb; data: T } {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return { db: result.db, data: result.data };
}

/** Unit A = LAZ, unit B = Wakaf. Super Admin Unit A dan B ditunjuk dari akun cadangan; Direktur/Mudir tiap unit sudah ada di data demo. */
function world() {
  let db: DemoDb = { ...buildSeed(), approvalsOff: true };
  const spares = db.profiles.filter((p) => p.isActive && p.role === "staff" && !db.assignments.some((a) => a.userId === p.id && (descendantsOf(db, ["laz"]).has(a.orgNodeId) || descendantsOf(db, ["wakaf"]).has(a.orgNodeId)))).slice(0, 2);

  db = must(setNodeAdmin(db, group, spares[0].id, "laz")).db;
  db = must(setNodeAdmin(db, group, spares[1].id, "wakaf")).db;

  const directorOf = (unit: string) => db.profiles.find((p) => p.role === "direktur_unit" && p.isActive && db.assignments.some((a) => a.userId === p.id && descendantsOf(db, [unit]).has(a.orgNodeId)))!;
  const manager = db.profiles.find((p) => p.role === "manager" && p.isActive && db.assignments.some((a) => a.userId === p.id && descendantsOf(db, ["laz"]).has(a.orgNodeId)))!;

  return {
    db,
    usaA: { id: spares[0].id, role: "super_admin" } as Actor,
    usaB: { id: spares[1].id, role: "super_admin" } as Actor,
    dirA: { id: directorOf("laz").id, role: "direktur_unit" } as Actor,
    dirB: { id: directorOf("wakaf").id, role: "direktur_unit" } as Actor,
    manager,
    managerPos: db.positions.find((p) => p.name === "Manager")!.id,
  };
}

/** Ajukan persetujuan dan putuskan oleh penyetuju; mengembalikan db terbaru atau galat (penyetuju tidak berwenang). */
function approve(db: DemoDb, requester: Actor, approver: Actor, action: string, args: Record<string, unknown>) {
  const asked = must(requestAdminApproval(db, requester, action, args, "Alasan mutasi uji"));

  return decideAdminApproval(asked.db, approver, asked.data.approvalId, true);
}

describe("demo: staff transfer between units (Tahap H)", () => {
  it("runs the whole chain with the right approver at every step; nothing moves earlier", () => {
    const w = world();
    let db: DemoDb = { ...w.db, approvalsOff: false };

    // 1. The need: unit B's administrator, approved by unit B's Director only.
    expect(openTransfer(db, w.usaA, "wakaf", w.managerPos, "Wakaf belum punya Manager").ok).toBe(false); // not its unit
    expect(openTransfer(db, w.usaB, "wakaf", w.managerPos, "Wakaf belum punya Manager").ok).toBe(false); // no approval yet
    expect(approve(db, w.usaB, w.dirA, "mutasi_butuh", { dest: "wakaf", position: w.managerPos }).ok).toBe(false); // unit A's Director cannot approve for unit B

    db = must(approve(db, w.usaB, w.dirB, "mutasi_butuh", { dest: "wakaf", position: w.managerPos })).db;

    const opened = must(openTransfer(db, w.usaB, "wakaf", w.managerPos, "Wakaf belum punya Manager"));
    const id = opened.data.transferId;

    db = opened.db;
    expect(db.staffTransfers![0].status).toBe("dicari");

    // 2. Nominate: only the group; the candidate must work in the source unit.
    expect(nominateTransfer(db, w.usaB, id, w.manager.id, "laz", "Calon dari LAZ").ok).toBe(false);
    expect(nominateTransfer(db, group, id, w.manager.id, "wakaf", "Sumber sama dengan tujuan").ok).toBe(false);

    db = must(nominateTransfer(db, group, id, w.manager.id, "laz", "LAZ kelebihan Manager")).db;
    expect(db.staffTransfers![0].status).toBe("menunggu_sumber");

    // 3. Source decision: the group and the destination cannot decide for a unit that has its own administrator.
    expect(decideTransferSource(db, group, id, false, "Dicoba grup").ok).toBe(false);
    expect(decideTransferSource(db, w.usaB, id, false, "Dicoba unit B").ok).toBe(false);
    expect(decideTransferSource(db, w.usaA, id, true, "LAZ bersedia melepas").ok).toBe(false); // release needs its Director's approval
    expect(approve(db, w.usaA, w.dirB, "mutasi_lepas", { transfer: id }).ok).toBe(false); // only unit A's Director

    db = must(approve(db, w.usaA, w.dirA, "mutasi_lepas", { transfer: id })).db;
    db = must(decideTransferSource(db, w.usaA, id, true, "LAZ bersedia melepas")).db;
    expect(db.staffTransfers![0].status).toBe("disetujui_sumber");

    // 4. Execution: the group, with the parent (CEO) AND the destination Director.
    expect(executeTransfer(db, w.usaA, id).ok).toBe(false);
    expect(executeTransfer(db, group, id).ok).toBe(false);
    expect(approve(db, group, w.dirA, "mutasi_eksekusi_induk", { transfer: id }).ok).toBe(false);
    db = must(approve(db, group, ceo, "mutasi_eksekusi_induk", { transfer: id })).db;
    expect(executeTransfer(db, group, id).ok).toBe(false); // the destination side is still missing
    expect(approve(db, group, w.dirA, "mutasi_eksekusi_tujuan", { transfer: id }).ok).toBe(false);
    db = must(approve(db, group, w.dirB, "mutasi_eksekusi_tujuan", { transfer: id })).db;

    const done = must(executeTransfer(db, group, id)).db;
    const mine = done.assignments.filter((a) => a.userId === w.manager.id);

    expect(done.staffTransfers![0].status).toBe("selesai");
    expect(mine.map((a) => a.orgNodeId)).toEqual(["wakaf"]);
    expect(mine[0].positionId).toBe(w.managerPos);
    expect(done.audit.some((l) => l.action === "Mutasi personel")).toBe(true);
    expect(executeTransfer(done, group, id).ok).toBe(false); // already done
  });

  it("a rejection ends the request; an administrator sees only requests touching its unit; the requester or the group may cancel", () => {
    const w = world();
    let db: DemoDb = { ...w.db, approvalsOff: false };

    db = must(approve(db, w.usaB, w.dirB, "mutasi_butuh", { dest: "wakaf", position: w.managerPos })).db;

    const opened = must(openTransfer(db, w.usaB, "wakaf", w.managerPos, "Wakaf belum punya Manager"));
    const id = opened.data.transferId;

    db = must(nominateTransfer(opened.db, group, id, w.manager.id, "laz", "LAZ kelebihan Manager")).db;
    expect(visibleTransfers(db, w.usaA).map((t) => t.id)).toContain(id); // source
    expect(visibleTransfers(db, w.usaB).map((t) => t.id)).toContain(id); // destination
    expect(visibleTransfers(db, w.dirA)).toEqual([]); // not an administrator

    db = must(decideTransferSource(db, w.usaA, id, false, "LAZ masih membutuhkan orang ini")).db;
    expect(db.staffTransfers![0].status).toBe("ditolak_sumber");
    expect(cancelTransfer(db, group, id).ok).toBe(false); // already decided

    db = must(approve(db, w.usaB, w.dirB, "mutasi_butuh", { dest: "wakaf", position: w.managerPos })).db;

    const second = must(openTransfer(db, w.usaB, "wakaf", w.managerPos, "Butuh satu lagi"));

    expect(cancelTransfer(second.db, w.usaA, second.data.transferId).ok).toBe(false);
    expect(must(cancelTransfer(second.db, w.usaB, second.data.transferId)).db.staffTransfers!.at(-1)!.status).toBe("dibatalkan");
  });
});
