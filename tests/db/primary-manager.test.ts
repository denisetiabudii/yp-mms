import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20261228000000: primary responsible manager, separate edit grants, and request/hand-over notifications. */
describe("primary manager and edit grants", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let secret = "";
  let normal = "";

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "owner", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "second", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "third", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "unitmgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "viewer", role: "staff", assignments: [[org.WKF, "Staff"]] },
    ]);

    const type = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;
    const mk = async (cls: string) =>
      (await t.admin<{ id: string }>(
        `with created as (
           insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, created_by)
           values ('Uji ' || $4::text, $1, $2, $4::text::public.meeting_classification, now() + interval '1 day', now() + interval '1 day 2 hours', $3, $3) returning id
         ), owned as (insert into public.meeting_managers (meeting_id, user_id) select id, $3 from created)
         select id from created`,
        [type, org.PRG, u.owner, cls],
      ))[0].id;

    secret = await mk("rahasia");
    normal = await mk("internal");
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
  const codeOf = async (q: Query, sql: string, params: unknown[]) => {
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
  const can = async (q: Query, fn: string, meeting: string) => (await q<{ ok: boolean }>(`select public.${fn}($1) as ok`, [meeting]))[0].ok;
  const primary = async (q: Query, meeting: string) => (await q<{ user_id: string }>("select user_id from public.meeting_managers where meeting_id = $1 and is_primary", [meeting])).map((r) => r.user_id);

  it("the creator is primary; a second manager cannot remove anyone, and nobody can remove themselves or the primary", async () => {
    await t.as({ id: u.owner }, async (q) => {
      expect(await primary(q, secret)).toEqual([u.owner]);
      await q("select public.meeting_add_manager($1, $2)", [secret, u.second]);
      await q("select public.meeting_add_manager($1, $2)", [secret, u.third]);
      expect(await codeOf(q, "select public.meeting_remove_manager($1, $2)", [secret, u.owner])).toBe("22023");

      await become(q, u.second);
      expect(await can(q, "can_manage_meeting", secret)).toBe(true);
      expect(await can(q, "can_manage_access", secret)).toBe(true);
      expect(await can(q, "is_primary_manager", secret)).toBe(false);
      for (const target of [u.owner, u.third, u.second]) expect(await codeOf(q, "select public.meeting_remove_manager($1, $2)", [secret, target])).toBe("42501");
      expect(await codeOf(q, "select public.meeting_add_manager($1, $2)", [secret, u.unitmgr])).toBe("42501");
      expect(await codeOf(q, "select public.meeting_set_primary($1, $2)", [secret, u.second])).toBe("42501");

      await become(q, u.owner);
      expect(await codeOf(q, "select public.meeting_remove_manager($1, $2)", [secret, u.third])).toBe("ok");
    });
  });

  it("the primary role can move to an eligible grantee; the old primary stays as an ordinary manager", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("select public.meeting_grant_access($1, $2, null)", [secret, u.second]);
      await q("select public.meeting_grant_access($1, $2, null)", [secret, u.viewer]);
      expect((await q<{ meeting_eligible_grantees: string }>("select * from public.meeting_eligible_grantees($1)", [secret])).map((r) => r.meeting_eligible_grantees)).toEqual([u.second]);
      expect(await codeOf(q, "select public.meeting_set_primary($1, $2)", [secret, u.viewer])).toBe("22023");
      await q("select public.meeting_set_primary($1, $2)", [secret, u.second]);
      expect(await primary(q, secret)).toEqual([u.second]);
      expect(await can(q, "can_manage_access", secret)).toBe(true);
      expect(await can(q, "is_primary_manager", secret)).toBe(false);
      expect(await codeOf(q, "select public.meeting_remove_manager($1, $2)", [secret, u.second])).toBe("42501");
    });
  });

  it("an edit grant lets someone change the meeting but never manage access; a read grant does not", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("select public.meeting_grant_access($1, $2, null, true)", [secret, u.staff]);
      await q("select public.meeting_grant_access($1, $2, null, false)", [secret, u.viewer]);
      expect(await codeOf(q, "select public.meeting_grant_access($1, $2, null, true)", [secret, u.admin])).toBe("22023");

      await become(q, u.staff);
      expect((await q("select * from public.assignable_people()")).length).toBeGreaterThan(0); // the edit form needs the people list
      expect(await can(q, "can_manage_meeting", secret)).toBe(true);
      expect(await can(q, "can_manage_access", secret)).toBe(false);
      expect(await codeOf(q, "select public.meeting_revoke_access($1, $2)", [secret, u.viewer])).toBe("42501");

      await become(q, u.viewer);
      expect(await can(q, "can_view_meeting", secret)).toBe(true);
      expect(await can(q, "can_manage_meeting", secret)).toBe(false);
    });
  });

  it("a non-confidential meeting is changed only by its managers or edit-grant holders, never by position alone", async () => {
    await t.as({ id: u.unitmgr }, async (q) => {
      expect(await can(q, "can_view_meeting", normal)).toBe(true);
      expect(await can(q, "can_manage_meeting", normal)).toBe(false);
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.owner]);
      await become(q, u.unitmgr);
      expect(await can(q, "can_manage_meeting", normal)).toBe(false); // jabatan saja tidak cukup tanpa izin dari pemilik rapat
    });
  });

  it("only the primary cancels; editors and other managers cannot; without an eligible primary someone still can", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("select public.meeting_add_manager($1, $2)", [normal, u.second]);
      await q("select public.meeting_grant_access($1, $2, null, true)", [normal, u.staff]);
      const version = (await q<{ v: number }>("select row_version as v from public.meetings where id = $1", [normal]))[0].v;
      const cancel = [normal, version, "Alasan uji batal"];

      for (const who of [u.second, u.staff, u.unitmgr]) {
        await become(q, who);
        expect(await codeOf(q, "select public.meeting_cancel($1, $2, $3)", cancel)).toBe("42501");
      }
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.owner]);
      await become(q, u.staff);
      expect(await can(q, "can_cancel_meeting", normal)).toBe(false); // an editor never cancels
      await become(q, u.second);
      expect(await codeOf(q, "select public.meeting_cancel($1, $2, $3)", cancel)).toBe("ok");
    });
  });

  it("tells every Super Admin when a primary manager becomes unavailable, naming meeting numbers but no titles", async () => {
    await t.as({ id: u.admin }, async (q) => {
      await q("reset role");
      await q("update public.profiles set is_active = false where id = $1", [u.owner]);
      await become(q, u.admin);

      const messages = (await q<{ message: string }>("select message from public.notifications where entity_type = 'akses'")).map((r) => r.message).join(" | ");

      expect(messages).toContain("Penanggung jawab utama");
      expect(messages).toContain("dinonaktifkan");
      expect(messages).toContain("2 rapat perlu koordinasi");
      expect(messages).not.toContain("Uji rahasia");
    });
  });

  it("requests and hand-overs notify the people involved, without a meeting title for those who may not see it", async () => {
    await t.as({ id: u.owner }, async (q) => {
      // Pelaku = pihak lain (pemberitahuan untuk diri sendiri memang dilewati).
      await become(q, u.staff);
      await q("reset role");
      await q("insert into public.temp_access (requester_id, meeting_id, reason) values ($1, $2, 'alasan uji')", [u.viewer, secret]);
      await become(q, u.admin);
      const waiting = (await q<{ message: string }>("select message from public.notifications where entity_type = 'akses'")).map((r) => r.message).join(" | ");
      await q("reset role");
      await q("update public.temp_access set status = 'rejected' where requester_id = $1", [u.viewer]);
      await q("insert into public.draft_handoffs (sender_id, meeting_id) values ($1, $2)", [u.viewer, secret]);
      await q("update public.draft_handoffs set status = 'accepted' where sender_id = $1", [u.viewer]);

      const mine = async (who: string) => {
        await become(q, who);

        return (await q<{ message: string }>("select message from public.notifications where entity_type = 'akses'")).map((r) => r.message).join(" | ");
      };
      const admin = await mine(u.admin);
      const sender = await mine(u.viewer);
      const owner = await mine(u.owner);

      // Selagi menunggu, admin diberi tahu; setelah diputuskan, notifikasi "menunggu" tidak tampil lagi (20270127000000).
      expect(waiting).toContain("permintaan akses sementara");
      expect(admin).not.toContain("permintaan akses sementara");
      expect(waiting).not.toContain("Uji rahasia");
      expect(sender).toContain("ditolak");
      expect(sender).toContain("diterima");
      expect(sender).not.toContain("Uji rahasia");
      expect(owner).toContain('penyerahan draf perubahan rapat "Uji rahasia"');
    });
  });
});
