import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20270120000000 (keputusan #12): per-unit approvers. The Director of a unit (or the CEO) designates deputies who approve the changes that lie
 * entirely inside that unit; they never approve anything for the group level, about Super Admins, or in another unit.
 */
describe("per-unit approvers", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb({ approvals: true });
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gsa", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "dirLaz", role: "direktur_unit", assignments: [[org.LAZ, "Direktur"]] },
      { key: "dirWkf", role: "direktur_unit", assignments: [[org.WKF, "Direktur"]] },
      { key: "mgrPrg", role: "manager", assignments: [[org.PRG, "Manager"]] }, // Manager of a department under LAZ
      { key: "mgrKeu", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "mgrWkf", role: "manager", assignments: [[org.WKF, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
    ]);
    // Persisted designations (each t.as() is rolled back): the designation logic itself is tested in the first case.
    await t.admin("insert into public.approval_unit_delegates (user_id, org_node_id, designated_by) values ($1, $2, $3), ($4, $5, $6)", [u.mgrPrg, org.LAZ, u.dirLaz, u.mgrWkf, org.WKF, u.ceo]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(who, Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
  };
  const codeOf = async (q: Query, sql: string, params: unknown[] = []) => {
    await q("savepoint s");
    try {
      await q(sql, params);
      await q("release savepoint s");
      return "ok";
    } catch (error) {
      await q("rollback to savepoint s");
      return (error as { code?: string }).code ?? "?";
    }
  };
  const ask = async (q: Query, who: string, action: string, args: Record<string, unknown>) => {
    await become(q, who);

    return (await q<{ id: string }>("select public.admin_request_approval($1, $2::jsonb, 'Alasan perubahan uji') id", [action, JSON.stringify(args)]))[0].id;
  };
  const decide = async (q: Query, approver: string, id: string) => {
    await q("reset role");
    await q("select public.approval_record_reauth($1)", [approver]);
    await become(q, approver);

    return codeOf(q, "select public.admin_decide_approval($1, true)", [id]);
  };
  const eligible = async (q: Query, who: string, scope: string[], ceoOnly = false) => {
    await q("reset role");

    return (await q<{ e: boolean }>("select public.admin_approver_eligible($1, $2, $3::uuid[], $4) e", [who, u.gsa, scope, ceoOnly]))[0].e;
  };

  it("the Director of a unit manages the approvers of that unit only; candidates are eligible people of the unit; others cannot designate", async () => {
    await t.as({ id: u.dirLaz }, async (q) => {
      await become(q, u.dirLaz);
      expect((await q<{ unit_id: string }>("select unit_id from public.unit_approver_units()")).map((r) => r.unit_id)).toEqual([org.LAZ]);

      const names = (await q<{ user_id: string }>("select user_id from public.unit_approver_candidates()")).map((r) => r.user_id).sort();

      expect(names).toEqual([u.mgrPrg, u.mgrKeu].sort()); // managers below LAZ; not the Director himself, not staff, not another unit

      expect(await codeOf(q, "select public.admin_set_unit_approver($1, $2, true)", [org.LAZ, u.mgrKeu])).toBe("ok");
      expect((await q<{ n: string }>("select count(*)::text n from public.approval_unit_delegates")).length).toBeGreaterThan(0);
      expect(await codeOf(q, "select public.admin_set_unit_approver($1, $2, true)", [org.LAZ, u.staff]), "staff is not eligible").toBe("22023");
      expect(await codeOf(q, "select public.admin_set_unit_approver($1, $2, true)", [org.LAZ, u.mgrWkf]), "another unit's manager").toBe("22023");
      expect(await codeOf(q, "select public.admin_set_unit_approver($1, $2, true)", [org.WKF, u.mgrWkf]), "not his unit").toBe("42501");
    });
    await t.as({ id: u.mgrPrg }, async (q) => {
      await become(q, u.mgrPrg);
      expect(await codeOf(q, "select public.admin_set_unit_approver($1, $2, true)", [org.LAZ, u.mgrKeu]), "a deputy cannot designate others").toBe("42501");
      expect((await q<{ ok: boolean }>("select public.is_unit_approver() ok"))[0].ok).toBe(true);
    });
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_unit_approver($1, $2, true)", [org.LAZ, u.mgrKeu]), "a Super Admin cannot designate approvers").toBe("42501");
    });
    await t.as({ id: u.ceo }, async (q) => {
      await become(q, u.ceo);
      expect(await codeOf(q, "select public.admin_set_unit_approver($1, $2, true)", [org.WKF, u.mgrWkf])).toBe("ok");
    });
  });

  it("a deputy approves changes entirely inside the unit, but not other units, not the group level, and not CEO-only matters", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      expect(await eligible(q, u.mgrPrg, [org.PRG])).toBe(true); // a department of LAZ
      expect(await eligible(q, u.mgrPrg, [org.LAZ, org.PRG])).toBe(true);
      expect(await eligible(q, u.mgrPrg, [org.WKF]), "another unit").toBe(false);
      expect(await eligible(q, u.mgrPrg, [org.LAZ, org.GRUP]), "touches the group").toBe(false);
      expect(await eligible(q, u.mgrPrg, [org.PRG], true), "CEO-only").toBe(false);
      expect(await eligible(q, u.mgrPrg, []), "no node").toBe(false);
      expect(await eligible(q, u.mgrKeu, [org.KEU]), "not designated").toBe(false);
      expect(await eligible(q, u.mgrWkf, [org.WKF])).toBe(true);
      expect(await eligible(q, u.mgrWkf, [org.PRG])).toBe(false);
    });
  });

  it("the deputy really sees and decides the request; the requester never approves their own; a rename in the unit is approved by the deputy", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      const id = await ask(q, u.gsa, "ubah_node", { node: org.PRG, name: "Program Baru", code: "PRG" });

      await become(q, u.mgrPrg);
      expect((await q<{ id: string }>("select id from public.admin_pending_approvals()")).map((r) => r.id)).toContain(id);
      expect(await decide(q, u.mgrKeu, id), "not designated").toBe("42501");
      expect(await decide(q, u.mgrPrg, id)).toBe("ok");

      // A unit-level request (touches the group) is invisible to the deputy and cannot be decided by them.
      const unitId = await ask(q, u.gsa, "aktif_node", { node: org.LAZ, active: false });

      await become(q, u.mgrPrg);
      expect((await q<{ id: string }>("select id from public.admin_pending_approvals()")).map((r) => r.id)).not.toContain(unitId);
      expect(await decide(q, u.mgrPrg, unitId)).toBe("42501");
    });
  });

  it("revoking, deactivating, changing the role, or leaving the unit ends the deputy's authority", async () => {
    await t.as({ id: u.dirLaz }, async (q) => {
      expect(await eligible(q, u.mgrPrg, [org.PRG])).toBe(true);
      await become(q, u.dirLaz);
      expect(await codeOf(q, "select public.admin_set_unit_approver($1, $2, false)", [org.LAZ, u.mgrPrg])).toBe("ok");
      expect(await eligible(q, u.mgrPrg, [org.PRG]), "revoked").toBe(false);

      await become(q, u.dirLaz);
      expect(await codeOf(q, "select public.admin_set_unit_approver($1, $2, true)", [org.LAZ, u.mgrKeu])).toBe("ok");
      expect(await eligible(q, u.mgrKeu, [org.KEU])).toBe(true);
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.mgrKeu]);
      expect(await eligible(q, u.mgrKeu, [org.KEU]), "deactivated").toBe(false);
      await q("update public.profiles set is_active = true, role = 'staff' where id = $1", [u.mgrKeu]);
      expect(await eligible(q, u.mgrKeu, [org.KEU]), "role changed").toBe(false);
      await q("update public.profiles set role = 'manager' where id = $1", [u.mgrKeu]);
      expect(await eligible(q, u.mgrKeu, [org.KEU]), "restored").toBe(true);
      await q("delete from public.user_assignments where user_id = $1", [u.mgrKeu]);
      expect(await eligible(q, u.mgrKeu, [org.KEU]), "no longer in the unit").toBe(false);
    });
  });
});
