import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

/** Migration 20270116000000: global alerts (temporary access, unavailable or idle primary) reach the Super Admin Grup only. */
describe("global alerts go to the Super Admin Grup, not to unit Super Admins", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let meeting = "";

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gsa", role: "super_admin" },
      { key: "gsa2", role: "super_admin" },
      { key: "usa", role: "super_admin" }, // Super Admin Unit
      { key: "owner", role: "manager", name: "Pemilik Rapat", assignments: [[org.PRG, "Manager"]] },
      { key: "asker", role: "staff", assignments: [[org.PRG, "Staff"]] },
    ]);
    await t.admin("insert into public.admin_scopes (user_id, org_node_id) values ($1, $2)", [u.usa, org.LAZ]);

    const type = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;

    meeting = (await t.admin<{ id: string }>(
      `with created as (
         insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, created_by)
         values ('Rapat Uji', $1, $2, 'internal', now() + interval '1 day', now() + interval '1 day 2 hours', $3, $3) returning id
       ), owned as (insert into public.meeting_managers (meeting_id, user_id) select id, $3 from created)
       select id from created`,
      [type, org.PRG, u.owner],
    ))[0].id;
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const recipients = async () => (await t.admin<{ recipient_id: string }>("select distinct recipient_id from public.notifications where entity_type = 'akses'")).map((r) => r.recipient_id).sort();
  const clear = () => t.admin("delete from public.notifications where entity_type = 'akses'");
  const groupOnly = () => [u.gsa, u.gsa2].sort();

  it("a temporary-access request notifies the group Super Admins only", async () => {
    await clear();
    await t.admin("insert into public.temp_access (requester_id, meeting_id, reason) values ($1, $2, 'Perlu menyelesaikan notulen')", [u.asker, meeting]);

    expect(await recipients()).toEqual(groupOnly());
  });

  it("an unavailable primary manager (deactivated) notifies the group Super Admins only", async () => {
    await clear();
    await t.admin("update public.profiles set is_active = false where id = $1", [u.owner]);

    expect(await recipients()).toEqual(groupOnly());
    await t.admin("update public.profiles set is_active = true where id = $1", [u.owner]);
  });

  it("an idle primary manager notifies the group Super Admins only", async () => {
    await clear();
    await t.admin("insert into public.user_activity (user_id, last_seen_at) values ($1, now() - interval '10 days') on conflict (user_id) do update set last_seen_at = excluded.last_seen_at, idle_notified_at = null", [u.owner]);

    expect((await t.admin<{ n: number }>("select public.notify_idle_primaries() as n"))[0].n).toBe(1);
    expect(await recipients()).toEqual(groupOnly());
  });
});
