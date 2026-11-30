import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, migrationFiles, type TestDb } from "./harness";

/**
 * Regression tests for the foundation that already existed (auth, profiles, organisation, audit).
 * They run against the real migrations, with RLS enforced for the `authenticated` role.
 */
describe("foundation: auth, profiles, organisation, audit", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "staff", role: "staff", assignments: [[org.LAZ, "Staff"]] },
      { key: "other", role: "staff" },
      { key: "gone", role: "staff", active: false },
    ]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  it("applies every migration in order", () => {
    // 6 committed migrations. 20261115 (audit export) and 20261116 (meeting core) are intentionally not committed until their deployment is verified.
    expect(migrationFiles().length).toBeGreaterThanOrEqual(6);
  });

  describe("anonymous access (default deny)", () => {
    for (const table of ["profiles", "org_nodes", "positions", "user_assignments", "app_settings", "audit_logs"]) {
      it(`anon cannot read ${table}`, async () => {
        const err = await t.asExpectError(null, `select * from public.${table}`);
        expect(err.message).toMatch(/permission denied/i);
      });
    }
  });

  describe("profiles", () => {
    it("a user sees only their own profile", async () => {
      const rows = await t.as({ id: u.staff }, (q) => q<{ id: string }>("select id from public.profiles"));
      expect(rows.map((r) => r.id)).toEqual([u.staff]);
    });

    it("a super admin sees every profile", async () => {
      const rows = await t.as({ id: u.admin }, (q) => q("select id from public.profiles"));
      expect(rows).toHaveLength(4);
    });

    it("a user cannot escalate their own role", async () => {
      const err = await t.asExpectError(
        { id: u.staff },
        "update public.profiles set role = 'super_admin' where id = $1",
        [u.staff],
      );
      expect(err.message).toMatch(/permission denied/i);
    });

    it("a user cannot change their own active flag", async () => {
      const err = await t.asExpectError(
        { id: u.staff },
        "update public.profiles set is_active = false where id = $1",
        [u.staff],
      );
      expect(err.message).toMatch(/permission denied/i);
    });

    it("a user can still rename themselves", async () => {
      const rows = await t.as({ id: u.staff }, (q) =>
        q("update public.profiles set full_name = 'Nama Baru' where id = $1 returning full_name", [u.staff]),
      );
      expect(rows).toHaveLength(1);
    });

    it("a user cannot rename somebody else (RLS filters the row out)", async () => {
      const rows = await t.as({ id: u.staff }, (q) =>
        q("update public.profiles set full_name = 'Diretas' where id = $1 returning id", [u.other]),
      );
      expect(rows).toHaveLength(0);
    });
  });

  describe("session validity", () => {
    it("is_active_user is true for an active user and false for a deactivated one", async () => {
      const active = await t.as({ id: u.staff }, (q) => q<{ v: boolean }>("select public.is_active_user() v"));
      const gone = await t.as({ id: u.gone }, (q) => q<{ v: boolean }>("select public.is_active_user() v"));
      expect(active[0].v).toBe(true);
      expect(gone[0].v).toBe(false);
    });

    it("the last active super admin cannot be deactivated", async () => {
      await expect(
        t.admin("update public.profiles set is_active = false where id = $1", [u.admin]),
      ).rejects.toThrow(/Super Admin aktif/i);
    });

    it("a deactivated super admin loses admin powers", async () => {
      const extra = await t.seedUsers([{ key: "admin2", role: "super_admin" }]);
      const before = await t.as({ id: extra.admin2 }, (q) => q<{ v: boolean }>("select public.is_super_admin() v"));
      expect(before[0].v).toBe(true);

      await t.admin("update public.profiles set is_active = false where id = $1", [extra.admin2]);
      const after = await t.as({ id: extra.admin2 }, (q) => q<{ v: boolean }>("select public.is_super_admin() v"));
      expect(after[0].v).toBe(false);
    });

    it("a token issued before an admin change is rejected, a newer one is accepted", async () => {
      // As the owner auth.uid() is null, so this counts as "changed by somebody else" and stamps session_revoked_at.
      await t.admin("update public.profiles set full_name = 'Diubah Admin' where id = $1", [u.staff]);
      const [row] = await t.admin<{ e: number }>(
        "select floor(extract(epoch from session_revoked_at))::int e from public.profiles where id = $1",
        [u.staff],
      );

      const stale = await t.as({ id: u.staff, iat: row.e - 100 }, (q) => q<{ v: boolean }>("select public.is_session_valid() v"));
      const fresh = await t.as({ id: u.staff, iat: row.e + 100 }, (q) => q<{ v: boolean }>("select public.is_session_valid() v"));
      expect(stale[0].v).toBe(false);
      expect(fresh[0].v).toBe(true);
    });

    it("changing a profile as the system revokes that user's sessions", async () => {
      await t.admin("insert into auth.sessions (user_id) values ($1)", [u.other]);
      // As the owner auth.uid() is null, i.e. "somebody other than the profile owner".
      await t.admin("update public.profiles set full_name = 'Diubah Sistem' where id = $1", [u.other]);
      const sessions = await t.admin("select 1 from auth.sessions where user_id = $1", [u.other]);
      const revoked = await t.admin<{ s: string | null }>("select session_revoked_at s from public.profiles where id = $1", [u.other]);
      expect(sessions).toHaveLength(0);
      expect(revoked[0].s).not.toBeNull();
    });
  });

  describe("organisation master data", () => {
    it("any signed-in user can read the org tree", async () => {
      const rows = await t.as({ id: u.staff }, (q) => q("select id from public.org_nodes"));
      expect(rows.length).toBeGreaterThanOrEqual(11);
    });

    it("a non-admin cannot create an org node", async () => {
      const err = await t.asExpectError(
        { id: u.staff },
        "insert into public.org_nodes (parent_id, kind, name, code) values ($1, 'unit', 'Unit Palsu', 'PLS')",
        [org.GRUP],
      );
      expect(err.message).toMatch(/row-level security|permission denied/i);
    });

    it("a super admin can create a unit, but a unit cannot sit under a department", async () => {
      const ok = await t.as({ id: u.admin }, (q) =>
        q("insert into public.org_nodes (parent_id, kind, name, code) values ($1, 'unit', 'Unit Baru', 'NEW') returning id", [org.GRUP]),
      );
      expect(ok).toHaveLength(1);

      const err = await t.asExpectError(
        { id: u.admin },
        "insert into public.org_nodes (parent_id, kind, name, code) values ($1, 'unit', 'Salah Induk', 'BAD')",
        [org.PRG],
      );
      expect(err.message).toMatch(/tidak boleh berada di bawah/i);
    });

    it("nobody can delete org nodes", async () => {
      const err = await t.asExpectError({ id: u.admin }, "delete from public.org_nodes where id = $1", [org.PRG]);
      expect(err.message).toMatch(/permission denied/i);
    });

    it("deactivating a unit deactivates its whole subtree", async () => {
      await t.admin("update public.org_nodes set is_active = false where id = $1", [org.LAZ]);
      try {
        const rows = await t.admin<{ is_active: boolean }>("select is_active from public.org_nodes where id = $1", [org.PRG]);
        expect(rows[0].is_active).toBe(false);
      } finally {
        await t.admin("update public.org_nodes set is_active = true where id in ($1, $2)", [org.LAZ, org.PRG]);
      }
    });

    it("a user sees only their own assignments, a super admin sees all", async () => {
      const own = await t.as({ id: u.staff }, (q) => q("select id from public.user_assignments"));
      const all = await t.as({ id: u.admin }, (q) => q("select id from public.user_assignments"));
      const cross = await t.as({ id: u.other }, (q) => q("select id from public.user_assignments"));
      expect(own).toHaveLength(1);
      expect(all.length).toBeGreaterThanOrEqual(1);
      expect(cross).toHaveLength(0);
    });
  });

  describe("scope helper", () => {
    it("my_org_scope returns the assigned node plus every descendant", async () => {
      const rows = await t.as({ id: u.staff }, (q) => q<{ id: string }>("select * from public.my_org_scope() id"));
      const ids = rows.map((r) => r.id);
      expect(ids).toContain(org.LAZ);
      expect(ids).toContain(org.PRG);
      expect(ids).not.toContain(org.WKF);
    });
  });

  describe("audit log", () => {
    it("only a super admin can read it", async () => {
      await t.admin("insert into public.audit_logs (actor_name, action, object_type, object_label, summary) values ('Sistem','Uji','Tes','x','baris uji')");
      const staff = await t.as({ id: u.staff }, (q) => q("select * from public.audit_logs"));
      const admin = await t.as({ id: u.admin }, (q) => q("select * from public.audit_logs"));
      expect(staff).toHaveLength(0);
      expect(admin.length).toBeGreaterThanOrEqual(1);
    });

    it("clients cannot forge audit entries, directly or through write_audit", async () => {
      const direct = await t.asExpectError({ id: u.admin }, "insert into public.audit_logs (actor_name, action, object_type, object_label, summary) values ('x','x','x','x','x')");
      const viaFn = await t.asExpectError({ id: u.admin }, "select public.write_audit('a','b','c','d')");
      expect(direct.message).toMatch(/permission denied/i);
      expect(viaFn.message).toMatch(/permission denied/i);
    });

    it("rows are immutable even for the database owner", async () => {
      await t.admin("insert into public.audit_logs (actor_name, action, object_type, object_label, summary) values ('Sistem','Uji','Tes','y','baris uji')");
      await expect(t.admin("update public.audit_logs set summary = 'diubah'")).rejects.toThrow(/tidak dapat diubah/i);
      await expect(t.admin("delete from public.audit_logs")).rejects.toThrow(/tidak dapat diubah/i);
    });
  });
});
