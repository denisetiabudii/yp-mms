import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

const FILE = "20261228000000_primary_manager_edit_grants.sql";

/** The migration must apply to a database that ALREADY has meetings and managers (it failed on such a database once). */
describe("upgrading a database with data to the primary-manager rules", () => {
  let t: TestDb;

  afterAll(async () => {
    await t.db.close();
  });

  it("applies and marks the creator of each meeting as primary", async () => {
    t = await createTestDb({ before: FILE });
    const org = await t.orgNodes();
    const u = await t.seedUsers([
      { key: "owner", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "second", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "admin", role: "super_admin" },
    ]);
    const type = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;

    for (const cls of ["rahasia", "internal"]) {
      await t.admin(
        `with created as (
           insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, created_by)
           values ('Lama ' || $4::text, $1, $2, $4::text::public.meeting_classification, now() + interval '1 day', now() + interval '1 day 2 hours', $3, $3) returning id
         ), people as (
           select id, unnest(array[$5::uuid, $3::uuid]) as user_id from created
         )
         insert into public.meeting_managers (meeting_id, user_id) select id, user_id from people`,
        [type, org.PRG, u.owner, cls, u.second],
      );
    }

    await t.db.exec(readFileSync(join(process.cwd(), "supabase", "migrations", FILE), "utf8"));

    const rows = await t.admin<{ user_id: string }>("select user_id from public.meeting_managers where is_primary");

    expect(rows.map((r) => r.user_id)).toEqual([u.owner, u.owner]);

    // 20261229000000: old meetings whose primary is already unavailable are reported once to the Super Admin.
    await t.admin("update public.profiles set is_active = false where id = $1", [u.owner]);
    await t.db.exec(readFileSync(join(process.cwd(), "supabase", "migrations", "20261229000000_primary_cancel_and_coordination.sql"), "utf8"));

    const told = await t.admin<{ message: string }>("select message from public.notifications where entity_type = 'akses'");

    expect(told).toHaveLength(1);
    expect(told[0].message).toContain("2 rapat perlu koordinasi");
  }, 120_000);
});
