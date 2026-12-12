import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

/** Migration 20270119000000: the master position "Kepala Divisi" is recreated when missing and offered at every node; nothing else is touched. */
describe("restore the Kepala Divisi master position", () => {
  let t: TestDb;
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/20270119000000_restore_kepala_divisi_position.sql"), "utf8");

  beforeAll(async () => {
    t = await createTestDb();
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const offered = async () => (await t.admin<{ n: string }>("select count(*)::text n from public.node_positions np join public.positions p on p.id = np.position_id where lower(btrim(p.name)) = 'kepala divisi'"))[0].n;

  it("recreates a deleted position and offers it at every node with the Kepala Divisi access; running it again changes nothing", async () => {
    await t.admin("delete from public.node_positions where position_id in (select id from public.positions where lower(btrim(name)) = 'kepala divisi')");
    await t.admin("delete from public.positions where lower(btrim(name)) = 'kepala divisi'");
    expect(await offered()).toBe("0");

    const others = (await t.admin<{ n: string }>("select count(*)::text n from public.node_positions"))[0].n;
    const nodes = (await t.admin<{ n: string }>("select count(*)::text n from public.org_nodes"))[0].n;

    await t.db.exec(sql);

    expect(await offered()).toBe(nodes);
    expect((await t.admin<{ r: string }>("select distinct np.app_role::text r from public.node_positions np join public.positions p on p.id = np.position_id where lower(btrim(p.name)) = 'kepala divisi'")).map((x) => x.r)).toEqual(["kepala_divisi"]);
    expect(Number((await t.admin<{ n: string }>("select count(*)::text n from public.node_positions"))[0].n)).toBe(Number(others) + Number(nodes));

    await t.db.exec(sql);
    expect(await offered()).toBe(nodes);
    expect((await t.admin<{ n: string }>("select count(*)::text n from public.positions where lower(btrim(name)) = 'kepala divisi'"))[0].n).toBe("1");
  });
});
