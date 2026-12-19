import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261123000000: meeting_set_notetaker. Behaviour follows Demo Mode (assignNotetaker), except that the
 * production audit carries no names. In-memory PostgreSQL through the `authenticated` role.
 */
describe("meetings: assign or change the notetaker", () => {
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
      { key: "next", role: "staff", name: "NAMA-PENANDA-BARU", assignments: [[org.PRG, "Staff"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "gone", role: "staff", active: false },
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

  // Migrasi 20270225000000: pada rapat Internal/Rahasia notulis dipilih dari yang diundang, jadi bawaan di sini rapat Umum.
  const create = (q: Query, cls = "umum", title = "Rapat Notulis", notetaker: string | null = u.notetaker) =>
    q<{ id: string }>(
      `select public.meeting_create(null, $1, 'Tujuan', 'koordinasi', $2, $3::public.meeting_classification, 'luring', 'Ruang A', null,
              '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $4, $5, null, $6::uuid[], '[{"topic":"Pembukaan"}]') as id`,
      [title, org.PRG, cls, u.leader, notetaker, `{${[u.staff, u.mgr, ...(cls === "rahasia" ? [u.next] : [])].join(",")}}`],
    ).then((r) => r[0].id);

  const set = (q: Query, id: string, version: number, who: string | null) =>
    q<{ v: number }>("select public.meeting_set_notetaker($1, $2, $3) as v", [id, version, who]).then((r) => r[0].v);

  const read = async (q: Query, id: string) => {
    await q("reset role");
    const meeting = (await q<{ notetaker_id: string | null; row_version: number; status: string }>("select notetaker_id, row_version, status from public.meetings where id = $1", [id]))[0];
    const participants = (await q<{ user_id: string; attendance_status: string }>("select user_id, attendance_status from public.meeting_participants where meeting_id = $1 order by user_id", [id]));
    const audit = (await q<{ n: number }>("select count(*)::int as n from public.audit_logs"))[0].n;

    return { ...meeting, participants, audit };
  };

  const inTx = (fn: (q: Query) => Promise<void>) => t.as({ id: u.mgr }, fn);

  it.each(["dijadwalkan", "berlangsung", "selesai"])("a manager changes the notetaker of a %s meeting; the new one joins, the old one stays", async (status) => {
    await inTx(async (q) => {
      const id = await create(q);
      let version = 1;

      if (status !== "dijadwalkan") version = (await q<{ v: number }>("select public.meeting_advance($1, $2, 'berlangsung') as v", [id, version]))[0].v;
      if (status === "selesai") version = (await q<{ v: number }>("select public.meeting_advance($1, $2, 'selesai') as v", [id, version]))[0].v;

      const before = await read(q, id);

      await become(q, u.mgr);
      expect(await set(q, id, version, u.next)).toBe(version + 1);

      const after = await read(q, id);

      expect(after).toMatchObject({ notetaker_id: u.next, status, audit: before.audit + 1 });
      expect(after.participants.map((p) => p.user_id).sort()).toEqual([...before.participants.map((p) => p.user_id), u.next].sort());
      expect(after.participants).toContainEqual({ user_id: u.next, attendance_status: "Belum konfirmasi" });
    });
  });

  it("attendance after the start is recorded by the responsible manager only, whoever the notetaker is", async () => {
    await inTx(async (q) => {
      const id = await create(q);
      let version = (await q<{ v: number }>("select public.meeting_advance($1, 1, 'berlangsung') as v", [id]))[0].v;

      version = await set(q, id, version, u.next);

      const rows = JSON.stringify([u.leader, u.notetaker, u.staff, u.mgr, u.next].map((user_id) => ({ user_id, attendance_status: "Hadir" })));
      const roster = () => q("select public.meeting_save_roster($1, $2, $3::jsonb)", [id, version, rows]);

      // Migrasi 20270227000000: notulis (lama maupun baru) tidak mencatat kehadiran orang lain.
      await become(q, u.notetaker);
      expect(await codeOf(q, roster)).toBe("42501");
      await become(q, u.next);
      expect(await codeOf(q, roster)).toBe("42501");
      await become(q, u.mgr);
      expect(await codeOf(q, roster)).toBe("ok");
    });
  });

  it("assigning to a meeting without one keeps recorded attendance of someone already invited; removal is possible", async () => {
    await inTx(async (q) => {
      const id = await create(q, "internal", "Tanpa notulis", null);

      await become(q, u.staff);
      await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.staff]);
      await become(q, u.mgr);

      const version = (await q<{ v: number }>("select row_version as v from public.meetings where id = $1", [id]))[0].v;
      const assigned = await set(q, id, version, u.staff);

      expect((await read(q, id)).participants).toContainEqual({ user_id: u.staff, attendance_status: "Hadir" });

      await become(q, u.mgr);
      await set(q, id, assigned, null);

      const after = await read(q, id);

      expect(after.notetaker_id).toBeNull();
      expect(after.participants.map((p) => p.user_id)).toContain(u.staff);
    });
  });

  it("only a manager in scope may do it: the leader and notetaker are refused, outsiders see 'not found', anonymous is refused", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      for (const [who, code] of [["leader", "42501"], ["notetaker", "42501"], ["staff", "42501"], ["mgrKeu", "P0002"], ["admin", "P0002"]] as const) {
        await become(q, u[who]);
        expect(await codeOf(q, () => set(q, id, 1, u.next)), who).toBe(code);
      }

      await q("reset role");
      await q("set local role anon");
      expect(await codeOf(q, () => set(q, id, 1, u.next))).toBe("42501");
      expect(await read(q, id)).toMatchObject({ notetaker_id: u.notetaker, row_version: 1 });
    });
  });

  it("refuses a cancelled meeting, an inactive or unchanged notetaker, and an old version; nothing changes", async () => {
    await inTx(async (q) => {
      const id = await create(q);
      const before = await read(q, id);

      await become(q, u.mgr);
      expect(await codeOf(q, () => set(q, id, 1, u.gone))).toBe("22023");
      expect(await codeOf(q, () => set(q, id, 1, u.notetaker))).toBe("22023");
      expect(await codeOf(q, () => set(q, id, 7, u.next))).toBe("YP001");
      expect(await read(q, id)).toEqual(before);

      await become(q, u.mgr);
      await q("select public.meeting_cancel($1, 1, 'Narasumber berhalangan')", [id]);
      expect(await codeOf(q, () => set(q, id, 2, u.next))).toBe("55000");
    });
  });

  it("a failing audit entry rolls back the notetaker and the added participant", async () => {
    await inTx(async (q) => {
      const id = await create(q);
      const before = await read(q, id);

      await q("create function public.test_break_audit() returns trigger language plpgsql as 'begin raise exception ''audit rusak (uji)''; end'");
      await q("create trigger test_break_audit before insert on public.audit_logs for each row execute function public.test_break_audit()");
      await become(q, u.mgr);

      expect(await codeOf(q, () => set(q, id, 1, u.next))).toBe("P0001");
      expect(await read(q, id)).toEqual(before);
    });
  });

  it("the audit entry carries no names and a neutral label for a Rahasia meeting", async () => {
    await inTx(async (q) => {
      const id = await create(q, "rahasia", "JUDUL-PENANDA-RAHASIA");

      await set(q, id, 1, u.next);
      await q("reset role");
      const log = (await q("select actor_id, object_label, summary, changes::text as changes from public.audit_logs order by id desc limit 1"))[0];

      expect(log).toMatchObject({ actor_id: u.mgr, object_label: "Rapat Rahasia", summary: "Notulis ditetapkan." });
      expect(JSON.stringify(log)).not.toContain("PENANDA");
      expect((log as { changes: string }).changes).not.toContain(u.next);
    });
  });

  it("only signed-in users may call it", async () => {
    expect(
      await t.admin(
        `select prosecdef, proconfig, has_function_privilege('authenticated', oid, 'execute') as auth, has_function_privilege('anon', oid, 'execute') as anon
           from pg_proc where oid = 'public.meeting_set_notetaker(uuid, integer, uuid)'::regprocedure`,
      ),
    ).toEqual([{ prosecdef: true, proconfig: ['search_path=""'], auth: true, anon: false }]);
  });
});

/** Migrasi 20270225000000: pembatasan notulis ditegakkan database, bukan hanya daftar pilihan. */
describe("meetings: notetaker limits enforced by the database", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "invited", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "outside", role: "staff", assignments: [[org.WKF, "Staff"]] },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "admin", role: "super_admin" },
    ]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  it("rejects the CEO, a Super Admin, an outsider, and (for internal meetings) someone who was not invited", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      await q("select set_config('request.jwt.claims', $1, true)", [claims(u.mgr, Math.floor(Date.now() / 1000) + 10)]);
      await q("set local role authenticated");

      const id = (await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat Batas Notulis', 'Tujuan', 'koordinasi', $1, 'internal', 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $2, null, null, $3::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, u.leader, `{${u.invited}}`],
      ))[0].id;
      const attempt = async (who: string) => {
        await q("savepoint s");
        try {
          await q("select public.meeting_set_notetaker($1, (select row_version from public.meetings where id = $1), $2)", [id, u[who]]);
          await q("release savepoint s");
          return "ok";
        } catch (error) {
          await q("rollback to savepoint s");
          return (error as { code?: string }).code;
        }
      };

      expect(await attempt("ceo")).toBe("22023");
      expect(await attempt("admin")).toBe("22023");
      expect(await attempt("outside")).toBe("22023");
      expect(await attempt("invited")).toBe("ok");
    });
  });
});
