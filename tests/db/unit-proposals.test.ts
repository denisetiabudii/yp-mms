import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrasi 20270125000000 (usulan unit ke CEO, tautan notifikasi) dan 20270126000000 (Super Admin tanpa jabatan lain). Persetujuan ditegakkan. */
describe("usulan unit ke CEO dan Super Admin eksklusif", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  const pos: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDb({ approvals: true });
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gsa", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "dirMsj", role: "direktur_unit", assignments: [[org.MSJ, "Direktur"]] },
      { key: "dirWkf", role: "direktur_unit", assignments: [[org.WKF, "Direktur"]] },
      { key: "staff", role: "staff", assignments: [[org.MSJ, "Staff"]] },
    ]);
    await t.db.query("update auth.users set encrypted_password = 'hash'");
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
  const reauth = async (q: Query, who: string) => {
    await q("reset role");
    await q("select public.approval_record_reauth($1)", [who]);
    await become(q, who);
  };
  const propose = "select public.unit_propose($1::jsonb) n";
  const proposal = (kind: string, extra: Record<string, unknown> = {}) => ({ kind, node: org.MSJ, user: u.staff, reason: "kebutuhan unit", ...extra });
  const pendingIds = async (q: Query) => (await q<{ id: string }>("select id from public.admin_pending_approvals()")).map((r) => r.id);
  const notes = async (q: Query, who: string) => {
    await q("reset role");
    return q<{ title: string | null; links: { label: string; href: string }[] }>("select title, links from public.notifications where recipient_id = $1 order by created_at", [who]);
  };

  it("Direktur mengusulkan dua tindakan sekaligus; CEO mendapat satu notifikasi dengan dua tombol bernama unit", async () => {
    await t.as({ id: u.dirMsj }, async (q) => {
      const rows = await q<{ n: number }>(propose, [JSON.stringify([proposal("nonaktifkan"), proposal("undang", { user: null, name: "Orang Baru", email: "baru@contoh.test", position: pos.Staff })])]);
      expect(rows[0].n).toBe(2);
      const [note] = await notes(q, u.ceo);
      expect(note.title).toContain("2 usulan");
      expect(note.links).toHaveLength(2);
      expect(note.links[0].href).toMatch(/^\/persetujuan-admin\/[0-9a-f-]{36}$/);
      expect(note.links[0].label).toContain("Kemasjidan");
    });
  });

  it("Direktur unit lain, staf, dan Direktur sebagai penyetuju ditolak", async () => {
    await t.as({ id: u.dirWkf }, async (q) => {
      expect(await codeOf(q, propose, [JSON.stringify([proposal("nonaktifkan")])])).toBe("42501");
      await become(q, u.staff);
      expect(await codeOf(q, propose, [JSON.stringify([proposal("nonaktifkan")])])).toBe("42501");
      await become(q, u.gsa);
      const id = (await q<{ id: string }>("select public.admin_request_approval('nonaktifkan_akun', $1::jsonb, 'alasan uji') id", [JSON.stringify({ user: u.staff })]))[0].id;
      await reauth(q, u.dirMsj);
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).toBe("42501");
      await reauth(q, u.ceo);
      expect(await codeOf(q, "select public.admin_decide_approval($1, true)", [id])).toBe("ok");
    });
  });

  it("CEO menyetujui sebagian; hanya yang disetujui masuk antrean Super Admin dan dapat dilaksanakan", async () => {
    await t.as({ id: u.dirMsj }, async (q) => {
      await q(propose, [JSON.stringify([proposal("nonaktifkan"), proposal("lepas_jabatan", { position: pos.Staff })])]);
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staff])).toBe("YP403");
      await become(q, u.ceo);
      const rows = await q<{ id: string; action: string }>("select id, action from public.admin_pending_approvals()");
      const yes = rows.find((r) => r.action === "nonaktifkan_akun")!.id;
      const no = rows.find((r) => r.action === "ubah_penugasan")!.id;
      await reauth(q, u.ceo);
      await q("select public.admin_decide_approvals($1::uuid[], true)", [[yes]]);
      await reauth(q, u.ceo);
      await q("select public.admin_decide_approvals($1::uuid[], false, 'Alasan uji penolakan')", [[no]]);
      expect(await pendingIds(q)).toEqual([]);

      await become(q, u.gsa);
      expect((await q<{ id: string }>("select id from public.admin_execution_queue()")).map((r) => r.id)).toEqual([yes]);
      await q("select public.admin_prepare_execution($1)", [yes]);
      expect(await codeOf(q, "select public.admin_set_user_active($1, false)", [u.staff])).toBe("ok");
      expect(await q("select id from public.admin_execution_queue()")).toEqual([]);
    });
  });

  it("usulan jabatan dihitung ulang saat dilaksanakan", async () => {
    await t.as({ id: u.dirMsj }, async (q) => {
      await q(propose, [JSON.stringify([proposal("lepas_jabatan", { position: pos.Staff })])]);
      await become(q, u.ceo);
      const [id] = await pendingIds(q);
      await reauth(q, u.ceo);
      await q("select public.admin_decide_approval($1, true)", [id]);
      await become(q, u.gsa);
      const plan = (await q<{ p: { items: unknown[] } }>("select public.admin_prepare_execution($1) p", [id]))[0].p;
      expect(plan.items).toEqual([]);
      expect(await codeOf(q, "select public.admin_set_user_assignments($1, $2::jsonb)", [u.staff, JSON.stringify(plan.items)])).toBe("ok");
    });
  });

  it("Super Admin Unit dapat melaksanakan usulan hapus yang disetujui, dan hanya itu", async () => {
    await t.as({ id: u.dirMsj }, async (q) => {
      await q("reset role");
      await q("update public.profiles set role = 'super_admin' where id = $1", [u.dirWkf]);
      await q("insert into public.admin_scopes (user_id, org_node_id, appointed_by) values ($1, $2, $3)", [u.dirWkf, org.MSJ, u.gsa]);
      await become(q, u.dirWkf);
      expect(await codeOf(q, "select public.admin_delete_user($1)", [u.staff])).toBe("42501");
      await become(q, u.dirMsj);
      await q(propose, [JSON.stringify([proposal("hapus")])]);
      await become(q, u.ceo);
      const [id] = await pendingIds(q);
      await reauth(q, u.ceo);
      await q("select public.admin_decide_approval($1, true)", [id]);
      await become(q, u.dirWkf);
      await q("select public.admin_prepare_execution($1)", [id]);
      expect(await codeOf(q, "select public.admin_delete_user($1)", [u.staff])).toBe("ok");
    });
  });

  it("menjadi Super Admin melepas jabatan dan tidak dapat diberi jabatan lagi", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await q("reset role");
      await q("update public.profiles set role = 'super_admin' where id = $1", [u.staff]);
      expect(await q("select 1 from public.user_assignments where user_id = $1", [u.staff])).toEqual([]);
      expect((await q<{ role: string }>("select role from public.profiles where id = $1", [u.staff]))[0].role).toBe("super_admin");
      expect(await codeOf(q, "insert into public.user_assignments (user_id, org_node_id, position_id) values ($1, $2, $3)", [u.staff, org.MSJ, pos.Staff])).toBe("22023");
    });
  });
});
