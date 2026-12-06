import { createHmac } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRequestContext, signRequestContext } from "@/lib/audit-context-core";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261211000000: audit metadata comes from a server-signed context, never from the database's own request headers
 * or a client-supplied value. In-memory PostgreSQL; each test is rolled back. This is NOT Supabase.
 */
describe("audit request context", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let secret: string;

  beforeAll(async () => {
    t = await createTestDb();
    const org = await t.orgNodes();

    u = await t.seedUsers([
      { key: "admin", role: "super_admin", assignments: [[org.PRG, "Manager"]] },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
    ]);
    secret = ((await t.db.query("select public.audit_context_secret() as s")).rows[0] as { s: string }).s;
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const chrome = { device: "desktop", os: "Windows", browser: "Chrome 131", country: "ID", region: "JK", city: "Jakarta" } as const;
  const headersWith = (value: string | null) => JSON.stringify({ "user-agent": "node", ...(value === null ? {} : { "x-yp-context": value }) });

  /** A sign-in event written the way the application writes it, with the given request headers. */
  async function writeAs(q: Query, who: string, value: string | null) {
    await q("reset role");
    await q("select set_config('request.headers', $1, true)", [headersWith(value)]);
    await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(who, Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
    await q("select public.audit_session('masuk')");
    await q("reset role");

    return (await q<{ source: unknown }>("select source from public.audit_logs where action = 'Masuk' order by id desc limit 1"))[0].source;
  }

  it("the database HMAC equals the standard HMAC-SHA256, including keys longer than one block", async () => {
    for (const key of ["kunci", secret, "k".repeat(70), ""]) {
      const row = (await t.db.query("select public.audit_hmac_sha256($1, $2) as h", [key, "payload-uji"])).rows[0] as { h: string };

      expect(row.h, `key length ${key.length}`).toBe(createHmac("sha256", key).update("payload-uji").digest("hex"));
    }
  });

  it("stores device, system, browser and approximate location from a validly signed context", async () => {
    const source = await t.as({ id: u.mgr }, (q) => writeAs(q, u.mgr, signRequestContext(chrome, secret)));

    expect(source).toEqual({ v: 2, device: "desktop", os: "Windows", browser: "Chrome 131", location: { country: "ID", region: "JK", city: "Jakarta" } });
  });

  it("records an explicit 'unknown' location instead of guessing", async () => {
    const source = await t.as({ id: u.mgr }, (q) => writeAs(q, u.mgr, signRequestContext({ device: "mobile", os: "Android 14", browser: "Chrome 131" }, secret)));

    expect(source).toMatchObject({ device: "mobile", location: "unknown" });
  });

  it("ignores contexts that are unsigned, tampered, signed with another key, expired, or garbled", async () => {
    const good = signRequestContext(chrome, secret);
    const [payload] = good.split(".");
    const forged = Buffer.from(JSON.stringify({ ...chrome, city: "Palsu", iat: Math.floor(Date.now() / 1000) }), "utf8").toString("base64url");
    const cases: [string, string | null][] = [
      ["no header", null],
      ["unsigned", payload],
      ["tampered payload", `${forged}.${good.split(".")[1]}`],
      ["other key", signRequestContext(chrome, "kunci-lain-yang-salah")],
      ["expired", signRequestContext(chrome, secret, Math.floor(Date.now() / 1000) - 3600)],
      ["garbled", "%%%.zzzz"],
    ];

    for (const [name, value] of cases) expect(await t.as({ id: u.mgr }, (q) => writeAs(q, u.mgr, value)), name).toBeNull();
  });

  it("whitelists values and bounds their length", async () => {
    const source = (await t.as({ id: u.mgr }, (q) => writeAs(q, u.mgr, signRequestContext({ ...chrome, device: "toaster" as never, os: "x".repeat(500), browser: "<script>", country: "indonesia" }, secret)))) as Record<string, unknown>;

    expect(source.device).toBe("unknown");
    expect((source.os as string).length).toBeLessThanOrEqual(40);
    expect(source.location).toBe("unknown"); // a country that is not a two-letter code is not trusted
    // Nothing beyond the whitelisted keys is ever stored (no address, coordinates or raw headers).
    expect(Object.keys(source).sort()).toEqual(["browser", "device", "location", "os", "v"]);
  });

  it("the key and its helpers are not reachable by signed-in users or anonymous requests", async () => {
    await t.as({ id: u.admin }, async (q) => {
      for (const sql of ["select public.audit_context_secret()", "select public.audit_hmac_sha256('a', 'b')", "select public.audit_request_context()", "select * from public.audit_context_key"]) {
        await q("savepoint s");
        await expect(q(sql), sql).rejects.toMatchObject({ code: "42501" });
        await q("rollback to savepoint s");
      }
    });
    expect(((await t.db.query("select has_function_privilege('service_role', 'public.audit_context_secret()', 'execute') as ok")).rows[0] as { ok: boolean }).ok).toBe(true);
    expect(((await t.db.query("select has_table_privilege('service_role', 'public.audit_context_key', 'select') as ok")).rows[0] as { ok: boolean }).ok).toBe(false);
  });

  it("builds the context from a browser request and trusts geolocation only where the platform sets it", () => {
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const get = (name: string) => ({ "user-agent": ua, "x-vercel-ip-country": "ID", "x-vercel-ip-country-region": "JK", "x-vercel-ip-city": "Jakarta" } as Record<string, string>)[name] ?? null;

    expect(buildRequestContext(get, true)).toEqual({ device: "desktop", os: "Windows", browser: "Chrome 131", country: "ID", region: "JK", city: "Jakarta" });
    // Off Vercel a client could send these headers itself: ignored.
    expect(buildRequestContext(get, false)).toEqual({ device: "desktop", os: "Windows", browser: "Chrome 131" });
  });
});
