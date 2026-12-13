import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrasi 20270123000000 (akun CEO, akun baru, undangan, darurat, izin CEO) dan 20270124000000 (arsip akun). Persetujuan ditegakkan. */
describe("aturan persetujuan 2026-12-13", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  const pos: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDb({ approvals: true });
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gsa", role: "super_admin" },
      { key: "gsa2", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "wakil", role: "direktur_unit", assignments: [[org.WKF, "Direktur"]] },
      { key: "dirMsj", role: "direktur_unit", assignments: [[org.MSJ, "Direktur"]] },
      { key: "staff", role: "staff", assignments: [[org.MSJ, "Staff"]] },
      { key: "salah", role: "staff" },
      { key: "lama", role: "staff", assignments: [[org.MSJ, "Staff"]] },
    ]);
    await t.db.query("update auth.users set encrypted_password = 'hash'");
    await t.admin("insert into public.approval_delegates (user_id, delegated_by) values ($1, $2)", [u.wakil, u.ceo]);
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
    return (await q<{ id: string }>("select public.admin_request_approval($1, $2::jsonb, 'alasan uji aturan') id", [action, JSON.stringify(args)]))[0].id;
  };
  const decide = async (q: Query, approver: string, id: string) => {
    await q("reset role");
    await q("select public.approval_record_reauth($1)", [approver]);
    await become(q, approver);
    return codeOf(q, "select public.admin_decide_approval($1, true)", [id]);
  };
  const items = (node: string, position: string) => JSON.stringify([{ org_node_id: node, position_id: pos[position] }]);
  const invite = "select public.admin_authorize_invite('baru@contoh.test', 'Orang Baru', $1::jsonb, null)";
  const grant = "select public.admin_create_grant($1, $2::text[], $3, $4, 24, '')";

  it("akun CEO hanya dapat disetujui CEO itu sendiri, bukan wakil, dan tidak tercakup izin", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.ceo);
      await q(grant, [u.gsa, ["status"], null, true]);
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.ceo])).toBe("YP403");
      const id = await ask(q, u.gsa, "nonaktifkan_akun", { user: u.ceo });
      expect(await decide(q, u.wakil, id)).toBe("42501");
      expect(await decide(q, u.ceo, id)).toBe("ok");
    });
  });

  it("akun baru tanpa penugasan boleh dihapus dan dinonaktifkan tanpa persetujuan; menugaskannya tetap perlu", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.salah, items(org.MSJ, "Staff")])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.salah])).toBe("ok");
      expect(await codeOf(q, "select public.admin_delete_user($1)", [u.salah])).toBe("ok");
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staff])).toBe("YP403");
    });
  });

  it("undangan perlu persetujuan; sesudah disetujui penugasannya tidak diminta lagi", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);
      expect(await codeOf(q, invite, [items(org.MSJ, "Staff")])).toBe("YP403");
      const id = await ask(q, u.gsa, "undang_akun", { email: "baru@contoh.test", name: "Orang Baru", role: null, items: JSON.parse(items(org.MSJ, "Staff")) });
      expect(await decide(q, u.dirMsj, id)).toBe("ok");
      await become(q, u.gsa);
      expect(await codeOf(q, invite, [items(org.MSJ, "Staff")])).toBe("ok");
      await q("reset role");
      const [made] = await q<{ id: string }>("insert into auth.users (email, raw_user_meta_data) values ('baru@contoh.test', '{\"full_name\":\"Orang Baru\"}') returning id");
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [made.id, items(org.MSJ, "Manager")])).toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [made.id, items(org.MSJ, "Staff")])).toBe("ok");
    });
  });

  it("izin CEO berlaku hanya untuk jenis, unit, penerima, dan waktu yang diberikan", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);
      expect(await codeOf(q, grant, [u.gsa, ["status"], null, true])).toBe("42501"); // hanya CEO
      await become(q, u.ceo);
      await q(grant, [u.gsa, ["status"], org.MSJ, true]);
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.staff, items(org.MSJ, "Manager")])).toBe("YP403"); // jenis lain
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.wakil])).toBe("YP403"); // unit lain
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.gsa2])).toBe("YP403"); // urusan Super Admin
      await become(q, u.gsa2);
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staff])).toBe("YP403"); // penerima lain
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staff])).toBe("ok");
      await q("reset role");
      await q("update public.admin_grants set expires_at = now() - interval '1 minute'");
      await q("update public.profiles set is_active = true where id = $1", [u.staff]);
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staff])).toBe("YP403");
    });
  });

  it("jalur darurat hanya bila tidak ada seorang pun penyetuju, dan baru sesudah 24 jam", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await q("reset role");
      await q("update public.profiles set is_active = false where id = any($1::uuid[])", [[u.ceo, u.wakil, u.gsa2]]);
      await ask(q, u.gsa, "atur_auditor", { user: u.staff, on: true });
      expect(await codeOf(q, "select public.admin_set_auditor($1, true)", [u.staff])).toBe("YP403");
      await q("reset role");
      await q("update public.admin_approvals set emergency_at = now() - interval '1 minute'");
      await q("update public.profiles set is_active = true where id = $1", [u.gsa2]);
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_auditor($1, true)", [u.staff])).toBe("YP403"); // sekarang ada penyetuju lain
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.gsa2]);
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_auditor($1, true)", [u.staff])).toBe("ok");
    });
  });

  it("akun berpekerjaan ditolak; sesudah diserahkan, akun beriwayat diarsipkan dan emailnya bebas", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await q("reset role");
      await become(q, u.ceo);
      await q(grant, [u.gsa, ["hapus"], org.MSJ, true]);
      await q("reset role");
      const [action] = await q<{ id: string }>(
        "insert into public.action_items (title, pic_id, verifier_id, created_by, deadline_at) values ('Tugas uji', $1, $2, $2, now() + interval '1 day') returning id",
        [u.lama, u.dirMsj],
      );
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_delete_user($1)", [u.lama])).toBe("YP409");
      expect(await codeOf(q, "select public.admin_ask_handover($1)", [u.lama])).toBe("ok");
      await q("reset role");
      await q("update public.action_items set status = 'dibatalkan' where id = $1", [action.id]);
      await become(q, u.gsa);
      expect((await q<{ v: boolean }>("select public.admin_delete_user($1) v", [u.lama]))[0].v).toBe(true);
      expect((await q("select 1 from public.admin_list_users() where id = $1", [u.lama])).length).toBe(0);
      await q("reset role");
      expect((await q<{ email: string }>("select email from auth.users where id = $1", [u.lama]))[0].email).toBe(`arsip+${u.lama}@arsip.invalid`);
      expect(await codeOf(q, "update public.profiles set is_active = true where id = $1", [u.lama])).toBe("22023");
    });
  });
});
