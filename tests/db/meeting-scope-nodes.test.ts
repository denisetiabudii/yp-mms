import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20270113000000 (Tahap E): rights go down to children, never up to parents; a meeting may include chosen descendant nodes. */
describe("meeting scope nodes: visibility goes down, not up", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let unitMeeting = "";
  let deptMeeting = "";
  let secretMeeting = "";

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "owner", role: "manager", assignments: [[org.LAZ, "Manager"]] }, // manages the unit-level meeting
      { key: "staffUnit", role: "staff", assignments: [[org.LAZ, "Staff"]] }, // at the unit node (the parent)
      { key: "staffPrg", role: "staff", assignments: [[org.PRG, "Staff"]] }, // department Program (a child)
      { key: "staffKeu", role: "staff", assignments: [[org.KEU, "Staff"]] }, // department Keuangan (a sibling)
      { key: "mgrPrg", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "mgrKeu", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "outsider", role: "staff", assignments: [[org.WKF, "Staff"]] },
    ]);

    const type = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;
    const mk = async (title: string, cls: string, node: string) =>
      (await t.admin<{ id: string }>(
        `with created as (
           insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, created_by)
           values ($1, $2, $3, $4::text::public.meeting_classification, now() + interval '1 day', now() + interval '1 day 2 hours', $5, $5) returning id
         ), owned as (insert into public.meeting_managers (meeting_id, user_id) select id, $5 from created)
         select id from created`,
        [title, type, node, cls, u.owner],
      ))[0].id;

    unitMeeting = await mk("Rapat Unit LAZ", "umum", org.LAZ);
    deptMeeting = await mk("Rapat Departemen Program", "umum", org.PRG);
    secretMeeting = await mk("Rapat Rahasia Unit", "rahasia", org.LAZ);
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
  const sees = async (q: Query, who: string, meeting: string) => {
    await become(q, who);

    return (await q("select id from public.meetings where id = $1", [meeting])).length === 1;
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

  it("a meeting owned by the unit is seen by the unit and above, not by its departments, unless they are included", async () => {
    await t.as({ id: u.owner }, async (q) => {
      expect(await sees(q, "staffUnit", unitMeeting)).toBe(true); // at the unit node
      expect(await sees(q, "staffPrg", unitMeeting)).toBe(false); // a child does not see its parent's meeting
      expect(await sees(q, "staffKeu", unitMeeting)).toBe(false);
      expect(await sees(q, "mgrPrg", unitMeeting)).toBe(false); // not even a manager of a child
      expect(await sees(q, "outsider", unitMeeting)).toBe(false);

      // Include Program: its people see it, Keuangan still does not.
      await become(q, "owner");
      expect(await codeOf(q, "select public.meeting_set_scope_nodes($1, array[$2]::uuid[])", [unitMeeting, org.PRG])).toBe("ok");
      expect(await sees(q, "staffPrg", unitMeeting)).toBe(true);
      expect(await sees(q, "mgrPrg", unitMeeting)).toBe(true);
      expect(await sees(q, "staffKeu", unitMeeting)).toBe(false);
      expect(await sees(q, "mgrKeu", unitMeeting)).toBe(false);
      expect(await sees(q, "outsider", unitMeeting)).toBe(false);
    });
  });

  it("a department's own meeting is seen by the department and by the unit above (rights go down), not by sibling departments", async () => {
    await t.as({ id: u.owner }, async (q) => {
      expect(await sees(q, "staffPrg", deptMeeting)).toBe(true);
      expect(await sees(q, "staffUnit", deptMeeting)).toBe(true); // the parent sees down
      expect(await sees(q, "staffKeu", deptMeeting)).toBe(false);
      expect(await sees(q, "mgrKeu", deptMeeting)).toBe(false);
    });
  });

  it("who may set the scope, and what it may contain", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await become(q, "staffUnit");
      expect(await codeOf(q, "select public.meeting_set_scope_nodes($1, array[$2]::uuid[])", [unitMeeting, org.PRG])).toBe("42501"); // not a manager
      await become(q, "owner");
      // Only strict descendants of the owner node.
      expect(await codeOf(q, "select public.meeting_set_scope_nodes($1, array[$2]::uuid[])", [unitMeeting, org.WKF])).toBe("22023");
      expect(await codeOf(q, "select public.meeting_set_scope_nodes($1, array[$2]::uuid[])", [unitMeeting, org.LAZ])).toBe("22023");
      expect(await codeOf(q, "select public.meeting_set_scope_nodes($1, array[$2, $3]::uuid[])", [unitMeeting, org.PRG, org.KEU])).toBe("ok");
      expect(await sees(q, "staffKeu", unitMeeting)).toBe(true);
      // Clearing the scope returns to the owner node only.
      await become(q, "owner");
      expect(await codeOf(q, "select public.meeting_set_scope_nodes($1, '{}'::uuid[])", [unitMeeting])).toBe("ok");
      expect(await sees(q, "staffKeu", unitMeeting)).toBe(false);
      // A confidential meeting takes no node scope and stays closed to everyone not involved.
      await become(q, "owner");
      expect(await codeOf(q, "select public.meeting_set_scope_nodes($1, array[$2]::uuid[])", [secretMeeting, org.PRG])).toBe("22023");
      expect(await sees(q, "staffUnit", secretMeeting)).toBe(false);
      expect(await sees(q, "staffPrg", secretMeeting)).toBe(false);
    });
  });
});
