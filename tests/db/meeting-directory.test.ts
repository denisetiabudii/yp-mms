import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

/** Migration 20261118000000: people directory for the meeting form and reader (prepared locally, NOT applied). */
describe("meeting directory functions", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let umum = "";
  let rahasia = "";

  const names = (rows: { full_name: string }[]) => rows.map((r) => r.full_name).sort();

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin", name: "Admin" },
      { key: "mgr", role: "manager", name: "Budi Manager", assignments: [[org.PRG, "Manager"]] },
      { key: "notetaker", role: "notulis", name: "Citra Notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "staff", role: "staff", name: "Dewi Staf", assignments: [[org.PRG, "Staff"]] },
      { key: "outsider", role: "staff", name: "Eko Luar", assignments: [[org.WKF, "Staff"]] },
      { key: "stranger", role: "staff", name: "Fajar Asing" },
      { key: "gone", role: "staff", name: "Gita Nonaktif", active: false },
    ]);

    const type = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;
    const mk = async (cls: string, title: string, participants: string[]) => {
      const id = (await t.admin<{ id: string }>(
        // Rapat Rahasia wajib punya penanggung jawab: pimpinannya (Manager di cakupan).
        `with created as (
           insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, notetaker_id, created_by)
           values ($1, $2, $3, $4, now() + interval '1 day', now() + interval '1 day 2 hours', $5, $6, $5) returning id, classification, leader_id
         ), owned as (
           insert into public.meeting_managers (meeting_id, user_id) select id, leader_id from created where classification = 'rahasia'
         )
         select id from created`,
        [title, type, org.PRG, cls, u.mgr, u.notetaker],
      ))[0].id;

      for (const p of participants) await t.admin("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [id, p]);

      return id;
    };

    umum = await mk("umum", "Rapat Umum Uji", [u.staff]);
    rahasia = await mk("rahasia", "Rapat Rahasia Uji", [u.outsider]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  describe("assignable_people", () => {
    it("a meeting manager gets every ACTIVE user (never Super Admin) with id, name, and position label only (no unit restriction: PD-10 open)", async () => {
      const rows = await t.as({ id: u.mgr }, (q) => q<Record<string, unknown>>("select * from public.assignable_people()"));

      expect(names(rows as never)).toEqual(["Budi Manager", "Citra Notulis", "Dewi Staf", "Eko Luar", "Fajar Asing"]);
      expect(Object.keys(rows[0]).sort()).toEqual(["full_name", "id", "position_label"]);
      expect(rows.find((r) => r.full_name === "Budi Manager")!.position_label).toMatch(/^Manager /);
      expect(rows.find((r) => r.full_name === "Fajar Asing")!.position_label).toBe("");
      expect(JSON.stringify(rows)).not.toMatch(/contoh\.test|employee|role|is_active/);
    });

    it.each(["staff", "notetaker", "admin"])("%s is refused (42501)", async (who) => {
      const e = await t.asExpectError({ id: u[who] }, "select * from public.assignable_people()");

      expect(e.code).toBe("42501");
    });

    it("anonymous callers and callers with a revoked session are refused", async () => {
      expect((await t.asExpectError(null, "select * from public.assignable_people()")).message).toMatch(/permission denied/i);

      await t.admin("update public.profiles set session_revoked_at = now() where id = $1", [u.mgr]);

      const e = await t.asExpectError({ id: u.mgr, iat: 1 }, "select * from public.assignable_people()");

      await t.admin("update public.profiles set session_revoked_at = null where id = $1", [u.mgr]);
      expect(e.code).toBe("42501");
    });
  });

  describe("visible_people", () => {
    const all = () => Object.values(u);

    it("returns only people involved in meetings the caller may view", async () => {
      const staff = await t.as({ id: u.staff }, (q) => q<{ full_name: string }>("select * from public.visible_people($1::uuid[])", [`{${all().join(",")}}`]));

      // staff sees only the umum meeting: leader, notetaker and participants of it. Not the rahasia participant.
      expect(names(staff)).toEqual(["Budi Manager", "Citra Notulis", "Dewi Staf"]);
    });

    it("the participant of a rahasia meeting sees its people; a stranger sees nothing and cannot enumerate users", async () => {
      const outsider = await t.as({ id: u.outsider }, (q) => q<{ full_name: string }>("select * from public.visible_people($1::uuid[])", [`{${all().join(",")}}`]));

      expect(names(outsider)).toEqual(["Budi Manager", "Citra Notulis", "Eko Luar"]);

      const stranger = await t.as({ id: u.stranger }, (q) => q<{ full_name: string }>("select * from public.visible_people($1::uuid[])", [`{${all().join(",")}}`]));

      expect(stranger).toEqual([]);
    });

    it("super admin gets no automatic names for meetings they cannot view; probing a single id leaks nothing", async () => {
      const admin = await t.as({ id: u.admin }, (q) => q<{ full_name: string }>("select * from public.visible_people($1::uuid[])", [`{${u.outsider}}`]));

      expect(admin).toEqual([]);

      const probe = await t.as({ id: u.staff }, (q) => q<{ full_name: string }>("select * from public.visible_people($1::uuid[])", [`{${u.outsider}}`]));

      expect(probe).toEqual([]); // outsider is only on the rahasia meeting the staff user cannot see
    });

    it("a soft-deleted meeting contributes nobody", async () => {
      await t.admin("update public.meetings set deleted_at = now() where id = $1", [umum]);

      const rows = await t.as({ id: u.staff }, (q) => q("select * from public.visible_people($1::uuid[])", [`{${all().join(",")}}`]));

      expect(rows).toEqual([]);
      await t.admin("update public.meetings set deleted_at = null where id = $1", [umum]);
      expect(rahasia).toBeTruthy();
    });

    it("anonymous callers are refused", async () => {
      expect((await t.asExpectError(null, "select * from public.visible_people('{}')")).message).toMatch(/permission denied/i);
    });
  });
});
