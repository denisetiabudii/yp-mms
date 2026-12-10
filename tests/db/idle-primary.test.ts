import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20261231000000: idle primaries are flagged (never deactivated), replacements become primary, inactive names. */
describe("idle primary managers and replacements", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let meeting = "";
  let secret = "";

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "owner", role: "manager", name: "Pemilik Rapat", assignments: [[org.PRG, "Manager"]] },
      { key: "older", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "heir", role: "manager", assignments: [[org.PRG, "Manager"]] },
    ]);

    const type = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;
    const mk = async (cls: string, title: string) =>
      (await t.admin<{ id: string }>(
        `with created as (
           insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, created_by)
           values ($4, $1, $2, $5::text::public.meeting_classification, now() + interval '1 day', now() + interval '1 day 2 hours', $3, $3) returning id
         ), owned as (insert into public.meeting_managers (meeting_id, user_id) select id, $3 from created)
         select id from created`,
        [type, org.PRG, u.owner, title, cls],
      ))[0].id;

    meeting = await mk("internal", "Judul Dalam");
    secret = await mk("rahasia", "Judul Rahasia");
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
  const idle = async (q: Query, who: string, days: number) => {
    await q("reset role");
    await q("insert into public.user_activity (user_id, last_seen_at) values ($1, now() - make_interval(days => $2)) on conflict (user_id) do update set last_seen_at = excluded.last_seen_at, idle_notified_at = null", [who, days]);
  };
  const listed = async (q: Query) => (await q<{ primary_status: string }>("select * from public.admin_orphaned_meetings()")).map((r) => r.primary_status);

  it("an idle primary is listed and reported once, stays active, and is cleared by opening the app", async () => {
    await t.as({ id: u.admin }, async (q) => {
      await idle(q, u.owner, 3);
      await become(q, u.admin);
      expect(await listed(q)).toHaveLength(0); // under the 7-day limit

      await idle(q, u.owner, 10);
      expect((await q<{ n: number }>("select public.notify_idle_primaries() as n"))[0].n).toBe(1);
      expect((await q<{ n: number }>("select public.notify_idle_primaries() as n"))[0].n).toBe(0);
      expect((await q<{ a: boolean }>("select is_active as a from public.profiles where id = $1", [u.owner]))[0].a).toBe(true);

      await become(q, u.admin);
      const statuses = await listed(q);

      expect(statuses).toHaveLength(2);
      expect(statuses[0]).toContain("tidak membuka aplikasi lebih dari 7 hari");
      const message = (await q<{ message: string }>("select message from public.notifications where entity_type = 'akses'"))[0].message;

      expect(message).toContain("Penanggung jawab utama Pemilik Rapat");
      expect(message).not.toContain("Judul");

      await become(q, u.owner);
      await q("select public.touch_last_seen()");
      await become(q, u.admin);
      expect(await listed(q)).toHaveLength(0);
    });
  });

  it("only a Super Admin changes the limit", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("savepoint s");
      await expect(q("select public.admin_set_primary_idle_days(3)")).rejects.toMatchObject({ code: "42501" });
      await q("rollback to savepoint s");
      await become(q, u.admin);
      await q("select public.admin_set_primary_idle_days(30)");
      expect((await q<{ d: number }>("select public.primary_idle_days() as d"))[0].d).toBe(30);
    });
  });

  it("the replacement named at deactivation becomes primary even when an older manager exists", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("select public.meeting_add_manager($1, $2)", [meeting, u.older]);
      await become(q, u.admin);
      await q("select public.admin_deactivate_with_replacement($1, $2::jsonb)", [u.owner, JSON.stringify([{ meeting_id: secret, user_id: u.heir }])]);
      await q("reset role");
      expect((await q<{ user_id: string }>("select user_id from public.meeting_managers where meeting_id = $1 and is_primary", [secret])).map((r) => r.user_id)).toEqual([u.heir]);

      await become(q, u.heir);
      expect((await q<{ ok: boolean }>("select public.is_primary_manager($1) as ok", [secret]))[0].ok).toBe(true);
    });
  });

  it("names of inactive accounts stay readable to those who manage access", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("select public.meeting_add_manager($1, $2)", [meeting, u.older]);
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.older]);
      await become(q, u.owner);
      const rows = await q<{ user_id: string; is_active: boolean }>("select * from public.meeting_people_names($1)", [meeting]);

      expect(rows.find((r) => r.user_id === u.older)?.is_active).toBe(false);
    });
  });
});
