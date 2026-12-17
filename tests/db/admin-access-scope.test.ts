import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrasi 20270222000000: Super Admin unit lain tidak dapat diberi akses; yang seunit, di atas, di bawah, dan Grup dapat. */
describe("izin akses untuk akun admin mengikuti unit", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "grup", role: "super_admin" },
      { key: "rekan", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "luar", role: "staff", assignments: [[org.WKF, "Staff"]] },
      { key: "seunit", role: "super_admin" },
      { key: "lain", role: "super_admin" },
    ]);
    const unitOf = async (node: string) => (await t.admin<{ id: string }>("select parent_id as id from public.org_nodes where id = $1", [node]))[0].id;

    await t.admin("insert into public.admin_scopes (user_id, org_node_id) values ($1, $2)", [u.seunit, await unitOf(org.PRG)]);
    await t.admin("insert into public.admin_scopes (user_id, org_node_id) values ($1, $2)", [u.lain, org.WKF]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(who, Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
  };

  it("daftar pilihan dan pemberian akses menolak Super Admin unit lain", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      await become(q, u.mgr);
      const [{ id }] = await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat Admin', 'Tujuan', 'koordinasi', $1, 'internal', 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $2, null, null, '{}'::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, u.leader],
      );
      const listed = (await q<{ id: string }>("select id from public.meeting_shareable_admins($1)", [id])).map((r) => r.id);

      expect(listed.sort()).toEqual([u.grup, u.seunit].sort());
      await q("savepoint s");
      await expect(q("select public.meeting_grant_access($1, $2, null)", [id, u.lain])).rejects.toMatchObject({ code: "22023" });
      await q("rollback to savepoint s");
      await q("select public.meeting_grant_access($1, $2, null)", [id, u.seunit]);
      await q("select public.meeting_grant_access($1, $2, null)", [id, u.grup]);
    });
  });

  it("pegawai biasa di luar unit ditolak database; yang seunit dapat (migrasi 20270223000000)", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      await become(q, u.mgr);
      const [{ id }] = await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat Pegawai', 'Tujuan', 'koordinasi', $1, 'internal', 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $2, null, null, '{}'::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, u.leader],
      );

      await q("savepoint s");
      await expect(q("select public.meeting_grant_access($1, $2, null)", [id, u.luar])).rejects.toMatchObject({ code: "22023" });
      await q("rollback to savepoint s");
      await q("select public.meeting_grant_access($1, $2, null)", [id, u.rekan]);
    });
  });
});
