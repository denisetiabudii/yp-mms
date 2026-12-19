import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261122000000: meeting_advance (start and finish) and attendance recording after a meeting has started.
 * Behaviour follows Demo Mode (advanceMeeting, saveRoster). In-memory PostgreSQL through the `authenticated` role.
 */
describe("meetings: start and finish", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "mgrKeu", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "outsider", role: "staff", assignments: [[org.KEU, "Staff"]] },
    ]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(who, Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
  };

  const codeOf = async (q: Query, fn: () => Promise<unknown>) => {
    await q("savepoint s");
    try {
      await fn();
      await q("release savepoint s");
      return "ok";
    } catch (error) {
      await q("rollback to savepoint s");
      return (error as { code?: string }).code ?? "?";
    }
  };

  const create = (q: Query, cls = "internal", title = "Rapat Siklus") =>
    q<{ id: string }>(
      `select public.meeting_create(null, $1, 'Tujuan', 'koordinasi', $2, $3::public.meeting_classification, 'luring', 'Ruang A', null,
              '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $4, $5, null, $6::uuid[], '[{"topic":"Pembukaan"}]') as id`,
      [title, org.PRG, cls, u.leader, u.notetaker, `{${u.staff},${u.mgr}}`],
    ).then((r) => r[0].id);

  const advance = (q: Query, id: string, version: number, to: string | null) =>
    q<{ v: number }>("select public.meeting_advance($1, $2, $3::public.meeting_status) as v", [id, version, to]).then((r) => r[0].v);

  const rows = (attendance: string, extra: string[] = []) => JSON.stringify([u.leader, u.notetaker, u.staff, u.mgr, ...extra].map((user_id) => ({ user_id, attendance_status: attendance, ...(["Izin", "Sakit"].includes(attendance) ? { absence_note: "Alasan uji" } : {}) })));
  const roster = (q: Query, id: string, version: number, json: string) => q<{ v: number }>("select public.meeting_save_roster($1, $2, $3::jsonb) as v", [id, version, json]).then((r) => r[0].v);

  const read = async (q: Query, id: string) => {
    await q("reset role");
    const meeting = (await q<{ status: string; row_version: number }>("select status, row_version from public.meetings where id = $1", [id]))[0];
    const audit = (await q<{ n: number }>("select count(*)::int as n from public.audit_logs"))[0].n;

    return { ...meeting, audit };
  };

  const inTx = (fn: (q: Query) => Promise<void>) => t.as({ id: u.mgr }, fn);

  it.each(["mgr", "leader"])("the %s can start and then finish; each step bumps the version and is audited", async (who) => {
    await inTx(async (q) => {
      const id = await create(q);
      const before = await read(q, id);

      await become(q, u[who]);
      const started = await advance(q, id, 1, "berlangsung");
      const finished = await advance(q, id, started, "selesai");

      expect([started, finished]).toEqual([2, 3]);

      const after = await read(q, id);

      expect(after).toMatchObject({ status: "selesai", row_version: 3, audit: before.audit + 2 });

      const log = await q<{ actor_id: string; summary: string; changes: string }>("select actor_id, summary, changes::text as changes from public.audit_logs order by id desc limit 2");

      expect(log.map((l) => l.summary)).toEqual(["Rapat diselesaikan.", "Rapat dimulai."]);
      expect(log.every((l) => l.actor_id === u[who] && l.changes.includes(id))).toBe(true);
    });
  });

  it("other people cannot start or finish: involved ones are refused, outsiders see 'not found', anonymous is refused", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      for (const [who, code] of [["staff", "42501"], ["notetaker", "42501"], ["mgrKeu", "P0002"], ["outsider", "P0002"], ["admin", "P0002"]] as const) {
        await become(q, u[who]);
        expect(await codeOf(q, () => advance(q, id, 1, "berlangsung")), who).toBe(code);
      }

      await q("reset role");
      await q("set local role anon");
      expect(await codeOf(q, () => advance(q, id, 1, "berlangsung"))).toBe("42501");
      expect(await read(q, id)).toMatchObject({ status: "dijadwalkan", row_version: 1 });
    });
  });

  it("the status only moves forward one step; anything else is refused (55000) and changes nothing", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      for (const to of ["selesai", "dijadwalkan", "dibatalkan", null]) expect(await codeOf(q, () => advance(q, id, 1, to)), String(to)).toBe("55000");

      const v = await advance(q, id, 1, "berlangsung");

      expect(await codeOf(q, () => advance(q, id, v, "berlangsung"))).toBe("55000"); // second click
      expect(await codeOf(q, () => advance(q, id, v, "dijadwalkan"))).toBe("55000");

      const done = await advance(q, id, v, "selesai");

      for (const to of ["berlangsung", "selesai"]) expect(await codeOf(q, () => advance(q, id, done, to))).toBe("55000");
      expect(await read(q, id)).toMatchObject({ status: "selesai", row_version: done });
    });
  });

  it("a cancelled meeting cannot be started", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await q("select public.meeting_cancel($1, 1, 'Narasumber berhalangan')", [id]);
      expect(await codeOf(q, () => advance(q, id, 2, "berlangsung"))).toBe("55000");
    });
  });

  it("an old version is refused with YP001 and changes nothing", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await become(q, u.staff);
      await q("select public.meeting_set_attendance($1, $2, 'Izin', 'Alasan uji')", [id, u.staff]); // version moves on
      const before = await read(q, id);

      await become(q, u.mgr);
      expect(await codeOf(q, () => advance(q, id, 1, "berlangsung"))).toBe("YP001");
      expect(await read(q, id)).toEqual(before);
    });
  });

  it("a failing audit entry rolls the status change back", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await q("reset role");
      await q("create function public.test_break_audit() returns trigger language plpgsql as 'begin raise exception ''audit rusak (uji)''; end'");
      await q("create trigger test_break_audit before insert on public.audit_logs for each row execute function public.test_break_audit()");
      await become(q, u.mgr);

      expect(await codeOf(q, () => advance(q, id, 1, "berlangsung"))).toBe("P0001");
      expect(await read(q, id)).toMatchObject({ status: "dijadwalkan", row_version: 1 });
    });
  });

  it("a Rahasia meeting's audit entries carry the neutral label only", async () => {
    await inTx(async (q) => {
      const id = await create(q, "rahasia", "JUDUL-PENANDA-RAHASIA");

      await become(q, u.leader);
      await advance(q, id, 1, "berlangsung");
      await q("reset role");
      const log = (await q("select object_label, summary, changes::text as changes from public.audit_logs order by id desc limit 1"))[0];

      expect(log).toMatchObject({ object_label: "Rapat Rahasia", summary: "Rapat dimulai." });
      expect(JSON.stringify(log)).not.toContain("PENANDA");
    });
  });

  it("only signed-in users may call it", async () => {
    expect(
      await t.admin(
        `select prosecdef, proconfig, has_function_privilege('authenticated', oid, 'execute') as auth, has_function_privilege('anon', oid, 'execute') as anon
           from pg_proc where oid = 'public.meeting_advance(uuid, integer, public.meeting_status)'::regprocedure`,
      ),
    ).toEqual([{ prosecdef: true, proconfig: ['search_path=""'], auth: true, anon: false }]);
  });

  describe("attendance after the meeting has started", () => {
    it.each(["berlangsung", "selesai"])("%s: the responsible manager records everyone, a participant only themselves (once), and membership is frozen", async (status) => {
      await inTx(async (q) => {
        const id = await create(q);
        let v = await advance(q, id, 1, "berlangsung");

        if (status === "selesai") v = await advance(q, id, v, "selesai");

        // Migrasi 20270227000000: hanya penanggung jawab (pembuat rapat) yang mencatat kehadiran orang lain; notulis tidak.
        await become(q, u.notetaker);
        expect(await codeOf(q, () => roster(q, id, v, rows("Hadir")))).toBe("42501");
        await become(q, u.mgr);
        v = await roster(q, id, v, rows("Hadir"));

        await become(q, u.staff);
        expect(await codeOf(q, () => roster(q, id, v, rows("Sakit")))).toBe("42501");

        await become(q, u.mgr);
        expect(await codeOf(q, () => roster(q, id, v, rows("Hadir", [u.outsider])))).toBe("55000");
        expect(await codeOf(q, () => roster(q, id, v, JSON.stringify(JSON.parse(rows("Hadir")).filter((r: { user_id: string }) => r.user_id !== u.staff))))).toBe("55000");

        await q("reset role");
        expect(await q("select count(*)::int as n from public.meeting_participants where meeting_id = $1 and attendance_status = 'Hadir'", [id])).toEqual([{ n: 4 }]);
      });
    });

    it("a cancelled meeting's attendance stays locked", async () => {
      await inTx(async (q) => {
        const id = await create(q);

        await q("select public.meeting_cancel($1, 1, 'Narasumber berhalangan')", [id]);
        expect(await codeOf(q, () => roster(q, id, 2, rows("Hadir")))).toBe("55000");
      });
    });
  });
});
