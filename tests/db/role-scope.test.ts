import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20270106000000 (Tahap B2): role-based rights follow the position of each assignment, not the highest role everywhere. */
describe("role scope per assignment", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let progMeeting = "";
  let finMeeting = "";

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "owner", role: "manager", assignments: [[org.PRG, "Manager"], [org.KEU, "Manager"]] },
      // Manager in Program, plain Staff in Finance: rights as Manager only in Program.
      { key: "multi", role: "manager", assignments: [[org.PRG, "Manager"], [org.KEU, "Staff"]] },
      // Role says Manager but both positions are Staff-level: out of step with the position, so the old behaviour (account role everywhere) holds.
      { key: "legacy", role: "manager", assignments: [[org.PRG, "Staff"], [org.KEU, "Staff"]] },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
    ]);

    const type = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;
    const mk = async (node: string) =>
      (await t.admin<{ id: string }>(
        `with created as (
           insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, created_by)
           values ('Internal uji', $1, $2, 'internal', now() + interval '1 day', now() + interval '1 day 2 hours', $3, $3) returning id
         ), owned as (insert into public.meeting_managers (meeting_id, user_id) select id, $3 from created)
         select id from created`,
        [type, node, u.owner],
      ))[0].id;

    progMeeting = await mk(org.PRG);
    finMeeting = await mk(org.KEU);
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
  const yes = async (q: Query, sql: string, params: unknown[]) => (await q<{ v: boolean }>(`select ${sql} v`, params))[0].v;
  const eligible = async (q: Query, user: string, node: string) => {
    await q("reset role"); // internal helper: not callable by clients

    return (await q<{ v: boolean }>("select public.is_eligible_manager($1, $2) v", [user, node]))[0].v;
  };
  const sees = async (q: Query, meeting: string) => (await q("select id from public.meetings where id = $1", [meeting])).length === 1;

  it("a Manager in one department and Staff in another has Manager rights only in the first", async () => {
    await t.as({ id: u.multi }, async (q) => {
      await become(q, u.multi);
      expect(await yes(q, "public.can_view_meeting($1)", [progMeeting])).toBe(true);
      expect(await yes(q, "public.can_view_meeting($1)", [finMeeting])).toBe(false);
      expect(await sees(q, progMeeting)).toBe(true);
      expect(await sees(q, finMeeting)).toBe(false);
      expect(await yes(q, "public.can_create_meeting_at($1)", [org.PRG])).toBe(true);
      expect(await yes(q, "public.can_create_meeting_at($1)", [org.KEU])).toBe(false);
      expect(await eligible(q, u.multi, org.PRG)).toBe(true);
      expect(await eligible(q, u.multi, org.KEU)).toBe(false);
    });
  });

  it("an account out of step with its positions keeps the account role everywhere until it is re-aligned", async () => {
    await t.as({ id: u.legacy }, async (q) => {
      await become(q, u.legacy);
      expect(await yes(q, "public.can_view_meeting($1)", [progMeeting])).toBe(true);
      expect(await yes(q, "public.can_view_meeting($1)", [finMeeting])).toBe(true);
      expect(await yes(q, "public.can_create_meeting_at($1)", [org.KEU])).toBe(true);
    });

    await t.as({ id: u.admin }, async (q) => {
      await become(q, u.admin);
      expect((await q<{ n: number }>("select public.admin_realign_account_roles() n"))[0].n).toBeGreaterThanOrEqual(1);
      await become(q, u.legacy);
      expect(await yes(q, "public.can_view_meeting($1)", [progMeeting])).toBe(false);
      expect(await yes(q, "public.can_view_meeting($1)", [finMeeting])).toBe(false);
      expect(await yes(q, "public.can_create_meeting_at($1)", [org.PRG])).toBe(false);
      expect(await eligible(q, u.legacy, org.PRG)).toBe(false);
    });
  });

  it("a group-level CEO sees the internal meetings of every unit below; a manager's own scope is unchanged", async () => {
    await t.as({ id: u.ceo }, async (q) => {
      await become(q, u.ceo);
      expect(await sees(q, progMeeting)).toBe(true);
      expect(await sees(q, finMeeting)).toBe(true);
    });

    await t.as({ id: u.owner }, async (q) => {
      await become(q, u.owner);
      expect(await sees(q, progMeeting)).toBe(true);
      expect(await sees(q, finMeeting)).toBe(true);
      expect(await yes(q, "public.can_create_meeting_at($1)", [org.PRG])).toBe(true);
      expect(await yes(q, "public.can_create_meeting_at($1)", [org.KEU])).toBe(true);
    });
  });
});
