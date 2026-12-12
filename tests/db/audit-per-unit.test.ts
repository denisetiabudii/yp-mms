import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20270115000000 (audit per unit): the unit Super Admin reads the audit of its own unit only. */
describe("audit log per unit", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  const event = (actor: string | null, label: string, extra: { type?: string; entity?: string } = {}) =>
    t.admin("insert into public.audit_logs (actor_id, actor_name, action, object_type, object_label, summary, entity_id) values ($1, 'x', 'Ubah', $2, $3, 's', $4)", [actor, extra.type ?? "Lainnya", label, extra.entity ?? null]);

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gsa", role: "super_admin" },
      { key: "usa", role: "super_admin" }, // Super Admin Unit LAZ
      { key: "usb", role: "super_admin" }, // Super Admin Unit WKF
      { key: "staffA", role: "staff", assignments: [[org.PRG, "Staff"]] }, // under LAZ
      { key: "staffB", role: "staff", assignments: [[org.WKF, "Staff"]] },
      { key: "auditor", role: "staff", assignments: [[org.MSJ, "Staff"]] },
    ]);
    await t.admin("insert into public.admin_scopes (user_id, org_node_id) values ($1, $2), ($3, $4)", [u.usa, org.LAZ, u.usb, org.WKF]);
    await t.admin("insert into public.audit_viewers (user_id, granted_by) values ($1, $2)", [u.auditor, u.gsa]);

    await event(u.staffA, "oleh staf LAZ");
    await event(u.staffB, "oleh staf WKF");
    await event(u.gsa, "Super Admin Grup mengubah akun staf LAZ", { type: "Pengguna", entity: u.staffA });
    await event(u.gsa, "global tanpa node");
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
  const seenBy = (who: string) =>
    t.as({ id: who }, async (q) => {
      await become(q, who);

      return (await q<{ object_label: string }>("select object_label from public.audit_logs where action = 'Ubah' order by id")).map((r) => r.object_label);
    });

  it("records the nodes an event touched: the actor's assignments and the target account's, at the time of the event", async () => {
    const rows = await t.admin<{ object_label: string; scope_nodes: string[] | null }>("select object_label, scope_nodes from public.audit_logs where action = 'Ubah' order by id");
    const byLabel = Object.fromEntries(rows.map((r) => [r.object_label, r.scope_nodes]));

    expect(byLabel["oleh staf LAZ"]).toEqual([org.PRG]);
    expect(byLabel["oleh staf WKF"]).toEqual([org.WKF]);
    expect(byLabel["Super Admin Grup mengubah akun staf LAZ"]).toEqual([org.PRG]); // via the target account
    expect(byLabel["global tanpa node"]).toBeNull();
  });

  it("a unit Super Admin reads only events that touch its unit; the group Super Admin and an Auditor read everything", async () => {
    expect(await seenBy(u.usa)).toEqual(["oleh staf LAZ", "Super Admin Grup mengubah akun staf LAZ"]);
    expect(await seenBy(u.usb)).toEqual(["oleh staf WKF"]);
    expect((await seenBy(u.gsa)).length).toBe(4);
    expect((await seenBy(u.auditor)).length).toBe(4);
  });

  it("ordinary accounts read nothing, and no one can edit or delete a row", async () => {
    expect(await seenBy(u.staffA)).toEqual([]);

    await t.as({ id: u.usa }, async (q) => {
      await become(q, u.usa);
      await q("savepoint s");
      await expect(q("update public.audit_logs set summary = 'x'")).rejects.toThrow();
      await q("rollback to savepoint s");
    });
  });

  it("export is open to a unit Super Admin and an Auditor, closed to ordinary accounts", async () => {
    const code = async (who: string) =>
      t.as({ id: who }, async (q) => {
        await become(q, who);
        await q("savepoint s");
        try {
          await q("select public.admin_log_audit_export(1, '')");
          await q("release savepoint s");

          return "ok";
        } catch (error) {
          await q("rollback to savepoint s");

          return (error as { code?: string }).code ?? "?";
        }
      });

    expect(await code(u.usa)).toBe("ok");
    expect(await code(u.auditor)).toBe("ok");
    expect(await code(u.staffA)).toBe("42501");
  });
});
