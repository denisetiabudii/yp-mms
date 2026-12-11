import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20270105000000: a sign-in only lasts a few hours; after that every request is refused until the user signs in again. */
describe("session maximum age", () => {
  let t: TestDb;
  let u: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "staff", role: "staff" },
    ]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const HOUR = 3600;
  const now = () => Math.floor(Date.now() / 1000);
  const signedInHoursAgo = async (q: Query, who: string, hours: number) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(who, now() - Math.round(hours * HOUR))]);
    await q("set local role authenticated");

    return (await q<{ ok: boolean }>("select public.is_session_valid() ok"))[0].ok;
  };
  const codeOf = async (q: Query, sql: string, params: unknown[] = []) => {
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

  it("the default limit is 8 hours since sign-in", async () => {
    await t.as({ id: u.staff }, async (q) => {
      expect(await signedInHoursAgo(q, u.staff, 0.1)).toBe(true);
      expect(await signedInHoursAgo(q, u.staff, 7.5)).toBe(true);
      expect(await signedInHoursAgo(q, u.staff, 8.5)).toBe(false);
      expect(await signedInHoursAgo(q, u.staff, 30)).toBe(false);
    });
  });

  it("the Super Admin changes the limit (1-72 hours, audited); others cannot; the new limit applies at once", async () => {
    await t.as({ id: u.staff }, async (q) => {
      await signedInHoursAgo(q, u.staff, 0);
      expect(await codeOf(q, "select public.admin_set_session_max_hours(2)")).toBe("42501");
    });

    await t.as({ id: u.admin }, async (q) => {
      await signedInHoursAgo(q, u.admin, 0);
      expect(await codeOf(q, "select public.admin_set_session_max_hours(0)")).toBe("22023");
      expect(await codeOf(q, "select public.admin_set_session_max_hours(73)")).toBe("22023");
      expect(await codeOf(q, "select public.admin_set_session_max_hours(2)")).toBe("ok");
      await q("reset role");

      const audit = await q<{ action: string }>("select action from public.audit_logs where object_label = 'Batas umur sesi'");

      expect(audit).toHaveLength(1);
      expect(await signedInHoursAgo(q, u.staff, 1)).toBe(true);
      expect(await signedInHoursAgo(q, u.staff, 3)).toBe(false);
    });
  });
});
