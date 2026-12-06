import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20261220000000: read-only system health for the Super Admin. In-memory PostgreSQL (no cron/storage schemas here). */
describe("system health", () => {
  let t: TestDb;
  let u: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    u = await t.seedUsers([{ key: "admin", role: "super_admin" }, { key: "mgr", role: "manager" }]);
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

  it("only the Super Admin may call it; it reports RLS on every public table and an index entry for every meeting, and no business data", async () => {
    await t.as({ id: u.admin }, async (q) => {
      await become(q, "mgr");
      await q("savepoint s");
      await expect(q("select public.system_health()")).rejects.toMatchObject({ code: "42501" });
      await q("rollback to savepoint s");
      await become(q, "admin");

      const [{ h }] = await q<{ h: { rls: { tables: number; without_rls: string[] }; search: { meetings: number; indexed: number }; cron: { installed: boolean }; storage: { attachments_bucket: boolean }; realtime: string[] } }>("select public.system_health() as h");

      expect(h.rls.without_rls, "every public table has RLS").toEqual([]);
      expect(h.rls.tables).toBeGreaterThan(30);
      expect(h.search.meetings).toBe(h.search.indexed);
      expect(h.cron.installed).toBe(false); // not available in the in-memory database
      expect(h.storage.attachments_bucket).toBe(false);
      expect(Object.keys(h).sort()).toEqual(["cron", "realtime", "rls", "scheduled_notifications_24h", "search", "storage"]);
    });
  });
});
