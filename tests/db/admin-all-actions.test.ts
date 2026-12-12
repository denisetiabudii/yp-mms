import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, preapprove, type Query, type TestDb } from "./harness";

/**
 * Migration 20270118000000 (Tahap I): every remaining action of a Super Admin needs an approval: the organisation structure (written directly to the tables),
 * the position master, system settings, meeting types, teams, and the name/NOID of an account. Approvals are enforced here (other suites switch them off).
 */
describe("approval of all Super Admin actions", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb({ approvals: true });
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gsa", role: "super_admin" },
      { key: "usa", role: "super_admin" }, // Super Admin Unit LAZ
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "member", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "plain", role: "staff", assignments: [[org.MSJ, "Staff"]] }, // a unit without its own Super Admin: the group administers it
      { key: "fresh", role: "staff", assignments: [[org.MSJ, "Staff"]] },
    ]);
    await t.admin("insert into public.admin_scopes (user_id, org_node_id) values ($1, $2)", [u.usa, org.LAZ]);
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
  const descriptor = async (action: string, args: Record<string, unknown>) =>
    (await t.admin<{ ceo_only: boolean; scope_nodes: string[] }>("select ceo_only, scope_nodes from public.approval_descriptor($1, $2::jsonb)", [action, JSON.stringify(args)]))[0];

  it("adding a department needs approval for exactly that change, once; the Director of the unit approves it, adding a unit needs the CEO", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      const insert = (name: string, code: string) => q("insert into public.org_nodes (parent_id, kind, name, code, sort_order) values ($1, 'departemen', $2, $3, 90)", [org.LAZ, name, code]);

      await become(q, u.gsa);
      await q("savepoint s");
      await expect(insert("Dept Uji", "DUJ")).rejects.toMatchObject({ code: "YP403" });
      await q("rollback to savepoint s");

      await preapprove(q, u.gsa, "tambah_node", { parent: org.LAZ, name: "Dept Uji", code: "DUJ" });
      await become(q, u.gsa);
      await insert("Dept Uji", "DUJ");
      expect((await q("select 1 from public.org_nodes where code = 'DUJ'")).length).toBe(1);

      // Single use: the same change again needs a new approval.
      await q("savepoint s2");
      await expect(insert("Dept Uji 2", "DU2")).rejects.toMatchObject({ code: "YP403" });
      await q("rollback to savepoint s2");
    });

    expect((await descriptor("tambah_node", { parent: org.LAZ, name: "X", code: "XXX" })).ceo_only).toBe(false); // inside the unit: its Director
    expect((await descriptor("tambah_node", { parent: org.GRUP, name: "Unit Baru", code: "UBR" })).ceo_only).toBe(true); // touches the group: the CEO
  });

  it("renaming and deactivating a node are bound to the exact change; a unit touches the group so the CEO decides", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);
      expect(await codeOf(q, "update public.org_nodes set name = 'Nama Baru' where id = $1", [org.PRG])).toBe("YP403");

      await preapprove(q, u.gsa, "ubah_node", { node: org.PRG, name: "Program Baru", code: "PRG" });
      await become(q, u.gsa);
      expect(await codeOf(q, "update public.org_nodes set name = 'Lain' where id = $1", [org.PRG]), "approval is for another name").toBe("YP403");
      expect(await codeOf(q, "update public.org_nodes set name = 'Program Baru' where id = $1", [org.PRG])).toBe("ok");

      expect(await codeOf(q, "update public.org_nodes set is_active = false where id = $1", [org.KEU])).toBe("YP403");
      await preapprove(q, u.gsa, "aktif_node", { node: org.KEU, active: false });
      await become(q, u.gsa);
      expect(await codeOf(q, "update public.org_nodes set is_active = false where id = $1", [org.KEU])).toBe("ok"); // cascade to descendants needs nothing extra
    });

    expect((await descriptor("aktif_node", { node: org.LAZ, active: false })).ceo_only).toBe(true); // a unit: the group is touched
    expect((await descriptor("aktif_node", { node: org.PRG, active: false })).ceo_only).toBe(false);
  });

  it("a non-admin gets the normal denial, not an approval request; positions are gated too", async () => {
    await t.as({ id: u.staff }, async (q) => {
      await become(q, u.staff);
      expect(await codeOf(q, "insert into public.positions (name) values ('Jabatan Palsu')")).toBe("42501");
    });
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);
      expect(await codeOf(q, "insert into public.positions (name) values ('Jabatan Uji')")).toBe("YP403");
      await preapprove(q, u.gsa, "tambah_jabatan_master", { name: "Jabatan Uji" });
      await become(q, u.gsa);
      expect(await codeOf(q, "insert into public.positions (name) values ('Jabatan Uji')")).toBe("ok");

      const id = (await t.admin<{ id: string }>("select id from public.positions where name = 'Jabatan Uji'"))[0].id;

      await become(q, u.gsa);
      expect(await codeOf(q, "delete from public.positions where id = $1", [id])).toBe("YP403");
      await preapprove(q, u.gsa, "hapus_jabatan_master", { position: id });
      await become(q, u.gsa);
      expect(await codeOf(q, "delete from public.positions where id = $1", [id])).toBe("ok");
    });
  });

  it("system settings, meeting types, and teams need approval bound to the value; settings can no longer be written directly", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_review_sla(5)")).toBe("YP403");
      await preapprove(q, u.gsa, "ubah_pengaturan", { setting: "minute_review_sla_days", value: 5 });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_review_sla(6)"), "another value").toBe("YP403");
      expect(await codeOf(q, "select public.admin_set_review_sla(5)")).toBe("ok");

      // Direct write to the settings table is closed even for the Super Admin.
      expect((await q("update public.app_settings set description = description where key = 'minute_review_sla_days' returning 1")).length).toBe(0);

      expect(await codeOf(q, "select public.admin_save_meeting_type(null, 'uji_baru', 'Rapat Uji Baru', true, 50)")).toBe("YP403");
      await preapprove(q, u.gsa, "simpan_jenis_rapat", { id: null, code: "uji_baru", name: "Rapat Uji Baru", active: true, sort: 50 });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_save_meeting_type(null, 'uji_baru', 'Rapat Uji Baru', true, 50)")).toBe("ok");

      expect(await codeOf(q, "select public.admin_save_team(null, 'Tim Uji', 'deskripsi', true)")).toBe("YP403");
      await preapprove(q, u.gsa, "simpan_tim", { team: null, name: "Tim Uji", description: "deskripsi", active: true });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_save_team(null, 'Tim Uji', 'deskripsi', true)")).toBe("ok");

      const team = (await t.admin<{ id: string }>("select id from public.teams where name = 'Tim Uji'"))[0].id;

      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_team_members($1, array[$2]::uuid[])", [team, u.member])).toBe("YP403");
      await preapprove(q, u.gsa, "anggota_tim", { team, users: [u.member] });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_set_team_members($1, array[$2]::uuid[])", [team, u.member])).toBe("ok");
    });
  });

  it("changing the name or NOID of a running account needs approval; a freshly invited account is completed without", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await q("reset role");
      await q("update public.profiles set created_at = now() - interval '1 day' where id = $1", [u.plain]);
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_update_user($1, 'Nama Diubah', null)", [u.plain])).toBe("YP403");

      await preapprove(q, u.gsa, "ubah_profil_akun", { user: u.plain, name: "Nama Diubah", employee_no: null });
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_update_user($1, 'Nama Diubah', null)", [u.plain])).toBe("ok");

      await q("reset role");
      await q("update public.profiles set created_at = now() where id = $1", [u.fresh]);
      await become(q, u.gsa);
      expect(await codeOf(q, "select public.admin_update_user($1, 'Akun Baru Lengkap', 'N-1')", [u.fresh])).toBe("ok");
    });
  });

  it("the approval request itself can be made for the new actions (descriptor and constraint accept them)", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await become(q, u.gsa);

      const id = (await q<{ id: string }>("select public.admin_request_approval('aktif_node', $1::jsonb, 'Alasan uji minimal') as id", [JSON.stringify({ node: org.MSJ, active: false })]))[0].id;

      expect(id).toBeTruthy();
      await q("reset role");
      expect((await q<{ summary: string }>("select summary from public.admin_approvals where id = $1", [id]))[0].summary).toContain("Nonaktifkan node organisasi");
    });
  });
});
