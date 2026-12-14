import { beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

describe("verifikasi 2 langkah, akun tanpa undangan, dan daftar perangkat", () => {
  let t: TestDb;
  let ids: Record<string, string>;

  /** Sesi dengan tingkat jaminan tertentu (aal2 = kode sudah dimasukkan). */
  const level = async (q: Query, key: string, aal: string) => {
    await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ ...JSON.parse(claims(ids[key])), aal })]);
  };
  const state = (key: string, aal = "aal1") =>
    t.as({ id: ids[key] }, async (q) => {
      await level(q, key, aal);

      return (await q<{ session: boolean; pending: boolean; profiles: number }>("select public.is_session_valid() as session, public.my_mfa_pending() as pending, (select count(*)::int from public.profiles) as profiles"))[0];
    });

  beforeAll(async () => {
    t = await createTestDb();
    ids = await t.seedUsers([{ key: "biasa" }, { key: "dua", role: "super_admin" }, { key: "liar" }, { key: "gugel" }, { key: "tamu" }, { key: "gsa", role: "super_admin" }]);
    await t.db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified'), ($2, 'unverified')", [ids.dua, ids.biasa]);
    await t.db.query("update auth.users set confirmation_sent_at = now() where id = $1", [ids.liar]);
    await t.db.query(`update auth.users set raw_app_meta_data = '{"provider":"google"}' where id = $1`, [ids.gugel]);
    await t.db.query("update auth.users set confirmation_sent_at = now(), invited_at = now() where id = $1", [ids.tamu]);
    await t.db.query("update auth.users set encrypted_password = 'pilihan' where id = $1", [ids.tamu]);
    await t.db.query("delete from public.account_password_pending where user_id = $1", [ids.tamu]);
  });

  it("faktor yang belum terverifikasi tidak menghalangi", async () => {
    expect(await state("biasa")).toMatchObject({ session: true, pending: false });
  });

  it("akun berverifikasi 2 langkah tertutup sampai kode dimasukkan, juga untuk fungsi administrator", async () => {
    expect(await state("dua")).toEqual({ session: false, pending: true, profiles: 1 }); // hanya baris miliknya
    expect(await state("dua", "aal2")).toMatchObject({ session: true, pending: false });
    await expect(t.as({ id: ids.dua }, (q) => q("select * from public.admin_list_users()"))).rejects.toMatchObject({ code: "42501" });
  });

  it("akun hasil daftar sendiri ditolak; undangan tetap sah", async () => {
    expect((await state("liar")).session).toBe(false);
    expect((await state("gugel")).session).toBe(false);
    expect((await state("tamu")).session).toBe(true);
  });

  it("hanya Super Admin Grup yang dapat mencatat pengaturan ulang, dan bukan untuk dirinya", async () => {
    await expect(t.as({ id: ids.biasa }, (q) => q("select public.admin_log_mfa_reset($1)", [ids.dua]))).rejects.toMatchObject({ code: "42501" });
    await expect(t.as({ id: ids.gsa }, (q) => q("select public.admin_log_mfa_reset($1)", [ids.gsa]))).rejects.toMatchObject({ code: "42501" });
    await t.as({ id: ids.gsa }, (q) => q("select public.admin_log_mfa_reset($1)", [ids.dua]));
  });

  it("perangkat: hanya milik sendiri, dan bisa dikeluarkan", async () => {
    await t.as({ id: ids.biasa }, async (q) => {
      await q("select public.session_register()");
      await q("select public.session_register()");

      const rows = await q<{ session_id: string; is_current: boolean }>("select * from public.my_devices()");

      expect(rows).toHaveLength(1);
      expect(rows[0].is_current).toBe(true);
      await q("select public.my_device_end($1)", [rows[0].session_id]);
      expect((await q<{ v: boolean }>("select public.is_session_valid() as v"))[0].v).toBe(false);
    });
    await expect(t.as({ id: ids.tamu }, (q) => q("select public.my_device_end($1)", ["5e551004-0000-4000-8000-000000000000"]))).rejects.toMatchObject({ code: "P0002" });
    await expect(t.as({ id: ids.biasa }, (q) => q("select * from public.login_devices"))).rejects.toMatchObject({ code: "42501" });
  });

  it("tautan rapat harus http atau https", async () => {
    const rows = await t.admin<{ def: string }>("select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'meetings_meeting_url_web'");

    expect(rows[0]?.def).toContain("https?://");
  });
});
