import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20261230000000: Super Admin coordination for meetings without an eligible primary, and eligible-only candidates. */
describe("super admin coordination of orphaned meetings", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let meeting = "";

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "owner", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "heir", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "far", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
    ]);

    const type = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;

    meeting = (await t.admin<{ id: string }>(
      `with created as (
         insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, created_by)
         values ('Judul Rahasia', $1, $2, 'internal', now() + interval '1 day', now() + interval '1 day 2 hours', $3, $3) returning id
       ), owned as (insert into public.meeting_managers (meeting_id, user_id) select id, $3 from created)
       select id from created`,
      [type, org.PRG, u.owner],
    ))[0].id;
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
  const codeOf = async (q: Query, sql: string, params: unknown[]) => {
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
  const orphans = async (q: Query) => q<Record<string, unknown>>("select * from public.admin_orphaned_meetings()");

  it("candidates for a new manager are only those who are eligible", async () => {
    await t.as({ id: u.owner }, async (q) => {
      const ids = (await q<{ meeting_manager_candidates: string }>("select * from public.meeting_manager_candidates($1)", [meeting])).map((r) => r.meeting_manager_candidates);

      expect(ids).toEqual([u.heir]);
      await become(q, u.staff);
      expect(await q("select * from public.meeting_manager_candidates($1)", [meeting])).toHaveLength(0);
    });
  });

  it("a Super Admin may do nothing while the meeting has an eligible primary", async () => {
    await t.as({ id: u.admin }, async (q) => {
      expect(await orphans(q)).toHaveLength(0);
      expect(await codeOf(q, "select public.admin_set_meeting_primary($1, $2, 'sudah rapat')", [meeting, u.heir])).toBe("42501");
      expect(await codeOf(q, "select public.admin_grant_meeting_access($1, $2, false, 'sudah rapat')", [meeting, u.staff])).toBe("42501");
    });
  });

  it("once the primary is unavailable: identifiers only, a note is mandatory, and authority ends after a new primary is set", async () => {
    await t.as({ id: u.admin }, async (q) => {
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.owner]);
      await become(q, u.admin);

      const list = await orphans(q);

      expect(list).toHaveLength(1);
      expect(JSON.stringify(list)).not.toContain("Judul Rahasia");
      expect(list[0].created_at).toBeTruthy();
      expect(list[0].primary_status).toBe("akun nonaktif");
      expect(list[0].primary_placement).toMatch(/Manager/);
      const people = await q<{ user_id: string; can_manage: boolean }>("select * from public.admin_orphan_candidates($1)", [meeting]);

      expect(people.filter((p) => p.can_manage).map((p) => p.user_id)).toEqual([u.heir]);
      expect(await codeOf(q, "select public.admin_set_meeting_primary($1, $2, '')", [meeting, u.heir])).toBe("22023");
      expect(await codeOf(q, "select public.admin_set_meeting_primary($1, $2, 'hasil rapat koordinasi')", [meeting, u.far])).toBe("22023");
      // Koordinasi tidak pernah membuka rapat bagi Super Admin: tidak dapat memberi dirinya akses maupun tanggung jawab.
      expect(await codeOf(q, "select public.admin_grant_meeting_access($1, $2, false, 'untuk saya sendiri')", [meeting, u.admin])).toBe("22023");
      expect(await codeOf(q, "select public.admin_set_meeting_primary($1, $2, 'untuk saya sendiri')", [meeting, u.admin])).toBe("22023");
      expect(await q("select id, title from public.meetings where id = $1", [meeting])).toHaveLength(0);
      await q("select public.admin_grant_meeting_access($1, $2, true, 'hasil rapat koordinasi')", [meeting, u.staff]);
      await q("select public.admin_set_meeting_primary($1, $2, 'hasil rapat koordinasi')", [meeting, u.heir]);
      expect(await orphans(q)).toHaveLength(0);
      expect(await q("select id from public.meetings where id = $1", [meeting])).toHaveLength(0); // still no view for the Super Admin
      expect(await q("select meeting_id from public.meeting_minutes where meeting_id = $1", [meeting])).toHaveLength(0);
      expect(await codeOf(q, "select public.admin_grant_meeting_access($1, $2, false, 'sekali lagi saja')", [meeting, u.far])).toBe("42501");

      await become(q, u.heir);
      expect((await q<{ ok: boolean }>("select public.is_primary_manager($1) as ok", [meeting]))[0].ok).toBe(true);
    });
  });

  it("nobody but a Super Admin can call the coordination functions", async () => {
    await t.as({ id: u.heir }, async (q) => {
      expect(await codeOf(q, "select * from public.admin_orphaned_meetings()", [])).toBe("42501");
      expect(await codeOf(q, "select public.admin_set_meeting_primary($1, $2, 'coba coba')", [meeting, u.heir])).toBe("42501");
    });
  });
});
