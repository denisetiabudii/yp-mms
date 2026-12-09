import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type Query, type TestDb } from "./harness";

/**
 * A4: one behavioural RLS check over EVERY public table, discovered from the catalog (a new table is covered automatically).
 *  1. Every table has RLS on; the anonymous role has no privilege at all.
 *  2. Direct client writes are granted only on the administration allowlist below; there, a non-admin changes nothing.
 *  3. Without a valid session (no user, or anonymous) no table returns a row, although every table holds data.
 */
const DIRECT_WRITE_ALLOWLIST = ["app_settings", "meeting_types", "org_nodes", "positions", "user_assignments"];

describe("RLS behaviour on every public table", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let tables: string[] = [];

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
    ]);
    tables = ((await t.db.query<{ n: string }>("select c.relname n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by 1")).rows).map((r) => r.n);

    // Some data in the main workflow tables (as owner, persisted), so "no rows" means "filtered", not "empty".
    const type = (await t.admin<{ id: string }>("select id from public.meeting_types limit 1"))[0].id;
    const meeting = (await t.admin<{ id: string }>(
      `insert into public.meetings (title, meeting_type_id, org_node_id, classification, status, mode, location, starts_at, ends_at, leader_id, created_by)
       values ('Rapat RLS', $1, $2, 'umum', 'dijadwalkan', 'luring', 'R', now() + interval '3 days', now() + interval '3 days 1 hour', $3, $3) returning id`, [type, org.PRG, u.mgr]))[0].id;

    await t.admin("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [meeting, u.staff]);
    await t.admin("insert into public.meeting_agendas (meeting_id, position, topic) values ($1, 1, 'Pembukaan')", [meeting]);
    const action = (await t.admin<{ id: string }>(
      "insert into public.action_items (title, meeting_id, pic_id, deadline_at, priority, status, progress, verifier_id, created_by) values ('Tugas RLS', $1, $2, now() + interval '5 days', 'normal', 'belum_dimulai', 0, $3, $3) returning id",
      [meeting, u.staff, u.mgr]))[0].id;

    await t.admin("insert into public.notifications (recipient_id, kind, entity_type, action_id, message) values ($1, 'tugas-baru', 'action', $2, 'uji')", [u.staff, action]);
    await t.admin("select public.write_audit('Uji', 'Uji', 'Data', 'Baris audit')");
  }, 180_000);

  afterAll(async () => {
    await t.db.close();
  });

  const codeOf = async (q: Query, sql: string) => {
    await q("savepoint s");
    try {
      const rows = await q<{ n: number }>(sql);

      await q("release savepoint s");
      return rows;
    } catch (error) {
      await q("rollback to savepoint s");
      return (error as { code?: string }).code ?? "?";
    }
  };

  it("discovers the whole schema", () => {
    expect(tables.length).toBeGreaterThanOrEqual(41);
    expect(tables).toEqual(expect.arrayContaining(["meetings", "meeting_minutes", "action_items", "audit_logs", "attachments", "teams", "audit_viewers"]));
  });

  it("every table has RLS enabled and anon holds no privilege on any table", async () => {
    const rows = (await t.db.query<{ n: string; rls: boolean; anon: boolean }>(
      `select c.relname n, c.relrowsecurity rls,
              has_table_privilege('anon', c.oid, 'SELECT') or has_table_privilege('anon', c.oid, 'INSERT') or has_table_privilege('anon', c.oid, 'UPDATE') or has_table_privilege('anon', c.oid, 'DELETE') anon
         from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')`)).rows;

    expect(rows.filter((r) => !r.rls).map((r) => r.n)).toEqual([]);
    expect(rows.filter((r) => r.anon).map((r) => r.n)).toEqual([]);
  });

  it("direct client writes exist only on the administration allowlist", async () => {
    const rows = (await t.db.query<{ n: string }>(
      `select c.relname n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
          and (has_table_privilege('authenticated', c.oid, 'INSERT') or has_table_privilege('authenticated', c.oid, 'UPDATE') or has_table_privilege('authenticated', c.oid, 'DELETE'))
        order by 1`)).rows;

    expect(rows.map((r) => r.n)).toEqual(DIRECT_WRITE_ALLOWLIST);
  });

  it("on the allowlist, a non-admin user with a valid session changes nothing", async () => {
    await t.as({ id: u.staff }, async (q) => {
      for (const table of DIRECT_WRITE_ALLOWLIST) {
        const before = await t.db.query<{ n: number }>(`select count(*)::int n from public.${table}`);
        const updated = await codeOf(q, `with x as (update public.${table} set ${table === "user_assignments" ? "org_node_id = org_node_id" : table === "app_settings" ? "value = value" : "name = name"} returning 1) select count(*)::int n from x`);
        const deleted = await codeOf(q, `with x as (delete from public.${table} returning 1) select count(*)::int n from x`);

        expect(typeof updated === "string" || updated[0].n === 0, `${table} update`).toBe(true);
        expect(typeof deleted === "string" || deleted[0].n === 0, `${table} delete`).toBe(true);
        expect((await t.db.query<{ n: number }>(`select count(*)::int n from public.${table}`)).rows[0].n, table).toBe(before.rows[0].n);
      }
    });
  });

  it("without a valid session, no table returns a row (anonymous, and signed-in role without a user)", async () => {
    const populated: string[] = [];

    for (const table of tables) if ((await t.db.query<{ n: number }>(`select count(*)::int n from public.${table}`)).rows[0].n > 0) populated.push(table);

    expect(populated.length).toBeGreaterThanOrEqual(8);

    const probe = async (q: Query, label: string) => {
      for (const table of populated) {
        const result = await codeOf(q, `select count(*)::int n from public.${table}`);

        expect(typeof result === "string" ? 0 : result[0].n, `${label} ${table}`).toBe(0);
      }
    };

    await t.as(null, (q) => probe(q, "anon"));
    // Signed-in role, but the user does not exist (no profile, no valid session).
    await t.as({ id: "00000000-0000-4000-8000-00000000dead" }, (q) => probe(q, "no-user"));
  });
});
