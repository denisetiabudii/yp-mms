import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ADMIN_ROLES, MEETING_MANAGER_ROLES, REPORT_ROLES } from "@/lib/auth/capabilities";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20261218000000: per-type minute templates, PRD entity views (RLS preserved) and the role/permission dictionary. */
describe("templates, PRD entities and role dictionary", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "outsider", role: "staff", assignments: [[org.KEU, "Staff"]] },
    ]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [u[who]]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(u[who], Math.floor(Date.now() / 1000) + 10)]);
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

  it("the five PRD meeting types each have their own template, with an outline and hints", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      await become(q, "mgr");

      const rows = await q<{ code: string; minute_template: { hint?: string; outline?: { discussion?: string } } }>("select code, minute_template from public.meeting_types where code in ('rutin','koordinasi','evaluasi','keputusan','khusus') order by code");

      expect(rows.map((r) => r.code)).toEqual(["evaluasi", "keputusan", "khusus", "koordinasi", "rutin"]);
      for (const r of rows) {
        expect(r.minute_template.hint, r.code).toBeTruthy();
        expect(r.minute_template.outline?.discussion, r.code).toBeTruthy();
      }
      expect(new Set(rows.map((r) => r.minute_template.outline?.discussion)).size, "templates differ by type").toBe(5);
    });
  });

  it("only the Super Admin edits a template, with validation, and the change is audited", async () => {
    await t.as({ id: u.admin }, async (q) => {
      await become(q, "mgr");

      const [type] = await q<{ id: string }>("select id from public.meeting_types where code = 'rutin'");

      expect(await codeOf(q, () => q("select public.admin_set_minute_template($1, '{\"hint\":\"x\"}'::jsonb)", [type.id])), "manager").toBe("42501");
      await become(q, "admin");
      expect(await codeOf(q, () => q("select public.admin_set_minute_template($1, '{\"script\":\"x\"}'::jsonb)", [type.id])), "unknown key").toBe("22023");
      expect(await codeOf(q, () => q("select public.admin_set_minute_template($1, '{\"outline\":{\"password\":\"x\"}}'::jsonb)", [type.id])), "unknown field").toBe("22023");
      expect(await codeOf(q, () => q("select public.admin_set_minute_template($1, $2::jsonb)", [type.id, JSON.stringify({ hint: "x".repeat(401) })])), "too long").toBe("22023");
      expect(await codeOf(q, () => q("select public.admin_set_minute_template('00000000-0000-4000-8000-0000000000ff', '{}'::jsonb)")), "unknown type").toBe("P0002");
      await q("select public.admin_set_minute_template($1, $2::jsonb)", [type.id, JSON.stringify({ hint: "Baru", outline: { discussion: "Kerangka baru" } })]);
      await q("reset role");
      expect((await q<{ minute_template: { hint: string } }>("select minute_template from public.meeting_types where id = $1", [type.id]))[0].minute_template.hint).toBe("Baru");
      expect((await q("select 1 from public.audit_logs where object_type = 'Jenis rapat'")).length).toBe(1);
    });
  });

  it("PRD entity views keep row-level security: a confidential meeting's decisions and approvals stay hidden", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      await become(q, "mgr");

      const secret = (
        await q<{ id: string }>(
          "select public.meeting_create(null, 'Rapat Rahasia Entitas', null, 'koordinasi', $1, 'rahasia', 'luring', 'R', null, '2026-12-10T09:00:00+07:00', '2026-12-10T10:00:00+07:00', $2, null, null, '{}'::uuid[], '[{\"topic\":\"A1\"}]') as id",
          [org.PRG, u.leader],
        )
      )[0].id;

      await q("reset role");
      await q("insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by) values ($1, 'disetujui', $2::jsonb, $3, $3)", [secret, JSON.stringify({ agendaNotes: [], decisions: [{ id: "d1", text: "KEPUTUSAN-RAHASIA", basis: "dasar", category: "Strategis", needsAction: true }, { id: "d2", text: "Tanpa aksi", basis: "", needsAction: false }] }), u.mgr]);
      await q("insert into public.minute_events (meeting_id, actor_id, action) values ($1, $2, 'Disetujui')", [secret, u.mgr]);

      for (const [who, n] of [["leader", 2], ["mgr", 0], ["outsider", 0], ["admin", 0]] as const) {
        await become(q, who);
        expect((await q("select * from public.meeting_decisions where meeting_id = $1", [secret])).length, `decisions ${who}`).toBe(n);
        expect((await q("select * from public.approvals where meeting_id = $1", [secret])).length, `approvals ${who}`).toBe(n ? 1 : 0);
      }
      await become(q, "leader");

      const [d] = await q<{ decision_id: string; needs_action: boolean; action_count: number; open_action_count: number; position: number }>("select decision_id, needs_action, action_count::int, open_action_count::int, position from public.meeting_decisions where meeting_id = $1 order by position limit 1", [secret]);

      expect(d).toEqual({ decision_id: "d1", needs_action: true, action_count: 0, open_action_count: 0, position: 1 });
      await become(q, "mgr");
      await q("select public.action_create(null, 'Tindak lanjut d1', $1, 'd1', $2, '{}'::uuid[], now() + interval '3 days', 'normal', 'Hasil', $3)", [secret, u.leader, u.mgr]);
      await become(q, "leader");
      expect((await q<{ action_count: number; open_action_count: number }>("select action_count::int, open_action_count::int from public.meeting_decisions where meeting_id = $1 and decision_id = 'd1'", [secret]))[0]).toEqual({ action_count: 1, open_action_count: 1 });
      expect((await q<{ user_id: string; assignee_role: string }>("select user_id, assignee_role from public.action_assignees")).map((r) => r.assignee_role)).toEqual(["pic"]);
    });
  });

  it("organisation entities are views over the one org tree, anonymous users see nothing", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      await become(q, "mgr");
      expect((await q("select * from public.organizations")).length).toBe(1);
      expect((await q("select * from public.units")).length).toBeGreaterThanOrEqual(5);
      expect((await q("select * from public.departments")).length).toBeGreaterThan(0);
      await q("reset role");
      await q("set local role anon");
      expect(await codeOf(q, () => q("select * from public.units"))).toBe("42501");
    });
  });

  it("the role dictionary matches the code-level capability matrix and keeps the Super Admin boundary", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      await become(q, "mgr");

      const has = async (perm: string) => (await q<{ role_code: string }>("select role_code from public.role_permissions where permission_code = $1 order by role_code", [perm])).map((r) => r.role_code);

      expect(await has("meeting.create")).toEqual([...MEETING_MANAGER_ROLES].sort());
      expect(await has("report.view")).toEqual([...REPORT_ROLES].sort());
      expect(await has("admin.users")).toEqual([...ADMIN_ROLES].sort());
      expect(await has("workflow.access"), "Super Admin has no workflow access").not.toContain("super_admin");
      expect((await q<{ role_code: string }>("select role_code from public.role_permissions where role_code = 'super_admin'")).every((r) => r.role_code === "super_admin")).toBe(true);
      expect((await q<{ permission_code: string }>("select permission_code from public.role_permissions where role_code = 'super_admin'")).every((r) => r.permission_code.startsWith("admin."))).toBe(true);
      expect((await q("select 1 from public.roles")).length).toBe(8);
      // Read-only for everyone: no insert/update/delete privilege.
      expect(await codeOf(q, () => q("insert into public.roles (code, name, description) values ('x','x','x')"))).toBe("42501");
      await become(q, "admin");
      expect(await codeOf(q, () => q("delete from public.role_permissions"))).toBe("42501");
    });
  });
});
