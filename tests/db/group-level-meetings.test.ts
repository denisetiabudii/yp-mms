import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20270117000000: the parent group can own a meeting; rights to create stay with the managing roles assigned at the group. */
describe("group-level meetings", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let groupMeeting = "";

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gmgr", role: "manager", assignments: [[org.GRUP, "Manager"]] }, // Manager at the group node
      { key: "gstaff", role: "staff", assignments: [[org.GRUP, "Staff"]] },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "lazMgr", role: "manager", assignments: [[org.LAZ, "Manager"]] },
      { key: "lazStaff", role: "staff", assignments: [[org.LAZ, "Staff"]] },
      { key: "prgStaff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "wkfStaff", role: "staff", assignments: [[org.WKF, "Staff"]] },
    ]);

    const type = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;

    groupMeeting = (await t.admin<{ id: string }>(
      `with created as (
         insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, created_by)
         values ('Rapat Grup', $1, $2, 'umum', now() + interval '1 day', now() + interval '1 day 2 hours', $3, $3) returning id
       ), owned as (insert into public.meeting_managers (meeting_id, user_id) select id, $3 from created)
       select id from created`,
      [type, org.GRUP, u.gmgr],
    ))[0].id;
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
  const sees = async (q: Query, who: string) => {
    await become(q, who);

    return (await q("select id from public.meetings where id = $1", [groupMeeting])).length === 1;
  };
  const canCreate = async (q: Query, who: string, node: string) => {
    await become(q, who);

    return (await q<{ ok: boolean }>("select public.can_create_meeting_at($1) as ok", [node]))[0].ok;
  };

  it("the group can own a meeting; it is numbered with the group code", async () => {
    const row = (await t.admin<{ meeting_number: string }>("select meeting_number from public.meetings where id = $1", [groupMeeting]))[0];

    expect(row.meeting_number).toMatch(/^YP\/[A-Z]+\/UMUM\/001\//);
    expect(row.meeting_number.split("/")[1]).toBe((await t.admin<{ code: string | null }>("select code from public.org_nodes where id = $1", [org.GRUP]))[0].code ?? "GRP");
  });

  it("only the managing roles assigned at the group may create there; unit managers, staff, and the CEO may not", async () => {
    await t.as({ id: u.gmgr }, async (q) => {
      expect(await canCreate(q, "gmgr", org.GRUP)).toBe(true);
      expect(await canCreate(q, "gmgr", org.LAZ)).toBe(true); // role scope goes down
      expect(await canCreate(q, "lazMgr", org.GRUP)).toBe(false); // a unit manager does not reach up
      expect(await canCreate(q, "gstaff", org.GRUP)).toBe(false);
      expect(await canCreate(q, "ceo", org.GRUP)).toBe(false);
    });
  });

  it("an Umum group meeting is seen at the group only until units are included; included units see it, others do not", async () => {
    await t.as({ id: u.gmgr }, async (q) => {
      expect(await sees(q, "gstaff")).toBe(true);
      expect(await sees(q, "lazStaff")).toBe(false);
      expect(await sees(q, "wkfStaff")).toBe(false);

      await become(q, "gmgr");
      await q("select public.meeting_set_scope_nodes($1, array[$2]::uuid[])", [groupMeeting, org.LAZ]);

      expect(await sees(q, "lazStaff")).toBe(true);
      expect(await sees(q, "prgStaff")).toBe(false); // the department below the included unit is not included by itself
      expect(await sees(q, "wkfStaff")).toBe(false);
    });
  });

  it("there is no parent-user requirement for a group meeting", async () => {
    expect(await t.admin("select * from public.meeting_parent_quorum($1)", [groupMeeting])).toHaveLength(0);
  });
});
