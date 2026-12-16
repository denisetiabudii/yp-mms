import { beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

/**
 * session_context() hanya menggabungkan jawaban fungsi yang sudah ada menjadi satu panggilan. Tes ini memastikan hasilnya SAMA
 * dengan fungsi-fungsi itu untuk tiap jenis pengguna, supaya penggabungan tidak mengubah aturan akses apa pun.
 */
describe("session_context", () => {
  let t: TestDb;
  let ids: Record<string, string>;
  let nodes: Record<string, string>;

  type Ctx = {
    profile: { full_name: string; role: string; is_active: boolean } | null;
    password_set: boolean | null;
    session_valid: boolean | null;
    admin_scope: { node_id: string; node_name: string | null } | null;
    auditor: boolean | null;
    unit_approver: boolean | null;
    has_assignment: boolean;
  };

  const context = (key: string) => t.as({ id: ids[key] }, async (q) => (await q<{ v: Ctx }>("select public.session_context() as v"))[0].v);
  const single = (key: string, fn: string) => t.as({ id: ids[key] }, async (q) => (await q<{ v: boolean | null }>(`select public.${fn}() as v`))[0].v);

  beforeAll(async () => {
    t = await createTestDb();
    nodes = await t.orgNodes();
    ids = await t.seedUsers([
      { key: "manajer", role: "manager", name: "Manajer Uji", assignments: [[nodes.GRUP, "Manager"]] },
      { key: "staf", role: "staff", name: "Staf Uji", assignments: [[nodes.GRUP, "Staff"]] },
      { key: "tanpa", role: "staff", name: "Tanpa Penugasan" },
      { key: "admin", role: "super_admin", name: "Admin Grup" },
      { key: "adminunit", role: "super_admin", name: "Admin Unit" },
      { key: "auditor", role: "staff", name: "Auditor Uji", assignments: [[nodes.GRUP, "Staff"]] },
    ]);
    await t.admin("insert into public.admin_scopes (user_id, org_node_id) values ($1, $2)", [ids.adminunit, nodes.GRUP]);
    await t.admin("insert into public.audit_viewers (user_id, granted_by) values ($1, $2)", [ids.auditor, ids.admin]);
  });

  it("sama dengan fungsi-fungsi terpisah untuk setiap jenis pengguna", async () => {
    for (const key of ["manajer", "staf", "tanpa", "admin", "adminunit", "auditor"]) {
      const c = await context(key);

      expect(c.password_set, `${key} password_set`).toBe(await single(key, "my_password_set"));
      expect(c.session_valid, `${key} session_valid`).toBe(await single(key, "is_session_valid"));
      expect(c.profile?.is_active, `${key} aktif`).toBe(true);
    }
  });

  it("memeriksa Auditor hanya untuk selain Super Admin, dan hasilnya sama dengan is_auditor()", async () => {
    expect((await context("auditor")).auditor).toBe(true);
    expect((await context("auditor")).auditor).toBe(await single("auditor", "is_auditor"));
    expect((await context("staf")).auditor).toBe(false);
    expect((await context("admin")).auditor).toBeNull();
  });

  it("memeriksa wakil pengusul hanya untuk Manager dan Kepala Divisi", async () => {
    const manajer = await context("manajer");

    expect(manajer.unit_approver).toBe(await single("manajer", "is_unit_approver"));
    expect((await context("staf")).unit_approver).toBeNull();
    expect((await context("admin")).unit_approver).toBeNull();
  });

  it("cakupan admin hanya untuk Super Admin yang punya cakupan", async () => {
    expect((await context("adminunit")).admin_scope).toMatchObject({ node_id: nodes.GRUP });
    expect((await context("admin")).admin_scope).toBeNull();
    expect((await context("manajer")).admin_scope).toBeNull();
  });

  it("penugasan organisasi terbaca", async () => {
    expect((await context("manajer")).has_assignment).toBe(true);
    expect((await context("tanpa")).has_assignment).toBe(false);
  });

  it("profil dan role sama dengan baris profilnya", async () => {
    const c = await context("manajer");

    expect(c.profile).toEqual({ full_name: "Manajer Uji", role: "manager", is_active: true });
  });
});
