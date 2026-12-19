import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CAST, CONFIDENTIAL, INTERNAL, RECOVERY, type Outcome, type Step, type Who } from "../parity/ownership-scenarios";
import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migrasi 20261129000000 dan 20261130000000 dengan skenario yang SAMA dengan Mode Demo (tests/unit/ownership-demo).
 * Pemeriksaan yang ditunda sampai commit dipaksa berjalan setelah tiap langkah.
 */
describe("access authority and responsible managers in the database", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    const manager = (key: Who, node: string, role = "manager") => ({ key, role, assignments: [[node, "Manager"]] as [string, string][] });

    u = await t.seedUsers([
      manager("creator", org.PRG),
      manager("second", org.LAZ, "direktur_unit"),
      manager("grantee", org.PRG),
      manager("member", org.PRG),
      manager("outsider", org.KEU),
      { key: "leader", role: "pimpinan_rapat", assignments: [[org.PRG, "Staff"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "other", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "admin", role: "super_admin", assignments: [] },
      { key: "ceo", role: "ceo", assignments: [] },
    ] as Parameters<TestDb["seedUsers"]>[0]);
    expect(Object.keys(u).sort()).toEqual([...CAST].sort());
  });

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: Who) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [u[who]]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(u[who], Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
  };

  const CODES: Record<string, Outcome> = { "42501": "forbidden", P0002: "not_found", "22023": "invalid", YP002: "last_manager" };
    // YP003 (20270301000000): penanggung jawab biasa berwenang tetapi perubahannya menunggu persetujuan penanggung jawab utama.

  const world = async (q: Query, classification: "rahasia" | "internal") => {
    await become(q, "creator");
    const meetingId = (await q<{ id: string }>("select public.meeting_create(null, 'Rapat Skenario', null, 'koordinasi', $1, $2, 'luring', 'R', null, '2026-11-20T09:00:00+07:00', '2026-11-20T10:00:00+07:00', $3, null, null, $4::uuid[], '[{\"topic\":\"Satu agenda\"}]') as id", [org.PRG, classification, u.leader, `{${u.member},${u.staff}}`]))[0].id;
    const version = async () => (await q<{ v: number }>("select row_version as v from public.meetings where id = $1", [meetingId]))[0].v;

    /** Satu langkah dalam savepoint: berhasil hanya bila perintah DAN pemeriksaan saat commit lolos. */
    const attempt = async (who: Who, sql: string, params: () => Promise<unknown[]> | unknown[], approve?: () => Promise<void>): Promise<Outcome> => {
      await q("reset role");
      const args = await params();

      await become(q, who);
      await q("savepoint step");

      try {
        await q(sql, args);
        await q("set constraints all immediate");
        await q("set constraints all deferred");
        await q("release savepoint step");

        return "ok";
      } catch (error) {
        await q("rollback to savepoint step");
        const code = (error as { code?: string }).code ?? "";

        // Berwenang tetapi perlu persetujuan: diajukan lalu disetujui penanggung jawab utama, sehingga keadaan akhirnya sama seperti sebelum aturan ini.
        if (code === "YP003" && approve) {
          await approve();

          return "ok";
        }

        if (!CODES[code]) throw error;

        return CODES[code];
      }
    };
    const check = async (who: Who, sql: string) => {
      await become(q, who);

      return (await q<{ ok: boolean }>(sql, [meetingId]))[0].ok;
    };

    const run = async (step: Step): Promise<Outcome | boolean> => {
      switch (step.do) {
        case "grant": return attempt(step.by, "select public.meeting_grant_access($1, $2, null)", () => [meetingId, u[step.target]]);
        case "grantEdit": return attempt(step.by, "select public.meeting_grant_access($1, $2, null, true)", () => [meetingId, u[step.target]]);
        case "primary": return attempt(step.by, "select public.meeting_set_primary($1, $2)", () => [meetingId, u[step.target]]);
        case "revoke":
          return attempt(step.by, "select public.meeting_revoke_access($1, $2)", () => [meetingId, u[step.target]], async () => {
            await become(q, step.by);

            const request = (await q<{ r: string }>("select public.meeting_change_request($1, 'cabut_akses', $2::jsonb) as r", [meetingId, JSON.stringify({ user: u[step.target] })]))[0].r;

            await become(q, "creator");
            await q("select public.meeting_change_decide($1, true, null)", [request]);
          });
        case "add": return attempt(step.by, "select public.meeting_add_manager($1, $2)", () => [meetingId, u[step.target]]);
        case "remove": return attempt(step.by, "select public.meeting_remove_manager($1, $2)", () => [meetingId, u[step.target]]);
        case "transfer": return attempt(step.by, "select public.meeting_transfer_manager($1, $2, $3)", () => [meetingId, u[step.from], u[step.target]]);
        case "cancel": return attempt(step.by, "select public.meeting_cancel($1, $2, 'Alasan skenario')", async () => [meetingId, await version()]);
        case "removeParticipant":
          return attempt(step.by, "select public.meeting_save_roster($1, $2, $3::jsonb)", async () => {
            const rows = await q("select user_id, attendance_status, absence_note from public.meeting_participants where meeting_id = $1 and user_id <> $2", [meetingId, u.staff]);

            return [meetingId, await version(), JSON.stringify(rows)];
          });
        case "deactivate": return attempt("admin", "select public.admin_set_user_active($1, false)", () => [u[step.target]]);
        case "reactivate": return attempt("admin", "select public.admin_set_user_active($1, true)", () => [u[step.target]]);
        case "demote": return attempt("admin", "select public.admin_set_user_role($1, 'staff')", () => [u[step.target]]);
        case "unassign": return attempt("admin", "select public.admin_set_user_assignments($1, '[]'::jsonb)", () => [u[step.target]]);
        case "recover": return attempt(step.by, "select public.admin_deactivate_with_replacement($1, $2::jsonb)", () => [u[step.target], JSON.stringify(step.replacement ? [{ meeting_id: meetingId, user_id: u[step.replacement] }] : [])]);
        case "views": return check(step.target, "select exists (select 1 from public.meetings where id = $1) as ok");
        case "managesAccess": return check(step.target, "select public.can_manage_access($1) as ok");
        case "manages": return check(step.target, "select public.can_manage_meeting($1) as ok");
      }
    };
    const eligible = async () => {
      await q("reset role");

      return (await q<{ ok: boolean }>("select public.has_eligible_manager(m.id, m.org_node_id) as ok from public.meetings m where m.id = $1", [meetingId]))[0].ok;
    };

    return { run, eligible, meetingId, attempt };
  };

  it.each([
    ["rahasia", CONFIDENTIAL],
    ["internal", INTERNAL],
    ["rahasia", RECOVERY],
  ] as const)("matches the shared scenarios step by step and never leaves the meeting unmanaged (%s)", async (classification, steps) => {
    await t.as({ id: u.creator }, async (q) => {
      const w = await world(q, classification);

      for (const [index, step] of steps.entries()) {
        expect(await w.run(step), `step ${index + 1}: ${step.why}`).toBe(step.expect);
        expect(await w.eligible(), `step ${index + 1} keeps a manager`).toBe(true);
      }
    });
  });

  it("the invariant holds even for direct writes that bypass the functions", async () => {
    await t.as({ id: u.creator }, async (q) => {
      const w = await world(q, "rahasia");
      const direct = async (sql: string, params: unknown[]) => {
        await q("reset role");
        await q("savepoint d");

        try {
          await q(sql, params);
          await q("set constraints all immediate");
          await q("rollback to savepoint d");

          return "ok";
        } catch (error) {
          await q("rollback to savepoint d");

          return (error as { code?: string }).code;
        }
      };

      expect(await direct("delete from public.meeting_managers where meeting_id = $1", [w.meetingId])).toBe("YP002");
      expect(await direct("update public.profiles set is_active = false where id = $1", [u.creator])).toBe("YP002");
      expect(await direct("update public.profiles set role = 'staff' where id = $1", [u.creator])).toBe("YP002");
      expect(await direct("delete from public.user_assignments where user_id = $1", [u.creator])).toBe("YP002");
      expect(await direct("update public.meetings set org_node_id = $2 where id = $1", [w.meetingId, org.KEU])).toBe("YP002");
      expect(await direct("insert into public.meetings (title, meeting_type_id, org_node_id, classification, mode, location, starts_at, ends_at, leader_id, created_by) select 'Tanpa pengelola', meeting_type_id, org_node_id, 'rahasia', mode, location, starts_at, ends_at, leader_id, created_by from public.meetings where id = $1", [w.meetingId])).toBe("YP002");
      // Rapat Internal tidak diwajibkan, tetapi tidak dapat dijadikan Rahasia tanpa penanggung jawab.
      const plain = await world(q, "internal");

      expect(await direct("delete from public.meeting_managers where meeting_id = $1", [plain.meetingId])).toBe("ok");
    });
  });

  it("without a notetaker, only the person, or a manager, records attendance (previously anyone who could view)", async () => {
    await t.as({ id: u.creator }, async (q) => {
      const w = await world(q, "internal");
      const set = (who: Who, target: Who) => w.attempt(who, "select public.meeting_set_attendance($1, $2, 'Hadir')", () => [w.meetingId, u[target]]);

      await q("reset role");
      expect((await q<{ n: string | null }>("select notetaker_id as n from public.meetings where id = $1", [w.meetingId]))[0].n).toBeNull();
      expect(await set("staff", "member")).toBe("forbidden");
      expect(await set("leader", "member")).toBe("forbidden");
      expect(await set("staff", "staff")).toBe("ok");
      expect(await set("second", "member")).toBe("forbidden"); // a manager of the unit is not a manager of this meeting
      expect(await set("creator", "member")).toBe("ok");
    });
  });

  it("no role but the owner can write the authority tables directly, and the retired functions refuse everyone", async () => {
    for (const role of ["anon", "authenticated", "service_role"]) {
      for (const table of ["meetings", "meeting_participants", "meeting_access", "meeting_managers"]) {
        const [p] = await t.admin<{ i: boolean; u: boolean; d: boolean }>("select has_table_privilege($1, $2, 'insert') as i, has_table_privilege($1, $2, 'update') as u, has_table_privilege($1, $2, 'delete') as d", [role, `public.${table}`]);

        expect(p, `${role} ${table}`).toEqual({ i: false, u: false, d: false });
      }
      for (const fn of ["public.meeting_update(uuid,integer,text,text,text,text,uuid,public.meeting_classification,public.meeting_mode,text,text,timestamptz,timestamptz,uuid,uuid,uuid)", "public.meeting_set_roster(uuid,uuid[])"]) {
        expect((await t.admin<{ x: boolean }>("select has_function_privilege($1, $2, 'execute') as x", [role, fn]))[0].x, `${role} ${fn}`).toBe(false);
      }
    }
    // Pemilik database pun mendapat penolakan dari fungsi yang dipensiunkan.
    await expect(t.admin("select public.meeting_set_roster('00000000-0000-4000-8000-000000000000', '{}'::uuid[])")).rejects.toMatchObject({ code: "0A000" });
    await expect(t.admin("select public.meeting_update('00000000-0000-4000-8000-000000000000', 1, null, 'x', null, 'x', '00000000-0000-4000-8000-000000000000', 'umum', 'luring', null, null, now(), now(), '00000000-0000-4000-8000-000000000000', null, null)")).rejects.toMatchObject({ code: "0A000" });
  });

  it("clients cannot write the responsibility table, and only responsible managers read its list", async () => {
    await t.as({ id: u.creator }, async (q) => {
      const w = await world(q, "rahasia");

      await become(q, "creator");
      await q("select public.meeting_grant_access($1, $2, null)", [w.meetingId, u.grantee]);
      expect(await q("select user_id from public.meeting_managers where meeting_id = $1", [w.meetingId])).toHaveLength(1);

      for (const who of ["grantee", "member", "staff", "admin"] as const) {
        await become(q, who);
        expect(await q("select user_id from public.meeting_managers where meeting_id = $1", [w.meetingId]), who).toHaveLength(0);
        expect(await q("select user_id from public.meeting_access where meeting_id = $1 and user_id <> $2", [w.meetingId, u[who]]), who).toHaveLength(0);
        await q("savepoint s");
        await expect(q("insert into public.meeting_managers (meeting_id, user_id) values ($1, $2)", [w.meetingId, u[who]]), who).rejects.toMatchObject({ code: "42501" });
        await q("rollback to savepoint s");
      }
    });
  });
});
