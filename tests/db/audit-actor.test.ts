import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261212000000: the audit actor is the authenticated user (id, name, email, role AT THE TIME), separate from the target
 * account and from the initiator (user or system). Security events carry safe reason categories. In-memory PostgreSQL.
 */
describe("audit actor model", () => {
  let t: TestDb;
  let u: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    const org = await t.orgNodes();

    u = await t.seedUsers([
      { key: "admin", role: "super_admin", assignments: [] },
      { key: "m1", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "m2", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
    ]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string, role = "authenticated", withSession = true) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    const c = JSON.parse(claims(who, Math.floor(Date.now() / 1000) + 10));

    if (!withSession) delete c.session_id;
    await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ ...c, role })]);
    await q(`set local role ${role === "service_role" ? "service_role" : "authenticated"}`);
  };
  const code = async (q: Query, fn: () => Promise<unknown>) => {
    await q("savepoint s");
    try {
      await fn();
      await q("release savepoint s");

      return "ok";
    } catch (error) {
      await q("rollback to savepoint s");

      return (error as { code?: string }).code ?? "?";
    }
  };
  const rowsOf = async (q: Query, where: string, params: unknown[] = []) => {
    await q("reset role");

    return q<Record<string, unknown>>(`select actor_id, actor_name, actor_email, actor_role::text actor_role, initiator, target_user_id, outcome, reason, session_ref, object_label, action from public.audit_logs where ${where} order by id`, params);
  };

  it("two users with the same role stay distinct (id, name, email), each attributed to the exact account", async () => {
    await t.as({ id: u.m1 }, async (q) => {
      for (const who of [u.m1, u.m2]) {
        await become(q, who);
        await q("select public.audit_session('masuk')");
      }

      const rows = await rowsOf(q, "action = 'Masuk' and actor_id in ($1, $2)", [u.m1, u.m2]);

      expect(rows).toHaveLength(2);
      expect(new Set(rows.map((r) => r.actor_id)).size).toBe(2);
      expect(new Set(rows.map((r) => r.actor_name)).size).toBe(2);
      expect(new Set(rows.map((r) => r.actor_email)).size).toBe(2);
      expect(rows.every((r) => r.actor_role === "manager" && r.initiator === "user")).toBe(true);
    });
  });

  it("a Super Admin action on another account records the admin as actor and the account as target", async () => {
    await t.as({ id: u.admin }, async (q) => {
      await become(q, u.admin);
      await q("select public.admin_set_user_role($1, 'notulis')", [u.staff]);

      const [row] = await rowsOf(q, "action = 'Ubah role' and target_user_id = $1", [u.staff]);

      expect(row.actor_id).toBe(u.admin);
      expect(row.actor_role).toBe("super_admin");
      expect(row.target_user_id).toBe(u.staff);
      expect(row.target_user_id).not.toBe(row.actor_id);
    });
  });

  it("changing a user's name, email or role later does not rewrite earlier audit rows", async () => {
    await t.as({ id: u.m1 }, async (q) => {
      await become(q, u.m1);
      await q("select public.audit_session('masuk')");

      const before = await rowsOf(q, "actor_id = $1 and action = 'Masuk'", [u.m1]);

      expect(before.length).toBeGreaterThan(0);
      await q("reset role");
      await q("update public.profiles set full_name = 'Nama Baru', role = 'staff' where id = $1", [u.m1]);
      await q("update auth.users set email = 'baru@contoh.test' where id = $1", [u.m1]);

      const after = await rowsOf(q, "actor_id = $1 and action = 'Masuk'", [u.m1]);

      expect(after).toEqual(before); // same name, email and role as when the event happened
      expect(after[0].actor_name).not.toBe("Nama Baru");
      expect(after[0].actor_email).not.toBe("baru@contoh.test");
      expect(after[0].actor_role).toBe("manager");
    });
  });

  it("system events are marked as system and never attributed to a user; unknown accounts are not recorded", async () => {
    await t.as({ id: u.m2 }, async (q) => {
      await become(q, u.m2, "service_role");

      const email = ((await q<{ email: string }>("reset role").then(() => q<{ email: string }>("select email from auth.users where id = $1", [u.m2])))[0]).email;

      await become(q, u.m2, "service_role", false);
      await q("select set_config('request.jwt.claim.sub', '', true)");
      await q("select public.audit_sign_in_failed($1, 'kata_sandi_salah')", [email]);
      await q("select public.audit_sign_in_failed('tidak-ada@contoh.test', 'kata_sandi_salah')");

      const rows = await rowsOf(q, "action = 'Masuk gagal'");

      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ actor_id: null, actor_name: "Sistem", initiator: "system", outcome: "gagal", reason: "kata_sandi_salah", target_user_id: u.m2 });
    });
  });

  it("repeated security events within seconds are recorded once; free-text reasons are never stored", async () => {
    await t.as({ id: u.m2 }, async (q) => {
      await become(q, u.m2, "service_role", false);
      await q("select set_config('request.jwt.claim.sub', '', true)");
      await q("select public.audit_security_event('Sesi berakhir', $1, 'berhasil', 'sesi_kedaluwarsa')", [u.m2]);
      await q("select public.audit_security_event('Sesi berakhir', $1, 'berhasil', 'sesi_kedaluwarsa')", [u.m2]);
      await q("select public.audit_security_event('Sesi dicabut', $1, 'berhasil', 'sandi saya: rahasia123')", [u.m2]);

      expect(await rowsOf(q, "action = 'Sesi berakhir'")).toHaveLength(1);

      const [free] = await rowsOf(q, "action = 'Sesi dicabut'");

      expect(free.reason).toBeNull();
      expect(JSON.stringify(await rowsOf(q, "true"))).not.toContain("rahasia123");
    });
  });

  it("who may record which security event is enforced by the database", async () => {
    await t.as({ id: u.staff }, async (q) => {
      await become(q, u.m2);
      expect(await code(q, () => q("select public.audit_security_event('Sandi diubah', $1)", [u.m1])), "password event for someone else").toBe("42501");
      expect(await code(q, () => q("select public.audit_security_event('Sandi diubah', $1)", [u.m2])), "own password event").toBe("ok");
      expect(await code(q, () => q("select public.audit_security_event('Sesi dicabut', $1)", [u.m1])), "revoke by non-admin").toBe("42501");
      expect(await code(q, () => q("select public.audit_security_event('Masuk gagal', $1, 'gagal')", [u.m2])), "sign-in failure by a user").toBe("42501");
      await become(q, u.admin);
      expect(await code(q, () => q("select public.audit_security_event('Sesi dicabut', $1, 'berhasil', 'perubahan_peran')", [u.m1])), "revoke by Super Admin").toBe("ok");

      const [row] = await rowsOf(q, "action = 'Sesi dicabut' and target_user_id = $1", [u.m1]);

      expect(row).toMatchObject({ actor_id: u.admin, target_user_id: u.m1, reason: "perubahan_peran", initiator: "user" });
      const own = await rowsOf(q, "action = 'Sandi diubah' and actor_id = $1", [u.m2]);

      expect(own).toHaveLength(1);
      expect(own[0].target_user_id).toBe(u.m2);
    });
  });

  it("the session reference correlates events without revealing the session id, and users cannot edit or delete audit rows", async () => {
    await t.as({ id: u.m2 }, async (q) => {
      await become(q, u.m2);
      await q("select public.audit_session('keluar')");

      const [row] = await rowsOf(q, "action = 'Keluar' and actor_id = $1", [u.m2]);
      const sessionId = `5e551004-${u.m2.slice(9)}`;

      expect(String(row.session_ref)).toMatch(/^[0-9a-f]{12}$/);
      expect(JSON.stringify(row)).not.toContain(sessionId);

      await become(q, u.m2);
      expect(await code(q, () => q("update public.audit_logs set actor_name = 'x'")), "update").not.toBe("ok");
      expect(await code(q, () => q("delete from public.audit_logs")), "delete").not.toBe("ok");
      await q("reset role");
      expect(await code(q, () => q("update public.audit_logs set actor_name = 'x'")), "update as owner").not.toBe("ok");
    });
  });
});
