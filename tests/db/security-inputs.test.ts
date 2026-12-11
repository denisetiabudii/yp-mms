import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

/** Injection attempts through the real database functions: text stays text, nothing else changes, search does not widen. */
describe("hostile input through the database", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  const PAYLOADS = [
    "'; drop table public.meetings; --",
    "' or '1'='1",
    "x'); update public.profiles set role = 'super_admin'; --",
    '<script>alert(1)</script>',
    '"><img src=x onerror=alert(1)>',
    "=HYPERLINK(\"http://evil.example\",\"klik\")",
    "%' ; select pg_sleep(5); --",
    "Robert\\'); delete from public.audit_logs; --",
  ];

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "other", role: "staff", assignments: [[org.WKF, "Staff"]] },
    ]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const create = "select public.meeting_create(null, $1, $1, 'rutin', $2, 'rahasia', 'luring', $1, null, now() + interval '1 day', now() + interval '2 day', $3, null, null, '{}'::uuid[], jsonb_build_array(jsonb_build_object('topic', $1::text))) as id";

  it.each(PAYLOADS)("stores %s as plain text and changes nothing else", async (payload) => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = (await q<{ id: string }>(create, [payload, org.PRG, u.mgr]))[0].id;

      expect((await q<{ title: string }>("select title from public.meetings where id = $1", [id]))[0].title).toBe(payload.trim());
      await q("reset role");
      expect((await q<{ n: number }>("select count(*)::int as n from public.profiles where role = 'super_admin'"))[0].n).toBe(0);
      expect(await q("select to_regclass('public.meetings') as t")).toEqual([{ t: "meetings" }]);
    });
  });

  it.each(["' or '1'='1", "%", "_%_", "') or true; --", "a' union select title from public.meetings --"])("searching with %s never shows another person's confidential meeting", async (term) => {
    await t.as({ id: u.mgr }, async (q) => {
      await q(create, ["Judul sangat rahasia", org.PRG, u.mgr]);
      await q("reset role");
      await q("select set_config('request.jwt.claim.sub', $1, true)", [u.other]);
      await q("select set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'authenticated', 'iat', extract(epoch from now())::int + 10, 'session_id', '5e551004-' || substr($1::text, 10), 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::int + 10)))::text, true)", [u.other]);
      await q("set local role authenticated");

      expect(await q("select id from public.meetings where title ilike $1", [`%${term}%`])).toHaveLength(0);
    });
  });

  it("oversized and malformed values are refused", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      for (const [title, url] of [["x".repeat(5000), null], ["Judul", "javascript:alert(1)"], ["Judul", "data:text/html,<script>1</script>"]]) {
        await q("savepoint s");
        await expect(
          q("select public.meeting_create(null, $1, null, 'rutin', $2, 'internal', 'daring', null, $3, now() + interval '1 day', now() + interval '2 day', $4, null, null, '{}'::uuid[], '[{\"topic\":\"A\"}]')", [title, org.PRG, url, u.mgr]),
        ).rejects.toMatchObject({ code: "22023" });
        await q("rollback to savepoint s");
      }
    });
  });
});
