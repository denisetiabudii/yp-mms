import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20270108000000 (Tahap G): actions against a Super Admin need a CEO approval confirmed with the CEO's own password. */
describe("approval for actions against Super Admins", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gsa", role: "super_admin" },
      { key: "gsa2", role: "super_admin" },
      { key: "usa", role: "super_admin" },
      { key: "usa2", role: "super_admin" },
      { key: "ceo", role: "ceo" },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
    ]);
    await t.admin("insert into public.admin_scopes (user_id, org_node_id) values ($1, $2), ($3, $4)", [u.usa, org.LAZ, u.usa2, org.WKF]);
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
  const request = async (q: Query, who: string, action: string, target: string, reason = "Penggantian pengurus unit") => {
    await become(q, who);

    return (await q<{ id: string }>("select public.admin_request_approval($1, $2, $3) id", [action, target, reason]))[0].id;
  };
  const reauth = async (q: Query, who: string) => {
    await q("reset role");
    await q("select public.approval_record_reauth($1)", [who]);
  };

  it("without approval nothing can be done against a Super Admin", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_remove_node_admin($1)", [u.usa])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.usa])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_user_role($1, 'staff')", [u.usa])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_delete_user($1)", [u.usa])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_node_admin($1, $2)", [u.usa, org.WKF])).toBe("YP403"); // changing its scope
    });
  });

  it("requests are validated and limited to people who may ask", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.staff);
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1, 'alasan yang cukup')", [u.usa])).toBe("42501");
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_request_approval('lain', $1, 'alasan yang cukup')", [u.usa])).toBe("22023");
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1, 'ok')", [u.usa])).toBe("22023");
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1, 'alasan yang cukup')", [u.staff])).toBe("22023"); // not a Super Admin
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1, 'alasan yang cukup')", [u.gsa])).toBe("22023"); // itself
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1, 'alasan yang cukup')", [u.usa])).toBe("ok");
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1, 'alasan yang cukup')", [u.usa])).toBe("23505"); // already pending
      // A unit administrator may only ask about administrators below its own scope.
      await become(q, u.usa);
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1, 'alasan yang cukup')", [u.gsa])).toBe("42501");
      expect(await codeOf(q, "select public.admin_request_approval('cabut_super_admin', $1, 'alasan yang cukup')", [u.usa2])).toBe("42501");
    });
  });

  const approved = async (q: Query, who: string, action: string, target: string) => {
    const id = await request(q, who, action, target, "Alasan persetujuan uji");

    await reauth(q, u.ceo);
    await become(q, u.ceo);
    await q("select public.admin_decide_approval($1, true)", [id]);

    return id;
  };

  it("only the CEO decides, never the requester, and only right after confirming their own password", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      const id = await request(q, u.gsa, "cabut_super_admin", u.usa);

      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).toBe("42501"); // the requester
      await become(q, u.gsa2);
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).toBe("42501"); // another group admin while a CEO exists
      await become(q, u.ceo);
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).toBe("YP401"); // no fresh password check
      expect((await q<{ n: number }>("select count(*)::int n from public.admin_pending_approvals()"))[0].n).toBe(1);
      await become(q, u.gsa);
      expect((await q<{ n: number }>("select count(*)::int n from public.admin_pending_approvals()"))[0].n).toBe(0);

      await reauth(q, u.ceo);
      await become(q, u.ceo);
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).toBe("ok");
      // The password check is single use, and a decided request cannot be decided again.
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).not.toBe("ok");
    });
  });

  it("an approval is for one action, one target and one requester; it works once and then expires", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await approved(q, u.gsa, "cabut_super_admin", u.usa);

      await become(q, u.gsa);
      // Another action on the same target, or another requester, is not covered.
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.usa])).toBe("YP403");
      await become(q, u.gsa2);
      expect(await codeOf(q, "select public.admin_remove_node_admin($1)", [u.usa])).toBe("YP403");
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_remove_node_admin($1)", [u.usa])).toBe("ok");
      await q("reset role");
      expect((await q<{ role: string }>("select role from public.profiles where id = $1", [u.usa]))[0].role).not.toBe("super_admin");
      expect((await q<{ status: string }>("select status from public.admin_approvals where target_user = $1", [u.usa]))[0].status).toBe("dipakai");

      // Appoint again; the used approval does not open the door a second time.
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_node_admin($1, $2)", [u.usa, org.LAZ])).toBe("ok");
      expect(await codeOf(q, "select public.admin_remove_node_admin($1)", [u.usa])).toBe("YP403");

      // Expired approval.
      const id = await approved(q, u.gsa, "cabut_super_admin", u.usa);

      await q("reset role");
      await q("update public.admin_approvals set expires_at = now() - interval '1 minute' where id = $1", [id]);
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_remove_node_admin($1)", [u.usa])).toBe("YP403");
      expect((await q<{ status: string }>("select status from public.admin_my_approvals() where id = $1", [id]))[0].status).toBe("kedaluwarsa");
    });
  });

  it("a rejected request opens nothing; the audit log records the whole chain", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      const id = await request(q, u.gsa, "nonaktifkan_akun", u.usa, "Akun tidak lagi dipakai");

      await reauth(q, u.ceo);
      await become(q, u.ceo);
      expect(await codeOf(q, "select public.admin_decide_approval($1, false)", [id])).toBe("ok");
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.usa])).toBe("YP403");

      await approved(q, u.gsa, "cabut_super_admin", u.usa);
      await become(q, u.gsa);
      await q("select public.admin_remove_node_admin($1)", [u.usa]);
      await q("reset role");

      const actions = (await q<{ action: string }>("select action from public.audit_logs where object_type = 'Pengguna' and action in ('Ajukan persetujuan', 'Setujui', 'Tolak', 'Gunakan persetujuan')")).map((r) => r.action);

      expect(actions).toEqual(expect.arrayContaining(["Ajukan persetujuan", "Setujui", "Tolak", "Gunakan persetujuan"]));
    });
  });

  it("with no active CEO another group administrator may approve (four eyes), but never the requester", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.ceo]);

      const id = await request(q, u.gsa, "cabut_super_admin", u.usa, "Tidak ada CEO aktif saat ini");

      await reauth(q, u.gsa);
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).toBe("42501");
      await reauth(q, u.gsa2);
      await become(q, u.gsa2);
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).toBe("ok");
      // Unit administrators never approve.
      await become(q, u.usa2);
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).not.toBe("ok");
    });
  });
});
