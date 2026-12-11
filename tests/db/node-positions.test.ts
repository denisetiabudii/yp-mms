import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20270103000000 (Tahap A): jabatan per node organisasi, terikat role, dan penugasan yang divalidasi. */
describe("positions per organisation node", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  const pos: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "writer", role: "notulis", assignments: [[org.PRG, "Staff"]] },
      { key: "free", role: "staff" },
    ]);

    for (const r of await t.admin<{ id: string; name: string }>("select id, name from public.positions")) pos[r.name] = r.id;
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
  const offered = async (node: string) =>
    (await t.admin<{ name: string; app_role: string }>("select p.name, np.app_role from public.node_positions np join public.positions p on p.id = np.position_id where np.org_node_id = $1 order by p.name", [node]))
      .map((r) => `${r.name}:${r.app_role}`);

  it("each level starts with its own set of positions; the group has CEO, a department does not", async () => {
    const group = (await t.admin<{ id: string }>("select id from public.org_nodes where kind = 'grup'"))[0].id;

    expect(await offered(group)).toContain("CEO:ceo");
    expect(await offered(org.PRG)).toEqual(["Koordinator:kepala_divisi", "Kepala Divisi:kepala_divisi", "Manager:manager", "Staff:staff"].sort());
  });

  it("a node created later gets the default positions of its level", async () => {
    const node = (await t.admin<{ id: string }>("insert into public.org_nodes (parent_id, kind, name, code) values ($1, 'divisi', 'Divisi Baru', null) returning id", [org.PRG]))[0].id;

    expect(await offered(node)).toEqual(["Koordinator:kepala_divisi", "Kepala Divisi:kepala_divisi", "Staff:staff"].sort());
  });

  it("an assignment must use a position offered at its node, and its role must fit the account's role", async () => {
    await t.as({ id: u.admin }, async (q) => {
      await become(q, u.admin);
      // CEO is not offered in a department.
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.free, JSON.stringify([{ org_node_id: org.PRG, position_id: pos.CEO }])])).toBe("22023");
      // A staff account cannot take a position that grants Manager.
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.free, JSON.stringify([{ org_node_id: org.PRG, position_id: pos.Manager }])])).toBe("22023");
      // A staff account takes Staff; a note-taker may hold a Staff-level position.
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.free, JSON.stringify([{ org_node_id: org.PRG, position_id: pos.Staff }])])).toBe("ok");
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.writer, JSON.stringify([{ org_node_id: org.PRG, position_id: pos.Staff }])])).toBe("ok");
    });
  });

  it("only the Super Admin changes positions; a changed role cannot contradict a holder; a held position cannot be removed", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      await become(q, u.mgr);
      expect(await codeOf(q, "select public.admin_save_node_position($1, $2, 'ceo')", [org.PRG, pos.CEO])).toBe("42501");
      expect(await codeOf(q, "select public.admin_remove_node_position($1, $2)", [org.PRG, pos.Staff])).toBe("42501");
    });

    await t.as({ id: u.admin }, async (q) => {
      await become(q, u.admin);
      // The department may now offer a CEO-level position, and a CEO account can take it.
      expect(await codeOf(q, "select public.admin_save_node_position($1, $2, 'ceo')", [org.PRG, pos.CEO])).toBe("ok");
      // Staff holders exist, so Staff cannot be turned into a Manager-level position.
      expect(await codeOf(q, "select public.admin_save_node_position($1, $2, 'manager')", [org.PRG, pos.Staff])).toBe("22023");
      // Held: refused; free: removed.
      expect(await codeOf(q, "select public.admin_remove_node_position($1, $2)", [org.PRG, pos.Staff])).toBe("23503");
      expect(await codeOf(q, "select public.admin_remove_node_position($1, $2)", [org.PRG, pos.CEO])).toBe("ok");
      expect(await codeOf(q, "select public.admin_remove_node_position($1, $2)", [org.PRG, pos.CEO])).toBe("P0002");

      await q("reset role");

      const audit = await q<{ action: string; object_label: string }>("select action, object_label from public.audit_logs where object_type = 'Jabatan' order by id");

      expect(audit.map((r) => r.action)).toEqual(["Tambah jabatan", "Hapus jabatan"]);
    });
  });

  it("an account whose role later stops matching its position is listed in the mismatch report, for the Super Admin only", async () => {
    await t.admin("update public.profiles set role = 'manager' where id = $1", [u.staff]);

    await t.as({ id: u.admin }, async (q) => {
      await become(q, u.admin);

      const rows = await q<{ full_name: string; account_role: string; position_name: string; position_role: string }>("select * from public.admin_assignment_mismatches()");
      const row = rows.find((r) => r.position_name === "Staff" && r.account_role === "manager");

      expect(row?.position_role).toBe("staff");
      expect(rows.some((r) => r.account_role === "notulis")).toBe(false); // a note-taker on a Staff position is consistent
    });

    await t.as({ id: u.mgr }, async (q) => {
      await become(q, u.mgr);
      expect(await codeOf(q, "select * from public.admin_assignment_mismatches()")).toBe("42501");
    });
  });

  it("positions per node are readable by signed-in users and never writable directly", async () => {
    await t.as({ id: u.staff }, async (q) => {
      await become(q, u.staff);
      expect((await q<{ n: number }>("select count(*)::int n from public.node_positions"))[0].n).toBeGreaterThan(0);
      expect(await codeOf(q, "delete from public.node_positions")).toBe("42501");
      expect(await codeOf(q, "insert into public.node_positions (org_node_id, position_id, app_role) values ($1, $2, 'staff')", [org.PRG, pos.Mudir])).toBe("42501");
    });
  });
});
