import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261224000000: teams and committees (PRD §6, optional level). Cross-unit groups of people used to invite participants.
 * They grant no access. Only Super Admin manages them; workflow users read active teams; every change is audited.
 */
describe("teams and committees", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "far", role: "staff", assignments: [[org.KEU, "Staff"]] },
      { key: "gone", role: "staff", active: false },
    ]);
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
  const codeOf = async (q: Query, fn: () => Promise<unknown>) => {
    await q("savepoint s");
    try {
      await fn();
      await q("release savepoint s");
      return "ok";
    } catch (error) {
      await q("rollback to savepoint s");
      return (error as { code?: string }).code ?? "?";
    }
  };
  const save = (q: Query, id: string | null, name: string, active = true) =>
    q<{ id: string }>("select public.admin_save_team($1, $2, 'Lintas unit', $3) as id", [id, name, active]).then((r) => r[0].id);

  it("only Super Admin creates teams and sets members; names are unique; members must be active non-admin users", async () => {
    await t.as({ id: u.admin }, async (q) => {
      for (const who of [u.mgr, u.staff]) {
        await become(q, who);
        expect(await codeOf(q, () => save(q, null, "Komite Audit"))).toBe("42501");
      }

      await become(q, u.admin);
      expect(await codeOf(q, () => save(q, null, "  "))).toBe("22023");
      const team = await save(q, null, "Komite Audit");

      expect(await codeOf(q, () => save(q, null, "komite audit "))).toBe("22023");
      expect(await codeOf(q, () => q("select public.admin_set_team_members($1, $2::uuid[])", [team, `{${u.admin}}`]))).toBe("22023");
      expect(await codeOf(q, () => q("select public.admin_set_team_members($1, $2::uuid[])", [team, `{${u.gone}}`]))).toBe("22023");
      await q("select public.admin_set_team_members($1, $2::uuid[])", [team, `{${u.staff},${u.far}}`]);

      await become(q, u.mgr);
      expect(await codeOf(q, () => q("select public.admin_set_team_members($1, $2::uuid[])", [team, `{${u.mgr}}`]))).toBe("42501");
      expect(await codeOf(q, () => q("insert into public.teams (name) values ('Tim Liar')"))).not.toBe("ok");
      expect(await codeOf(q, () => q("insert into public.team_members (team_id, user_id) values ($1, $2)", [team, u.mgr]))).not.toBe("ok");
      // Workflow users read active teams and their members (cross-unit: KEU member visible to a PRG manager).
      expect((await q<{ user_id: string }>("select user_id from public.team_members where team_id = $1 order by user_id", [team])).map((r) => r.user_id).sort()).toEqual([u.staff, u.far].sort());

      await become(q, u.admin);
      await save(q, team, "Komite Audit", false);
      await become(q, u.mgr);
      expect(await q("select id from public.teams where id = $1", [team])).toEqual([]);
      expect(await q("select user_id from public.team_members where team_id = $1", [team])).toEqual([]);

      await q("reset role");
      const audits = await q<{ action: string }>("select action from public.audit_logs where object_type = 'Tim' order by at, id");
      expect(audits.map((a) => a.action)).toEqual(["Buat", "Ubah", "Nonaktifkan"]);
    });
  });

  it("a team grants no access: membership does not reveal internal meetings of another unit", async () => {
    await t.as({ id: u.admin }, async (q) => {
      const team = await save(q, null, "Tim Ramadan");

      await q("select public.admin_set_team_members($1, $2::uuid[])", [team, `{${u.staff},${u.far}}`]);
      await become(q, u.mgr);
      const meeting = (await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat PRG', 'Tujuan', 'koordinasi', $1, 'internal', 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $2, null, null, '{}'::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, u.mgr]))[0].id;

      await become(q, u.far);
      expect(await q("select id from public.meetings where id = $1", [meeting])).toEqual([]);
    });
  });
});
