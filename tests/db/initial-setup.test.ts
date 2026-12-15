import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Pemasangan awal: Super Admin pertama mengangkat CEO pertama, sekali saja, tanpa jalan untuk membukanya lagi. */
describe("pemasangan awal", () => {
  let t: TestDb;
  const admin = "00000000-0000-4000-8000-00000000000a";
  const ceo = "00000000-0000-4000-8000-00000000000c";
  const other = "00000000-0000-4000-8000-00000000000d";

  beforeAll(async () => {
    t = await createTestDb({ approvals: true, quorum: true, scope: true });
    await t.db.query("insert into auth.users (id, email, encrypted_password, email_confirmed_at) values ($1, 'admin@contoh.org', 'x', now())", [admin]);
    await t.db.query("update public.profiles set role = 'super_admin' where id = $1", [admin]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(who)]);
    await q("set local role authenticated");
  };
  const invite = async (q: Query, id: string, email: string) => {
    await q("reset role");
    await q("insert into auth.users (id, email, invited_at) values ($1, $2, now())", [id, email]);
    await become(q, admin);
  };
  const state = async (q: Query) => (await q<{ required: boolean; pending_id: string | null }>("select * from public.initial_setup_state()"))[0];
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
  const appoint = "select public.initial_setup_appoint_ceo($1)";

  it("admin tunggal diwajibkan; calon terlihat; klien tidak dapat menyentuh tandanya", async () => {
    await t.as({ id: admin }, async (q) => {
      expect(await state(q)).toMatchObject({ required: true, pending_id: null });
      expect(await codeOf(q, appoint, [admin])).toBe("42501");
      expect(await codeOf(q, "insert into public.system_setup default values")).toBe("42501");
      await invite(q, ceo, "ceo@contoh.org");
      expect(await state(q)).toMatchObject({ required: true, pending_id: ceo });
    });
  });

  it("bila sudah ada akun lain, jalan pintas tertutup", async () => {
    await t.as({ id: admin }, async (q) => {
      await invite(q, ceo, "ceo@contoh.org");
      await invite(q, other, "lain@contoh.org");
      expect(await state(q)).toMatchObject({ required: false });
      expect(await codeOf(q, appoint, [ceo])).toBe("42501");
    });
  });

  it("akun yang bukan Super Admin tidak dapat memakainya", async () => {
    await t.as({ id: admin }, async (q) => {
      await invite(q, ceo, "ceo@contoh.org");
      await become(q, ceo);
      expect(await state(q)).toMatchObject({ required: false });
      expect(await codeOf(q, appoint, [ceo])).toBe("42501");
    });
  });

  it("mengangkat CEO sekali, dan tetap tertutup walau CEO itu kemudian dicabut", async () => {
    await t.as({ id: admin }, async (q) => {
      await invite(q, ceo, "ceo@contoh.org");
      await q(appoint, [ceo]);
      expect(await state(q)).toMatchObject({ required: false });
      expect(await codeOf(q, appoint, [ceo])).toBe("42501");

      await q("reset role");
      expect((await q<{ role: string }>("select role from public.profiles where id = $1", [ceo]))[0].role).toBe("ceo");
      await q("delete from public.user_assignments where user_id = $1", [ceo]);
      await q("update public.profiles set role = 'staff' where id = $1", [ceo]);
      await become(q, admin);
      expect(await state(q)).toMatchObject({ required: false });
      expect(await codeOf(q, appoint, [ceo])).toBe("42501");
    });
  });
});
