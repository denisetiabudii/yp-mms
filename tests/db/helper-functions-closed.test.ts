import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type TestDb } from "./harness";

/** Migrasi 20270226000000: fungsi bantu internal tidak dapat dipanggil pengguna, tetapi aturan yang memakainya tetap berjalan. */
describe("fungsi bantu internal ditutup", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
    ]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  it("pengguna login tidak dapat meminta daftar anggota unit atau kuorum rapat", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      await q("select set_config('request.jwt.claims', $1, true)", [claims(u.mgr, Math.floor(Date.now() / 1000) + 10)]);
      await q("set local role authenticated");

      for (const call of [
        `select public.meeting_node_users('${org.PRG}')`,
        `select public.parent_node_users('${org.PRG}')`,
        `select * from public.meeting_ancestor_nodes('${org.PRG}')`,
        `select * from public.meeting_parent_quorum('${u.mgr}')`,
      ]) {
        await q("savepoint s");
        await expect(q(call), call).rejects.toMatchObject({ code: "42501" });
        await q("rollback to savepoint s");
      }
    });
  });

  it("aturan kuorum tetap berjalan lewat pemicu: rapat dapat dibuat", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      await q("select set_config('request.jwt.claims', $1, true)", [claims(u.mgr, Math.floor(Date.now() / 1000) + 10)]);
      await q("set local role authenticated");

      const id = (await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat Pemicu', 'Tujuan', 'koordinasi', $1, 'internal', 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $2, null, null, '{}'::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, u.leader],
      ))[0].id;

      expect(id).toMatch(/^[0-9a-f-]{36}$/);
    });
  });
});
