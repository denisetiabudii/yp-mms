import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrations 18-19: a token that outlives its account (deactivated or session revoked) reads and changes nothing. */
describe("a deactivated account's leftover token", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin", assignments: [] },
      { key: "admin2", role: "super_admin", assignments: [] }, // agar satu Super Admin dapat dinonaktifkan
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
    ]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  const visible = async (q: Query) => {
    const count = async (sql: string) => (await q<{ n: number }>(sql))[0].n;

    return {
      org: await count("select count(*)::int as n from public.org_nodes"),
      positions: await count("select count(*)::int as n from public.positions"),
      settings: await count("select count(*)::int as n from public.app_settings"),
      assignments: await count("select count(*)::int as n from public.user_assignments"),
      access: await count("select count(*)::int as n from public.meeting_access"),
      meetings: await count("select count(*)::int as n from public.meetings"),
      profile: await count("select count(*)::int as n from public.profiles"),
    };
  };

  it("active: reads the shared lists and own rows; inactive: only its own profile row, and cannot rename itself", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = (await q<{ id: string }>("select public.meeting_create(null, 'Rapat', null, 'koordinasi', $1, 'rahasia', 'luring', 'R', null, '2026-12-10T09:00:00+07:00', '2026-12-10T10:00:00+07:00', $2, null, null, '{}'::uuid[], '[{\"topic\":\"Satu\"}]') as id", [org.PRG, u.mgr]))[0].id;

      await q("select public.meeting_grant_access($1, $2, null)", [id, u.staff]);

      const become = async () => {
        await q("reset role");
        await q("select set_config('request.jwt.claim.sub', $1, true)", [u.staff]);
        await q("select set_config('request.jwt.claims', $1, true)", [claims(u.staff, Math.floor(Date.now() / 1000) + 10)]);
        await q("set local role authenticated");
      };

      await become();
      const before = await visible(q);

      expect(before).toMatchObject({ assignments: 1, access: 1, meetings: 1, profile: 1 });
      expect(before.org).toBeGreaterThan(5);
      expect(before.positions).toBeGreaterThan(0);

      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.staff]);
      await become();
      expect(await visible(q)).toEqual({ org: 0, positions: 0, settings: 0, assignments: 0, access: 0, meetings: 0, profile: 1 });
      await q("update public.profiles set full_name = 'Diubah token lama' where id = $1", [u.staff]);
      await q("reset role");
      expect(await q("select full_name from public.profiles where id = $1", [u.staff])).not.toEqual([{ full_name: "Diubah token lama" }]);
    });
  });

  it("no admin policy bypasses it: a deactivated or revoked Super Admin token reads only its own profile and writes nothing", async () => {
    // iat: token terbit sesudah (+10) atau sebelum (-60) perubahan; pada kasus kedua akun tetap aktif, hanya sesinya dicabut.
    for (const [state, iat] of [["is_active = false", 10], ["session_revoked_at = now()", -60]] as const) {
      await t.as({ id: u.admin }, async (q) => {
        const become = async (offset = 10) => {
          await q("select set_config('request.jwt.claim.sub', $1, true)", [u.admin]);
          await q("select set_config('request.jwt.claims', $1, true)", [claims(u.admin, Math.floor(Date.now() / 1000) + offset)]);
          await q("set local role authenticated");
        };
        const changed = async (sql: string) => (await q(`${sql} returning 1`)).length;

        await q("reset role");
        await become();
        expect((await visible(q)).profile, state).toBeGreaterThan(1);

        await q("reset role");
        // Diubah oleh admin lain: perubahan oleh pemilik profil sendiri sengaja tidak mencabut sesi (trigger).
        await q("select set_config('request.jwt.claim.sub', $1, true)", [u.admin2]);
        await q("select set_config('request.jwt.claims', $1, true)", [claims(u.admin2)]);
        await q(`update public.profiles set ${state} where id = $1`, [u.admin]);
        await become(iat);
        expect(await visible(q), state).toMatchObject({ org: 0, positions: 0, settings: 0, assignments: 0, profile: 1 });
        expect(await changed("update public.org_nodes set name = name"), state).toBe(0);
        expect(await changed("update public.positions set name = name"), state).toBe(0);
        expect(await changed("delete from public.positions"), state).toBe(0);
        expect(await changed("update public.app_settings set value = value"), state).toBe(0);
        expect(await changed("update public.user_assignments set user_id = user_id"), state).toBe(0);
        expect(await changed("delete from public.user_assignments"), state).toBe(0);
        expect(await changed("update public.profiles set full_name = full_name"), state).toBe(0);
      });
    }
  });
});
