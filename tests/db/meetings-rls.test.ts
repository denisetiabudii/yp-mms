import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

/**
 * Security tests for the meeting core schema (migration 20261116000000).
 * Everything runs through real RLS as the `authenticated` role; ground truth is read as the owner.
 *
 * Interim policy under test (PRD 20.2 no.1 not yet decided, strictest reading of PRD 5.1):
 *  - rahasia  : leader, notetaker, participants and explicit meeting_access grants ONLY.
 *  - internal : the above + managerial roles whose scope covers the meeting's org node.
 *  - umum     : the above + anyone assigned to the same unit.
 *  - super_admin gets no automatic access to rahasia content; the ceo sees every meeting (owner decision 2026-12-15).
 */
describe("meetings: can_view_meeting and RLS", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let m: Record<string, string>;
  let typeId: string;

  async function createMeeting(
    key: string,
    opts: { classification: string; node: string; title?: string; deleted?: boolean; leader?: string; notetaker?: string | null },
  ) {
    // Rapat Rahasia wajib punya penanggung jawab (migrasi 22): pengguna khusus yang tidak ikut matriks keterlihatan.
    const rows = await t.admin<{ id: string }>(
      `with created as (
         insert into public.meetings
           (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, notetaker_id, created_by, deleted_at)
         values ($1, $2, $3, $4, now() + interval '1 day', now() + interval '1 day 2 hours', $5, $6, $5, $7)
         returning id, classification
       ), owned as (
         insert into public.meeting_managers (meeting_id, user_id) select id, $8 from created where classification = 'rahasia'
       )
       select id from created`,
      [
        opts.title ?? `Rapat ${key}`,
        typeId,
        opts.node,
        opts.classification,
        opts.leader ?? u.leader,
        opts.notetaker === undefined ? u.notetaker : opts.notetaker,
        opts.deleted ? new Date().toISOString() : null,
        u.owner,
      ],
    );
    m[key] = rows[0].id;
  }

  /** Titles of meetings the user can read through the table (what the app and search would see). */
  async function visibleTo(userKey: string, iat?: number) {
    const rows = await t.as({ id: u[userKey], iat }, (q) => q<{ title: string }>("select title from public.meetings order by title"));
    return rows.map((r) => r.title);
  }

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    m = {};

    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "dirLaz", role: "direktur_unit", assignments: [[org.LAZ, "Direktur"]] },
      { key: "leader", role: "manager", name: "Pimpinan Rapat", assignments: [[org.PRG, "Manager"]] },
      { key: "mgrKeu", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "staffPrg", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "staffWkf", role: "staff", assignments: [[org.WKF, "Staff"]] },
      { key: "invited", role: "staff", assignments: [[org.WKF, "Staff"]] },
      { key: "wkfLead", role: "manager", assignments: [[org.WKF, "Manager"]] },
      { key: "granted", role: "staff" },
      { key: "outsider", role: "staff" },
      { key: "impostor", role: "staff", name: "Pimpinan Rapat" },
      { key: "gone", role: "staff" },
      { key: "owner", role: "manager", assignments: [[org.PRG, "Manager"]] },
    ]);

    typeId = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;

    await createMeeting("umum", { classification: "umum", node: org.PRG });
    await createMeeting("internal", { classification: "internal", node: org.PRG });
    await createMeeting("rahasia", { classification: "rahasia", node: org.PRG });
    await createMeeting("wkfUmum", { classification: "umum", node: org.WKF, title: "Rapat wkfUmum", leader: u.wkfLead, notetaker: null });
    await createMeeting("deleted", { classification: "umum", node: org.PRG, deleted: true, title: "Rapat dihapus" });

    for (const key of ["umum", "internal", "rahasia"]) {
      await t.admin("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [m[key], u.invited]);
      await t.admin("insert into public.meeting_agendas (meeting_id, position, topic) values ($1, 1, 'Pembukaan')", [m[key]]);
    }
    // 'gone' was a participant before being deactivated.
    await t.admin("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [m.rahasia, u.gone]);
    await t.admin("update public.profiles set is_active = false where id = $1", [u.gone]);

    await t.admin("insert into public.meeting_access (meeting_id, user_id, granted_by) values ($1, $2, $3)", [m.rahasia, u.granted, u.leader]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  const UMUM = "Rapat umum";
  const INTERNAL = "Rapat internal";
  const RAHASIA = "Rapat rahasia";
  const WKF = "Rapat wkfUmum";

  describe("who sees what", () => {
    it("leader sees all of their meetings", async () => {
      expect(await visibleTo("leader")).toEqual([INTERNAL, RAHASIA, UMUM]);
    });

    it("notetaker sees all meetings they take minutes for", async () => {
      expect(await visibleTo("notetaker")).toEqual([INTERNAL, RAHASIA, UMUM]);
    });

    it("an invited participant sees the meetings they are invited to, even from another unit", async () => {
      expect(await visibleTo("invited")).toEqual([INTERNAL, RAHASIA, UMUM, WKF]);
    });

    it("a user with an explicit access grant sees only the granted rahasia meeting", async () => {
      expect(await visibleTo("granted")).toEqual([RAHASIA]);
    });

    it("same-department staff who are not invited see only the umum meeting", async () => {
      expect(await visibleTo("staffPrg")).toEqual([UMUM]);
    });

    it("staff of another unit see only their own unit's umum meeting", async () => {
      expect(await visibleTo("staffWkf")).toEqual([WKF]);
    });

    it("a user with no assignment and no invitation sees nothing", async () => {
      expect(await visibleTo("outsider")).toEqual([]);
    });

    it("a manager of another department in the same unit sees none of this department's meetings (rights go down, not sideways)", async () => {
      expect(await visibleTo("mgrKeu")).toEqual([]);
    });

    it("a unit director sees umum and internal within their scope, but never rahasia", async () => {
      expect(await visibleTo("dirLaz")).toEqual([INTERNAL, UMUM]);
    });

    it("a group-wide CEO sees every meeting everywhere, rahasia included, without an invitation", async () => {
      expect(await visibleTo("ceo")).toEqual([INTERNAL, RAHASIA, UMUM, WKF]);
    });

    it("a super admin has no automatic access to meeting content", async () => {
      expect(await visibleTo("admin")).toEqual([]);
    });

    it("soft-deleted meetings are invisible to everybody, including their leader", async () => {
      for (const who of ["leader", "notetaker", "invited", "dirLaz", "ceo", "staffPrg"]) {
        expect(await visibleTo(who)).not.toContain("Rapat dihapus");
      }
    });

    it("a deactivated user sees nothing, even for meetings they were invited to", async () => {
      expect(await visibleTo("gone")).toEqual([]);
    });

    it("a user whose session was revoked loses access until they sign in again", async () => {
      await t.admin("update public.profiles set employee_no = 'YP-0001' where id = $1", [u.leader]); // owner => stamps session_revoked_at
      const [row] = await t.admin<{ e: number }>("select floor(extract(epoch from session_revoked_at))::int e from public.profiles where id = $1", [u.leader]);

      expect(await visibleTo("leader", row.e - 60)).toEqual([]);
      expect(await visibleTo("leader", row.e + 60)).toEqual([INTERNAL, RAHASIA, UMUM]);
    });

    it("a display name that matches the leader's grants nothing (no name-based authorization)", async () => {
      const [{ full_name }] = await t.admin<{ full_name: string }>("select full_name from public.profiles where id = $1", [u.impostor]);
      expect(full_name).toBe("Pimpinan Rapat");
      expect(await visibleTo("impostor")).toEqual([]);
    });
  });

  describe("direct access (IDOR) and search", () => {
    it("fetching a forbidden meeting by id returns no rows, same as an id that does not exist", async () => {
      const forbidden = await t.as({ id: u.staffPrg }, (q) => q("select * from public.meetings where id = $1", [m.rahasia]));
      const missing = await t.as({ id: u.staffPrg }, (q) => q("select * from public.meetings where id = $1", [t.uuid()]));
      expect(forbidden).toEqual([]);
      expect(missing).toEqual([]);
    });

    it("can_view_meeting gives the same answer for a forbidden id and an unknown id", async () => {
      const [a, b] = await t.as({ id: u.staffPrg }, async (q) => [
        (await q<{ v: boolean }>("select public.can_view_meeting($1) v", [m.rahasia]))[0].v,
        (await q<{ v: boolean }>("select public.can_view_meeting($1) v", [t.uuid()]))[0].v,
      ]);
      expect(a).toBe(false);
      expect(b).toBe(false);
    });

    it("child rows of a forbidden meeting are not readable either", async () => {
      const q = (who: string) =>
        t.as({ id: u[who] }, async (query) => ({
          participants: (await query("select * from public.meeting_participants where meeting_id = $1", [m.rahasia])).length,
          agendas: (await query("select * from public.meeting_agendas where meeting_id = $1", [m.rahasia])).length,
          grants: (await query("select * from public.meeting_access where meeting_id = $1", [m.rahasia])).length,
        }));

      expect(await q("staffPrg")).toEqual({ participants: 0, agendas: 0, grants: 0 });
      expect(await q("outsider")).toEqual({ participants: 0, agendas: 0, grants: 0 });
    });

    it("child rows are readable by people who can view the meeting", async () => {
      const invited = await t.as({ id: u.invited }, async (query) => ({
        participants: (await query("select * from public.meeting_participants where meeting_id = $1", [m.rahasia])).length,
        agendas: (await query("select * from public.meeting_agendas where meeting_id = $1", [m.rahasia])).length,
      }));
      expect(invited).toEqual({ participants: 2, agendas: 1 });
    });

    it("the CEO reads the child rows of any meeting too, but access grants stay private to grantee and leader", async () => {
      const rows = await t.as({ id: u.ceo }, async (query) => ({
        participants: (await query("select * from public.meeting_participants where meeting_id = $1", [m.rahasia])).length,
        agendas: (await query("select * from public.meeting_agendas where meeting_id = $1", [m.rahasia])).length,
        grants: (await query("select * from public.meeting_access where meeting_id = $1", [m.rahasia])).length,
      }));

      expect(rows).toEqual({ participants: 2, agendas: 1, grants: 0 });
    });

    it("a title search never returns rahasia meetings to people who may not open them", async () => {
      const search = (who: string) =>
        t.as({ id: u[who] }, (q) => q<{ title: string }>("select title from public.meetings where title ilike $1", ["%rahasia%"]));

      for (const who of ["staffPrg", "mgrKeu", "dirLaz", "admin", "outsider", "staffWkf"]) {
        expect(await search(who)).toEqual([]);
      }
      expect((await search("ceo")).map((r) => r.title)).toEqual([RAHASIA]); // the CEO sees every meeting
      expect((await search("invited")).map((r) => r.title)).toEqual([RAHASIA]);
      expect((await search("granted")).map((r) => r.title)).toEqual([RAHASIA]);
    });

    it("access grants are visible to the grantee and the leader, not to other viewers", async () => {
      const count = (who: string) => t.as({ id: u[who] }, async (q) => (await q("select * from public.meeting_access")).length);
      expect(await count("granted")).toBe(1);
      expect(await count("leader")).toBe(1);
      expect(await count("invited")).toBe(0);
      expect(await count("notetaker")).toBe(0);
      expect(await count("staffPrg")).toBe(0);
    });
  });

  describe("write paths are closed until Phase 2", () => {
    const insertMeeting = () => ({
      sql: `insert into public.meetings (title, meeting_type_id, org_node_id, starts_at, ends_at, leader_id, created_by)
            values ('Rapat Palsu', $1, $2, now(), now() + interval '1 hour', $3, $3)`,
      params: [typeId, org.PRG, u.leader],
    });

    it("anonymous users cannot even read meetings", async () => {
      expect((await t.asExpectError(null, "select * from public.meetings")).message).toMatch(/permission denied/i);
    });

    it("nobody can insert meetings through the API, not even a super admin or the leader", async () => {
      const { sql, params } = insertMeeting();
      for (const who of ["admin", "leader", "ceo", "staffPrg"]) {
        expect((await t.asExpectError({ id: u[who] }, sql, params)).message).toMatch(/permission denied/i);
      }
    });

    it("nobody can update or delete meetings through the API", async () => {
      for (const who of ["admin", "leader", "ceo"]) {
        expect((await t.asExpectError({ id: u[who] }, "update public.meetings set title = 'Diretas'")).message).toMatch(/permission denied/i);
        expect((await t.asExpectError({ id: u[who] }, "delete from public.meetings")).message).toMatch(/permission denied/i);
      }
    });

    it("users cannot grant themselves access to a rahasia meeting", async () => {
      const err = await t.asExpectError(
        { id: u.staffPrg },
        "insert into public.meeting_access (meeting_id, user_id) values ($1, $2)",
        [m.rahasia, u.staffPrg],
      );
      expect(err.message).toMatch(/permission denied/i);
    });

    it("users cannot add themselves as participants or edit agendas", async () => {
      const a = await t.asExpectError({ id: u.staffPrg }, "insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [m.rahasia, u.staffPrg]);
      const b = await t.asExpectError({ id: u.leader }, "update public.meeting_agendas set topic = 'Diretas'");
      expect(a.message).toMatch(/permission denied/i);
      expect(b.message).toMatch(/permission denied/i);
    });

    it("authorization helpers cannot be called by anonymous users, and internal helpers not by anyone", async () => {
      expect((await t.asExpectError(null, "select public.can_view_meeting($1)", [m.umum])).message).toMatch(/permission denied/i);
      expect((await t.asExpectError({ id: u.admin }, "select public.org_node_unit($1)", [org.PRG])).message).toMatch(/permission denied/i);
      expect((await t.asExpectError({ id: u.admin }, "select public.meetings_guard()")).message).toMatch(/permission denied/i);
    });
  });

  describe("meeting types", () => {
    it("every active user can read them; nobody writes directly (changes go through the approval-gated function)", async () => {
      const read = await t.as({ id: u.outsider }, (q) => q("select * from public.meeting_types"));
      expect(read).toHaveLength(5);

      // RLS hides the write: zero rows are updated and the data is unchanged.
      const denied = await t.as({ id: u.staffPrg }, (q) => q("update public.meeting_types set name = 'Diretas' returning id"));
      expect(denied).toEqual([]);
      const names = await t.admin<{ name: string }>("select name from public.meeting_types where name = 'Diretas'");
      expect(names).toEqual([]);
      const insertDenied = await t.asExpectError({ id: u.staffPrg }, "insert into public.meeting_types (code, name) values ('palsu', 'Rapat Palsu')");
      expect(insertDenied.message).toMatch(/row-level security/i);
      // Sejak M71 tidak ada tulis langsung, bahkan untuk Super Admin: perubahan hanya lewat admin_save_meeting_type (digerbang persetujuan).
      const direct = await t.as({ id: u.admin }, (q) => q("update public.meeting_types set name = 'Rapat Rutin Mingguan' where code = 'rutin' returning id"));
      expect(direct).toEqual([]);
    });

    it("a deactivated user cannot read them", async () => {
      expect(await t.as({ id: u.gone }, (q) => q("select * from public.meeting_types"))).toEqual([]);
    });
  });

  describe("business rules enforced by the database", () => {
    const base = (over: Record<string, unknown> = {}) => {
      const v = {
        title: "Rapat Uji",
        node: org.PRG,
        starts: "2026-12-01T09:00:00Z",
        ends: "2026-12-01T10:00:00Z",
        leader: u.leader,
        status: "dijadwalkan",
        cancelledAt: null as string | null,
        reason: null as string | null,
        ...over,
      };
      return t.admin(
        `insert into public.meetings (title, meeting_type_id, org_node_id, starts_at, ends_at, leader_id, created_by, status, cancelled_at, cancel_reason)
         values ($1, $2, $3, $4, $5, $6, $6, $7, $8, $9)`,
        [v.title, typeId, v.node, v.starts, v.ends, v.leader, v.status, v.cancelledAt, v.reason],
      );
    };

    it("rejects a meeting that ends before it starts", async () => {
      await expect(base({ ends: "2026-12-01T08:00:00Z" })).rejects.toThrow(/meetings_time_order/);
    });

    it("accepts a meeting owned by the root group at table level (the right to create is checked elsewhere)", async () => {
      await expect(base({ node: org.GRUP })).resolves.toBeDefined();
      await t.admin("delete from public.meetings where org_node_id = $1", [org.GRUP]);
    });

    it("rejects a meeting in an inactive department", async () => {
      await t.admin("update public.org_nodes set is_active = false where id = $1", [org.MKT]);
      try {
        await expect(base({ node: org.MKT })).rejects.toThrow(/nonaktif/i);
      } finally {
        await t.admin("update public.org_nodes set is_active = true where id = $1", [org.MKT]);
      }
    });

    it("rejects a deactivated leader", async () => {
      await expect(base({ leader: u.gone })).rejects.toThrow(/Pimpinan rapat harus pengguna aktif/i);
    });

    it("rejects a too-short title", async () => {
      await expect(base({ title: "ab" })).rejects.toThrow();
    });

    it("requires a reason when a meeting is cancelled, and a timestamp that matches the status", async () => {
      await expect(base({ status: "dibatalkan", cancelledAt: "2026-11-30T00:00:00Z", reason: "x" })).rejects.toThrow(/meetings_cancel_consistent/);
      await expect(base({ status: "dibatalkan", reason: "Narasumber berhalangan" })).rejects.toThrow(/meetings_cancel_consistent/);
      await expect(base({ status: "dijadwalkan", cancelledAt: "2026-11-30T00:00:00Z" })).rejects.toThrow(/meetings_cancel_consistent/);
      await expect(base({ status: "dibatalkan", cancelledAt: "2026-11-30T00:00:00Z", reason: "Narasumber berhalangan" })).resolves.toBeDefined();
    });

    it("rejects the same participant twice and unknown attendance statuses", async () => {
      await expect(t.admin("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [m.umum, u.invited])).rejects.toThrow(/duplicate key/i);
      await expect(
        t.admin("insert into public.meeting_participants (meeting_id, user_id, attendance_status) values ($1, $2, 'Mungkin')", [m.umum, u.staffPrg]),
      ).rejects.toThrow(/Status kehadiran tidak dikenal/i);
    });

    it("accepts every attendance status configured in app_settings", async () => {
      const statuses = await t.admin<{ v: string }>("select jsonb_array_elements_text(value) v from public.app_settings where key = 'attendance_statuses'");
      expect(statuses.length).toBeGreaterThanOrEqual(7);
      await t.admin("delete from public.meeting_participants where meeting_id = $1 and user_id = $2", [m.umum, u.staffPrg]);
      // Aturan waktu dan alasan (20261207000000) diuji di remediation.test.ts; di sini hanya daftar status yang sah.
      await t.admin("alter table public.meeting_participants disable trigger meeting_participants_attendance_rules");
      for (const { v } of statuses) {
        await t.admin(
          `insert into public.meeting_participants (meeting_id, user_id, attendance_status) values ($1, $2, $3)
           on conflict (meeting_id, user_id) do update set attendance_status = excluded.attendance_status`,
          [m.umum, u.staffPrg, v],
        );
      }
      await t.admin("alter table public.meeting_participants enable trigger meeting_participants_attendance_rules");
    });

    it("rejects deactivated users as new participants", async () => {
      await expect(t.admin("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [m.umum, u.gone])).rejects.toThrow(/pengguna aktif/i);
    });

    it("rejects duplicate agenda positions but allows re-ordering inside one transaction", async () => {
      await t.admin("insert into public.meeting_agendas (meeting_id, position, topic) values ($1, 2, 'Pembahasan')", [m.umum]);

      await expect(
        t.db.exec(`begin; insert into public.meeting_agendas (meeting_id, position, topic) values ('${m.umum}', 1, 'Dobel'); commit;`),
      ).rejects.toThrow(/meeting_agendas_position_unique/);
      await t.db.exec("rollback");

      await t.db.exec(
        `begin;
         update public.meeting_agendas set position = 3 where meeting_id = '${m.umum}' and position = 1;
         update public.meeting_agendas set position = 1 where meeting_id = '${m.umum}' and position = 2;
         update public.meeting_agendas set position = 2 where meeting_id = '${m.umum}' and position = 3;
         commit;`,
      );
      const order = await t.admin<{ topic: string }>("select topic from public.meeting_agendas where meeting_id = $1 order by position", [m.umum]);
      expect(order.map((r) => r.topic)).toEqual(["Pembahasan", "Pembukaan"]);
    });

    it("keeps meeting history: a user who leads a meeting cannot be hard-deleted", async () => {
      await expect(t.admin("delete from auth.users where id = $1", [u.leader])).rejects.toThrow(/foreign key|violates/i);
    });

    it("a meeting must reference a real meeting type", async () => {
      await expect(
        t.admin(
          `insert into public.meetings (title, meeting_type_id, org_node_id, starts_at, ends_at, leader_id, created_by)
           values ('Rapat Uji', $1, $2, now(), now() + interval '1 hour', $3, $3)`,
          [t.uuid(), org.PRG, u.leader],
        ),
      ).rejects.toThrow(/foreign key/i);
    });
  });

  describe("audit trail of access grants", () => {
    it("records who was given and who lost access to a meeting", async () => {
      const [{ n: before }] = await t.admin<{ n: string }>("select count(*) n from public.audit_logs where object_type = 'Akses Rapat'");

      await t.admin("insert into public.meeting_access (meeting_id, user_id, granted_by) values ($1, $2, $3)", [m.internal, u.outsider, u.leader]);
      await t.admin("delete from public.meeting_access where meeting_id = $1 and user_id = $2", [m.internal, u.outsider]);

      const rows = await t.admin<{ action: string; summary: string; object_label: string }>(
        "select action, summary, object_label from public.audit_logs where object_type = 'Akses Rapat' order by id",
      );
      expect(rows.length - Number(before)).toBe(2);
      const last2 = rows.slice(-2);
      expect(last2.map((r) => r.action)).toEqual(["Beri akses rapat", "Cabut akses rapat"]);
      expect(last2[0].object_label).toBe(INTERNAL);
      expect(last2[0].summary).toContain("outsider");
    });
  });
});
