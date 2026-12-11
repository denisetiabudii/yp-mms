import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20270107000000 (Tahap C): Super Admin Grup and Super Admin Unit, scoped and fail-closed. */
describe("scoped Super Admin", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  const pos: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gsa", role: "super_admin" },
      { key: "gsa2", role: "super_admin" },
      { key: "usa", role: "super_admin" }, // Super Admin Unit LAZ
      { key: "usb", role: "super_admin" }, // Super Admin Unit WKF
      { key: "staffA", role: "staff", assignments: [[org.PRG, "Staff"]] }, // under LAZ (has its own admin)
      { key: "staffB", role: "staff", assignments: [[org.WKF, "Staff"]] }, // WKF (has its own admin)
      { key: "staffC", role: "staff", assignments: [[org.MSJ, "Staff"]] }, // Kemasjidan: no unit admin, handled by the group
      { key: "newbie", role: "staff" },
      { key: "plain", role: "staff", assignments: [[org.MSJ, "Staff"]] },
    ]);
    await t.admin("insert into public.admin_scopes (user_id, org_node_id) values ($1, $2), ($3, $4)", [u.usa, org.LAZ, u.usb, org.WKF]);

    for (const r of await t.admin<{ id: string; name: string }>("select id, name from public.positions")) pos[r.name] = r.id;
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
      return (error as { code?: string; message?: string }).code ?? "?";
    }
  };
  const items = (...rows: [string, string][]) => JSON.stringify(rows.map(([n, p]) => ({ org_node_id: n, position_id: pos[p] })));

  it("Super Admin Grup is the only full administrator; a unit administrator is not (fail-closed)", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);
      expect((await q<{ a: boolean; b: boolean }>("select public.is_super_admin() a, public.is_any_super_admin() b"))[0]).toEqual({ a: true, b: true });
    });
    await t.as({ id: u.usa }, async (q) => {
      await become(q, u.usa);
      expect((await q<{ a: boolean; b: boolean }>("select public.is_super_admin() a, public.is_any_super_admin() b"))[0]).toEqual({ a: false, b: true });
      // Global settings and everything not opened on purpose stay closed.
      expect(await codeOf(q, "select public.admin_set_review_sla(3)")).toBe("42501");
      expect(await codeOf(q, "select public.admin_set_session_max_hours(2)")).toBe("42501");
      expect(await codeOf(q, "select public.admin_realign_account_roles()")).toBe("42501");
      expect(await codeOf(q, "select public.admin_set_user_role($1, 'super_admin')", [u.staffA])).toBe("42501");
    });
  });

  it("a unit administrator lists and manages only accounts of the unit (or not yet assigned), never other Super Admins", async () => {
    await t.as({ id: u.usa }, async (q) => {
      await become(q, u.usa);

      const seen = (await q<{ id: string }>("select id from public.admin_list_users()")).map((r) => r.id);

      expect(seen).toEqual(expect.arrayContaining([u.staffA, u.newbie]));
      for (const hidden of [u.staffB, u.staffC, u.plain, u.gsa, u.usb]) expect(seen).not.toContain(hidden);

      expect(await codeOf(q, "select public.admin_update_user($1, 'Nama Baru A', null)", [u.staffA])).toBe("ok");
      expect(await codeOf(q, "select public.admin_update_user($1, 'Nama Lain', null)", [u.staffB])).toBe("42501");
      expect(await codeOf(q, "select public.admin_update_user($1, 'Nama Lain', null)", [u.gsa])).toBe("42501");
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staffB])).toBe("42501");
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staffA])).toBe("ok");
      expect(await codeOf(q, "select public.admin_set_user_active($1, true)", [u.staffA])).toBe("ok");
      // Assignments only inside the scope.
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.staffA, items([org.KEU, "Staff"])])).toBe("ok");
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.staffA, items([org.WKF, "Staff"])])).toBe("42501");
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.newbie, items([org.PRG, "Staff"])])).toBe("ok");
    });
  });

  it("the group administrator sees everyone but cannot edit accounts of a unit that has its own administrator (3.9)", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);

      const seen = (await q<{ id: string }>("select id from public.admin_list_users()")).map((r) => r.id);

      expect(seen).toEqual(expect.arrayContaining([u.staffA, u.staffB, u.staffC, u.plain, u.usa, u.usb]));
      expect(await codeOf(q, "select public.admin_update_user($1, 'Coba', null)", [u.staffB])).toBe("42501");
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staffB])).toBe("42501");
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.staffC, items([org.WKF, "Staff"])])).toBe("42501");
      // Units without their own administrator are handled directly by the group.
      expect(await codeOf(q, "select public.admin_update_user($1, 'Nama Baru C', null)", [u.staffC])).toBe("ok");
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.plain, items([org.MSJ, "Staff"], [org.TKQ, "Staff"])])).toBe("ok");
    });
  });

  it("structure: a unit administrator edits below its unit only; positions per node follow the same scope", async () => {
    await t.as({ id: u.usa }, async (q) => {
      await become(q, u.usa);
      expect(await codeOf(q, "insert into public.org_nodes (parent_id, kind, name, code) values ($1, 'departemen', 'Dept Baru', 'DBR')", [org.LAZ])).toBe("ok");
      expect(await codeOf(q, "insert into public.org_nodes (parent_id, kind, name, code) values ($1, 'unit', 'Unit Baru', 'UBR')", [org.GRUP])).not.toBe("ok");
      expect(await codeOf(q, "insert into public.org_nodes (parent_id, kind, name, code) values ($1, 'departemen', 'Dept Lain', 'DLN')", [org.WKF])).not.toBe("ok");
      expect((await q<{ n: number }>("with u as (update public.org_nodes set name = 'Program (ubah)' where id = $1 returning 1) select count(*)::int n from u", [org.PRG]))[0].n).toBe(1);
      // Its own unit node cannot be renamed or switched off by the unit administrator.
      expect((await q<{ n: number }>("with u as (update public.org_nodes set name = 'Dikuasai' where id = $1 returning 1) select count(*)::int n from u", [org.LAZ]))[0].n).toBe(0);
      expect(await codeOf(q, "select public.admin_save_node_position($1, $2, 'staff')", [org.PRG, pos.Koordinator])).toBe("ok");
      expect(await codeOf(q, "select public.admin_save_node_position($1, $2, 'staff')", [org.WKF, pos.Koordinator])).toBe("42501");
    });
  });

  it("appointing: the group appoints unit administrators; deeper administrators need the unit's depth set to divisi", async () => {
    await t.as({ id: u.gsa2 }, async (q) => {
      await become(q, u.gsa2);
      // Only a unit can get an administrator from the group.
      expect(await codeOf(q, "select public.admin_set_node_admin($1, $2)", [u.plain, org.PRG])).toBe("22023");
      expect(await codeOf(q, "select public.admin_set_node_admin($1, $2)", [u.plain, org.MSJ])).toBe("ok");
      await q("reset role");
      expect((await q<{ role: string }>("select role from public.profiles where id = $1", [u.plain]))[0].role).toBe("super_admin");
      await become(q, u.gsa2);

      // The unit administrator cannot appoint below while the depth is "unit"; after the group opens "divisi" it can.
      await become(q, u.usa);
      expect(await codeOf(q, "select public.admin_set_node_admin($1, $2)", [u.staffA, org.PRG])).toBe("42501");
      await become(q, u.gsa2);
      expect(await codeOf(q, "select public.admin_set_unit_admin_depth($1, 'divisi')", [org.LAZ])).toBe("ok");
      await become(q, u.usa);
      expect(await codeOf(q, "select public.admin_set_node_admin($1, $2)", [u.staffA, org.PRG])).toBe("ok");
      expect(await codeOf(q, "select public.admin_set_node_admin($1, $2)", [u.staffB, org.LAZ])).toBe("42501"); // own node
      // That sub-administrator manages only its department and cannot appoint anyone.
      await become(q, u.staffA);
      expect(await codeOf(q, "select public.admin_set_node_admin($1, $2)", [u.newbie, org.PRG])).toBe("42501");

      // Lowering the depth is refused while sub-administrators exist; once the unit administrator withdraws them it works.
      await become(q, u.gsa2);
      expect(await codeOf(q, "select public.admin_set_unit_admin_depth($1, 'unit')", [org.LAZ])).toBe("22023");
      await become(q, u.usa);
      // Withdrawing an administrator needs an approval (Tahap G); here a CEO approval is on record.
      expect(await codeOf(q, "select public.admin_remove_node_admin($1)", [u.staffA])).toBe("YP403");
      await q("reset role");
      await q("insert into public.admin_approvals (action, target_user, requested_by, approver, reason, status, decided_at, expires_at) values ('cabut_super_admin', $1, $2, $3, 'Alasan persetujuan uji', 'disetujui', now(), now() + interval '30 minutes')", [u.staffA, u.usa, u.gsa]);
      await become(q, u.usa);
      expect(await codeOf(q, "select public.admin_remove_node_admin($1)", [u.staffA])).toBe("ok");
      await become(q, u.gsa2);
      expect(await codeOf(q, "select public.admin_set_unit_admin_depth($1, 'unit')", [org.LAZ])).toBe("ok");
      await q("reset role");
      expect((await q<{ n: number }>("select count(*)::int n from public.admin_scopes where user_id = $1", [u.staffA]))[0].n).toBe(0);
      expect((await q<{ role: string }>("select role from public.profiles where id = $1", [u.staffA]))[0].role).not.toBe("super_admin");
    });
  });

  it("when a unit administrator is switched off the unit goes back to the group (3.3b); withdrawing the role drops the scope", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.usb]);
      await become(q, u.gsa);
      // WKF had its own administrator; now the group handles it directly again.
      expect(await codeOf(q, "select public.admin_update_user($1, 'Ditangani grup', null)", [u.staffB])).toBe("ok");
      await q("reset role");
      await q("update public.profiles set role = 'staff' where id = $1", [u.usb]);
      expect((await q<{ n: number }>("select count(*)::int n from public.admin_scopes where user_id = $1", [u.usb]))[0].n).toBe(0);
    });
  });

  it("at least one active group administrator must remain; unit administrators do not count", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.gsa2]); // gsa remains
      await q("savepoint s");
      await expect(q("update public.profiles set is_active = false where id = $1", [u.gsa])).rejects.toThrow(/Minimal harus ada satu Super Admin aktif/);
      await q("rollback to savepoint s");
    });
  });
});
