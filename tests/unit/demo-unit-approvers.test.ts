import { describe, expect, it } from "vitest";

import { canApproveFor, isApproverAccount, isUnitApprover, setUnitApprover, unitApproverOverview } from "@/domain/approvals";
import { buildSeed } from "@/data/demo/seed";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

/** Penyetuju per unit (keputusan #12) di Demo: Direktur/Mudir atau CEO menunjuk wakil yang menyetujui perubahan di dalam unit. */
function must<T>(result: CommandResult<T>): DemoDb {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  return result.db;
}

function world() {
  const db: DemoDb = { ...buildSeed(), approvalsOff: true };
  const director: Actor = { id: "demo-direktur", role: "direktur_unit" };
  const ceo: Actor = { id: "demo-ceo", role: "ceo" };
  const lazDirector = db.assignments.find((a) => a.userId === director.id)!.orgNodeId;
  const unit = db.orgNodes.find((n) => n.id === lazDirector && n.kind === "unit") ?? db.orgNodes.find((n) => n.kind === "unit")!;

  return { db, director, ceo, unit };
}

describe("demo: per-unit approvers", () => {
  it("lists only the unit(s) the Director manages, with eligible people; the CEO sees every unit; others nothing", () => {
    const w = world();
    const mine = unitApproverOverview(w.db, w.director);

    expect(mine.map((u) => u.id)).toEqual([w.unit.id]);
    expect(mine[0].candidates.every((c) => c.id !== w.director.id)).toBe(true);
    expect(unitApproverOverview(w.db, w.ceo).length).toBeGreaterThanOrEqual(mine.length);
    expect(unitApproverOverview(w.db, { id: "demo-manager", role: "manager" })).toEqual([]);
  });

  it("designates and revokes a deputy; a deputy approves inside the unit only, never CEO-only or group-level matters", () => {
    const w = world();
    const candidate = unitApproverOverview(w.db, w.director)[0].candidates[0]!;

    expect(candidate, "the demo unit has an eligible person").toBeDefined();

    const designated = must(setUnitApprover(w.db, w.director, w.unit.id, candidate.id, true));
    const inside = designated.orgNodes.find((n) => n.parentId === w.unit.id)?.id ?? w.unit.id;
    const outside = designated.orgNodes.find((n) => n.kind === "unit" && n.id !== w.unit.id)!.id;

    expect(isUnitApprover(designated, candidate.id)).toBe(true);
    expect(isApproverAccount(designated, candidate.id)).toBe(true);
    expect(canApproveFor(designated, candidate.id, "demo-super-admin", [inside], false)).toBe(true);
    expect(canApproveFor(designated, candidate.id, "demo-super-admin", [outside], false)).toBe(false);
    expect(canApproveFor(designated, candidate.id, "demo-super-admin", [w.unit.id, "grup"], false)).toBe(false);
    expect(canApproveFor(designated, candidate.id, "demo-super-admin", [inside], true)).toBe(false);
    expect(canApproveFor(designated, candidate.id, candidate.id, [inside], false), "never their own request").toBe(false);
    expect(designated.audit.some((l) => l.action === "Tunjuk penyetuju unit")).toBe(true);

    const revoked = must(setUnitApprover(designated, w.director, w.unit.id, candidate.id, false));

    expect(isUnitApprover(revoked, candidate.id)).toBe(false);
  });

  it("only the unit's Director or the CEO may designate; staff and unrelated people are refused", () => {
    const w = world();
    const candidate = unitApproverOverview(w.db, w.director)[0].candidates[0]!;

    expect(candidate, "the demo unit has an eligible person").toBeDefined();

    const refused = setUnitApprover(w.db, { id: "demo-manager", role: "manager" }, w.unit.id, candidate.id, true);

    expect(refused.ok).toBe(false);
    expect(setUnitApprover(w.db, w.director, w.unit.id, "demo-ceo", true).ok).toBe(false); // the CEO is not an eligible deputy
    expect(setUnitApprover(w.db, w.director, w.unit.id, w.director.id, true).ok).toBe(false); // not oneself
  });
});
