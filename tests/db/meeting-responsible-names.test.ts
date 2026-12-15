import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

describe("nama penanggung jawab rapat terlihat oleh yang boleh melihat rapat", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let meeting = "";

  beforeAll(async () => {
    t = await createTestDb();
    const org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "second", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "member", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "outsider", role: "staff", assignments: [[org.WKF, "Staff"]] },
    ]);
    const [type] = await t.admin<{ id: string }>("select id from public.meeting_types limit 1");
    const [row] = await t.admin<{ id: string }>(
      `insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, created_by)
       values ('Rapat Internal Uji', $1, $2, 'internal', now() + interval '1 day', now() + interval '1 day 1 hour', $3, $3) returning id`,
      [type.id, org.PRG, u.mgr],
    );

    meeting = row.id;
    await t.admin("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [meeting, u.member]);
    await t.admin("insert into public.meeting_managers (meeting_id, user_id, is_primary) values ($1, $2, true), ($1, $3, false) on conflict do nothing", [meeting, u.mgr, u.second]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const names = (who: string) => t.as({ id: u[who] }, (q) => q<{ full_name: string; is_primary: boolean }>("select * from public.meeting_responsible_names($1)", [meeting]));

  it("peserta biasa yang tidak mengelola tetap melihat nama penanggung jawab, utama lebih dulu", async () => {
    const rows = await names("member");

    expect(rows).toHaveLength(2);
    expect(rows[0].is_primary).toBe(true);
    expect(rows[1].is_primary).toBe(false);
  });

  it("nama orang di rapat terbaca oleh peserta, dan tidak oleh yang tidak boleh melihat rapat", async () => {
    const asMember = await t.as({ id: u.member }, (q) => q<{ user_id: string; full_name: string }>("select * from public.meeting_viewer_names($1)", [meeting]));
    const asOutsider = await t.as({ id: u.outsider }, (q) => q("select * from public.meeting_viewer_names($1)", [meeting]));

    expect(asMember.map((r) => r.user_id)).toEqual(expect.arrayContaining([u.mgr, u.member]));
    expect(asOutsider).toEqual([]);
  });

  it("yang tidak boleh melihat rapat tidak mendapat apa pun, dan daftar aslinya tetap tertutup bagi peserta", async () => {
    expect(await names("outsider")).toEqual([]);
    expect(await t.as({ id: u.member }, (q) => q("select * from public.meeting_managers"))).toEqual([]);
  });
});
