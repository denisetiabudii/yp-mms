import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20270112000000 (Tahap H): moving a person between units takes a chain of decisions, each with the approval of the competent authority:
 * the destination unit asks (approved by its Director), the group looks for a candidate, the source unit releases (approved by its Director), and the group
 * executes (approved by the CEO or a delegate AND by the destination unit's Director). Approvals are enforced here.
 */
describe("staff transfer between units", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  const pos: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDb({ approvals: true });
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gsa", role: "super_admin" },
      { key: "usaA", role: "super_admin" }, // Super Admin of unit A (LAZ)
      { key: "usaB", role: "super_admin" }, // Super Admin of unit B (WKF)
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "dirA", role: "direktur_unit", assignments: [[org.LAZ, "Direktur"]] },
      { key: "dirB", role: "direktur_unit", assignments: [[org.WKF, "Direktur"]] },
      { key: "mgr1", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "mgr2", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "staffB", role: "staff", assignments: [[org.WKF, "Staff"]] },
    ]);
    await t.admin("insert into public.admin_scopes (user_id, org_node_id) values ($1, $2), ($3, $4)", [u.usaA, org.LAZ, u.usaB, org.WKF]);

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
  const ask = async (q: Query, who: string, action: string, args: Record<string, unknown>) => {
    await become(q, who);

    return (await q<{ id: string }>("select public.admin_request_approval($1, $2::jsonb, 'Alasan mutasi uji') id", [action, JSON.stringify(args)]))[0].id;
  };
  const decide = async (q: Query, approver: string, id: string) => {
    await q("reset role");
    await q("select public.approval_record_reauth($1)", [approver]);
    await become(q, approver);

    return codeOf(q, "select public.admin_decide_approval($1, true)", [id]);
  };
  const approved = async (q: Query, requester: string, approver: string, action: string, args: Record<string, unknown>) => {
    const id = await ask(q, requester, action, args);

    expect(await decide(q, approver, id)).toBe("ok");
    await become(q, requester);
  };
  const statusOf = async (q: Query, id: string) => {
    await q("reset role");

    return (await q<{ status: string }>("select status from public.staff_transfers where id = $1", [id]))[0].status;
  };
  /** Opens a need for a Manager at unit B (WKF) as its administrator. */
  const open = async (q: Query) => {
    await approved(q, u.usaB, u.dirB, "mutasi_butuh", { dest: org.WKF, position: pos.Manager });

    return (await q<{ id: string }>("select public.transfer_open($1, $2, 'Unit B belum punya Manager') id", [org.WKF, pos.Manager]))[0].id;
  };

  it("the need: only the destination unit's administrator, approved by its own Director, for a position the unit offers", async () => {
    await t.as({ id: u.usaB }, async (q) => {
      await become(q, u.usaA);
      expect(await codeOf(q, "select public.transfer_open($1, $2, 'Unit B belum punya Manager')", [org.WKF, pos.Manager])).toBe("42501"); // not its unit
      await become(q, u.usaB);
      expect(await codeOf(q, "select public.transfer_open($1, $2, 'Unit B belum punya Manager')", [org.WKF, pos.Manager])).toBe("YP403");
      expect(await codeOf(q, "select public.transfer_open($1, $2, 'ok')", [org.WKF, pos.Manager])).toBe("22023"); // note too short

      // Only unit B's Director (or the CEO) may approve the need; unit A's Director may not.
      const id = await ask(q, u.usaB, "mutasi_butuh", { dest: org.WKF, position: pos.Manager });

      expect(await decide(q, u.dirA, id)).toBe("42501");
      expect(await decide(q, u.dirB, id)).toBe("ok");
      await become(q, u.usaB);
      expect(await codeOf(q, "select public.transfer_open($1, $2, 'Unit B belum punya Manager')", [org.WKF, pos.Manager])).toBe("ok");
    });
  });

  it("the group nominates a candidate from another unit; the source unit decides; a rejection ends the request", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      const id = await open(q);

      await become(q, u.usaB);
      expect(await codeOf(q, "select public.transfer_nominate($1, $2, $3, 'Calon dari unit A')", [id, u.mgr1, org.LAZ])).toBe("42501"); // only the group
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.transfer_nominate($1, $2, $3, 'Calon dari unit B sendiri')", [id, u.mgr1, org.WKF])).toBe("22023"); // source = destination
      expect(await codeOf(q, "select public.transfer_nominate($1, $2, $3, 'Calon tidak di unit A')", [id, u.staffB, org.LAZ])).toBe("22023"); // not in the source unit
      expect(await codeOf(q, "select public.transfer_nominate($1, $2, $3, 'Calon dari unit A')", [id, u.mgr1, org.LAZ])).toBe("ok");
      expect(await statusOf(q, id)).toBe("menunggu_sumber");

      // The source unit has its own administrator, so the group cannot decide for it; the destination's administrator cannot either.
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.transfer_source_decide($1, false, 'Dicoba grup')", [id])).toBe("42501");
      await become(q, u.usaB);
      expect(await codeOf(q, "select public.transfer_source_decide($1, false, 'Dicoba unit B')", [id])).toBe("42501");
      await become(q, u.usaA);
      expect(await codeOf(q, "select public.transfer_source_decide($1, false, 'Unit A masih butuh orang ini')", [id])).toBe("ok"); // rejecting needs no approval
      expect(await statusOf(q, id)).toBe("ditolak_sumber");
      await become(q, u.usaA);
      expect(await codeOf(q, "select public.transfer_source_decide($1, false, 'Sekali lagi setelah ditolak')", [id])).toBe("P0002");
    });
  });

  it("releasing needs the source unit's Director; executing needs the CEO and the destination Director; nothing moves before that", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      const id = await open(q);

      await become(q, u.gsa);
      await q("select public.transfer_nominate($1, $2, $3, 'Unit A kelebihan Manager')", [id, u.mgr1, org.LAZ]);
      await become(q, u.usaA);
      expect(await codeOf(q, "select public.transfer_source_decide($1, true, 'Unit A bersedia melepas')", [id])).toBe("YP403");

      // Only unit A's Director approves the release.
      const release = await ask(q, u.usaA, "mutasi_lepas", { transfer: id });

      expect(await decide(q, u.dirB, release)).toBe("42501");
      expect(await decide(q, u.dirA, release)).toBe("ok");
      await become(q, u.usaA);
      expect(await codeOf(q, "select public.transfer_source_decide($1, true, 'Unit A bersedia melepas')", [id])).toBe("ok");
      expect(await statusOf(q, id)).toBe("disetujui_sumber");

      // Execution: only the group, and both approvals are needed.
      await become(q, u.usaA);
      expect(await codeOf(q, "select public.transfer_execute($1)", [id])).toBe("42501");
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.transfer_execute($1)", [id])).toBe("YP403");

      const parent = await ask(q, u.gsa, "mutasi_eksekusi_induk", { transfer: id });

      expect(await decide(q, u.dirA, parent)).toBe("42501"); // the parent level is the CEO's (or a delegate's)
      expect(await decide(q, u.dirB, parent)).toBe("42501");
      expect(await decide(q, u.ceo, parent)).toBe("ok");
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.transfer_execute($1)", [id])).toBe("YP403"); // the destination side is still missing
      expect(await statusOf(q, id)).toBe("disetujui_sumber");

      const dest = await ask(q, u.gsa, "mutasi_eksekusi_tujuan", { transfer: id });

      expect(await decide(q, u.dirA, dest)).toBe("42501");
      expect(await decide(q, u.dirB, dest)).toBe("ok");

      await q("reset role");
      expect((await q<{ n: number }>("select count(*)::int n from public.user_assignments where user_id = $1 and org_node_id = $2", [u.mgr1, org.PRG]))[0].n).toBe(1); // untouched so far

      await become(q, u.gsa);
      expect(await codeOf(q, "select public.transfer_execute($1)", [id])).toBe("ok");
      expect(await statusOf(q, id)).toBe("selesai");

      // The person left unit A and works in unit B as Manager; the account was notified and the chain is in the audit log.
      const rows = await q<{ node: string; position: string }>("select n.code node, p.name position from public.user_assignments ua join public.org_nodes n on n.id = ua.org_node_id join public.positions p on p.id = ua.position_id where ua.user_id = $1", [u.mgr1]);

      expect(rows).toEqual([{ node: "WKF", position: "Manager" }]);
      expect((await q<{ role: string }>("select role from public.profiles where id = $1", [u.mgr1]))[0].role).toBe("manager");

      const actions = (await q<{ action: string }>("select action from public.audit_logs where object_type = 'Mutasi'")).map((r) => r.action);

      expect(actions).toEqual(expect.arrayContaining(["Kebutuhan personel", "Calon mutasi", "Setujui pelepasan", "Mutasi personel"]));

      // A second execution, and a used approval, do nothing.
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.transfer_execute($1)", [id])).toBe("P0002");
    });
  });

  it("a unit without its own administrator is handled by the group; a need can be cancelled by its requester or the group", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      // Unit B (WKF) administrator is switched off: the group acts for it and for itself.
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.usaB]);
      await become(q, u.gsa);
      await approved(q, u.gsa, u.dirB, "mutasi_butuh", { dest: org.WKF, position: pos.Manager });

      const id = (await q<{ id: string }>("select public.transfer_open($1, $2, 'Unit B tanpa Super Admin sendiri') id", [org.WKF, pos.Manager]))[0].id;

      expect(await statusOf(q, id)).toBe("dicari");
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.transfer_nominate($1, $2, $3, 'Calon dari bagian Keuangan unit A')", [id, u.mgr2, org.LAZ])).toBe("ok");

      // Unit A's own administrator decides; reject so that nothing moves.
      await become(q, u.usaA);
      expect(await codeOf(q, "select public.transfer_source_decide($1, false, 'Tidak dilepas')", [id])).toBe("ok");

      // A new need is cancelled by its requester or the group.
      await become(q, u.gsa);
      await approved(q, u.gsa, u.dirB, "mutasi_butuh", { dest: org.WKF, position: pos.Staff });

      const second = (await q<{ id: string }>("select public.transfer_open($1, $2, 'Perlu Staff di unit B') id", [org.WKF, pos.Staff]))[0].id;

      await become(q, u.usaA);
      expect(await codeOf(q, "select public.transfer_cancel($1)", [second])).toBe("42501");
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.transfer_cancel($1)", [second])).toBe("ok");
      expect(await statusOf(q, second)).toBe("dibatalkan");
    });
  });

  it("who sees which requests: the group all; a unit administrator only those touching its unit", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      const id = await open(q);

      await become(q, u.gsa);
      await q("select public.transfer_nominate($1, $2, $3, 'Calon dari unit A')", [id, u.mgr2, org.LAZ]);

      const ids = async (who: string) => {
        await become(q, who);

        return (await q<{ id: string }>("select id from public.transfer_list()")).map((r) => r.id);
      };

      expect(await ids(u.gsa)).toContain(id);
      expect(await ids(u.usaA)).toContain(id); // source
      expect(await ids(u.mgr1)).toEqual([]); // not an administrator
      await become(q, u.usaA);
      expect((await q<{ can_decide_source: boolean }>("select can_decide_source from public.transfer_list() where id = $1", [id]))[0].can_decide_source).toBe(true);
      await become(q, u.gsa);
      expect((await q<{ can_nominate: boolean; can_decide_source: boolean }>("select can_nominate, can_decide_source from public.transfer_list() where id = $1", [id]))[0]).toEqual({ can_nominate: false, can_decide_source: false });
      expect((await q<{ id: string }>("select id from public.transfer_candidates($1)", [org.LAZ])).map((r) => r.id)).toEqual(expect.arrayContaining([u.mgr1, u.mgr2]));
    });
  });
});
