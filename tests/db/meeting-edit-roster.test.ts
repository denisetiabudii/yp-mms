import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * meeting_save and meeting_save_roster (migration 20261120000000): atomic edit + roster, optimistic concurrency,
 * authorization, meeting-state restrictions, preserved attendance, change history and content-free audit.
 * Runs on in-memory PostgreSQL through the real `authenticated` role.
 */
describe("meetings: atomic save and roster", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  const WHEN = { starts: "2026-12-10T09:00:00+07:00", ends: "2026-12-10T11:00:00+07:00" };
  const MOVED = { starts: "2026-12-11T09:00:00+07:00", ends: "2026-12-11T11:00:00+07:00" };
  const AGENDA = [{ topic: "Pembukaan", duration_minutes: 10 }, { topic: "Pembahasan" }];

  type Save = {
    version: number; reason: string | null; title: string; purpose: string | null; type: string; node: string; cls: string; mode: string;
    location: string | null; url: string | null; starts: string; ends: string; leader: string; notetaker: string | null; moderator: string | null;
    participants: string[]; agendas: unknown[];
  };

  const create = (q: Query, o: { cls?: string; participants?: string[]; title?: string; moderator?: string | null } = {}) =>
    q<{ id: string }>(
      `select public.meeting_create(null, $1, 'Tujuan', 'koordinasi', $2::uuid, $3::public.meeting_classification, 'luring', 'Ruang A', null,
              $4::timestamptz, $5::timestamptz, $6::uuid, $7::uuid, $8::uuid, $9::uuid[], $10::jsonb) as id`,
      [o.title ?? "Rapat Koordinasi Program", org.PRG, o.cls ?? "internal", WHEN.starts, WHEN.ends, u.mgr, u.notetaker, o.moderator ?? null,
        `{${(o.participants ?? [u.staff]).join(",")}}`, JSON.stringify(AGENDA)],
    ).then((r) => r[0].id);

  const save = (q: Query, id: string, o: Partial<Save> = {}) =>
    q<{ v: number }>(
      `select public.meeting_save($1::uuid, $2, $3, $4, $5, $6, $7::uuid, $8::public.meeting_classification, $9::public.meeting_mode, $10, $11,
              $12::timestamptz, $13::timestamptz, $14::uuid, $15::uuid, $16::uuid, $17::uuid[], $18::jsonb) as v`,
      [id, o.version ?? 1, o.reason ?? null, o.title ?? "Rapat Koordinasi Program", o.purpose ?? "Tujuan", o.type ?? "koordinasi", o.node ?? org.PRG,
        o.cls ?? "internal", o.mode ?? "luring", o.location === undefined ? "Ruang A" : o.location, o.url ?? null, o.starts ?? WHEN.starts, o.ends ?? WHEN.ends,
        o.leader ?? u.mgr, o.notetaker === undefined ? u.notetaker : o.notetaker, o.moderator ?? null,
        `{${(o.participants ?? [u.mgr, u.notetaker, u.staff]).join(",")}}`, JSON.stringify(o.agendas ?? AGENDA)],
    ).then((r) => r[0].v);

  const roster = (q: Query, id: string, version: number, rows: [string, string][]) =>
    q<{ v: number }>("select public.meeting_save_roster($1::uuid, $2, $3::jsonb) as v", [id, version, JSON.stringify(rows.map(([user_id, attendance_status]) => ({ user_id, attendance_status, ...(["Izin", "Sakit"].includes(attendance_status as string) ? { absence_note: "Alasan uji" } : {}) })))]).then((r) => r[0].v);

  const base = (): [string, string][] => [[u.mgr, "Belum konfirmasi"], [u.notetaker, "Belum konfirmasi"], [u.staff, "Belum konfirmasi"]];

  /** Switch identity inside an open transaction (PostgREST-style claims). */
  const become = async (q: Query, who: string | null) => {
    await q("reset role");
    if (!who) return;
    await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(who, Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
  };

  /** Expect a statement to fail without aborting the surrounding transaction. */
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

  const snapshot = async (q: Query, id: string) => {
    await q("reset role");
    const meeting = (await q("select title, purpose, classification, location, starts_at, row_version, leader_id, notetaker_id from public.meetings where id = $1", [id]))[0];
    const participants = await q("select user_id, attendance_status from public.meeting_participants where meeting_id = $1 order by user_id", [id]);
    const agendas = await q("select id, position, topic, owner_id, duration_minutes from public.meeting_agendas where meeting_id = $1 order by position", [id]);
    const history = (await q<{ n: number }>("select count(*)::int as n from public.meeting_change_history where meeting_id = $1", [id]))[0].n;
    const audit = (await q<{ n: number }>("select count(*)::int as n from public.audit_logs"))[0].n;

    return { meeting, participants, agendas, history, audit };
  };

  const inTx = <T>(fn: (q: Query) => Promise<T>) => t.as({ id: u.mgr }, fn);

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "mgr2", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "mgrKeu", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "other", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "gone", role: "staff", active: false },
    ]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  describe("persistence", () => {
    it("saves every field, participants and agenda, and they are still there after commit in a new session", async () => {
      await t.db.exec("begin");
      const q: Query = async (sql, params = []) => (await t.db.query(sql, params)).rows as never;

      await become(q, u.mgr);
      const id = await create(q);
      const version = await save(q, id, { title: "Judul Baru", purpose: "Tujuan baru", type: "evaluasi", mode: "hibrida", location: "Ruang B", url: "https://rapat.example/x", moderator: u.other, reason: "Ruangan pindah", participants: [u.mgr, u.notetaker, u.other], agendas: [{ topic: "Agenda Satu", owner_id: u.other, duration_minutes: 30 }], ...MOVED });

      await q("reset role");
      await t.db.exec("commit");
      expect(version).toBe(2);

      await t.as({ id: u.mgr }, async (fresh) => {
        const m = (await fresh<Record<string, unknown>>("select m.*, t.code from public.meetings m join public.meeting_types t on t.id = m.meeting_type_id where m.id = $1", [id]))[0];

        expect(m).toMatchObject({ title: "Judul Baru", purpose: "Tujuan baru", code: "evaluasi", mode: "hibrida", location: "Ruang B", meeting_url: "https://rapat.example/x", moderator_id: u.other, row_version: 2 });
        expect(new Date(m.starts_at as string).toISOString()).toBe(new Date(MOVED.starts).toISOString());
        expect((await fresh<{ user_id: string }>("select user_id from public.meeting_participants where meeting_id = $1", [id])).map((p) => p.user_id).sort()).toEqual([u.mgr, u.notetaker, u.other].sort());
        expect(await fresh("select position, topic, owner_id, duration_minutes from public.meeting_agendas where meeting_id = $1", [id])).toEqual([{ position: 1, topic: "Agenda Satu", owner_id: u.other, duration_minutes: 30 }]);
      });
    });

    it("keeps recorded attendance and agenda ids when they do not change; leader, notetaker and moderator stay participants", async () => {
      await inTx(async (q) => {
        const id = await create(q, { moderator: u.other });

        await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.staff]);
        const before = await snapshot(q, id);

        await become(q, u.mgr);
        await save(q, id, { version: (before.meeting as { row_version: number }).row_version, title: "Judul Lain", moderator: u.other, participants: [u.staff] });

        const after = await snapshot(q, id);

        expect(after.agendas).toEqual(before.agendas);
        expect(after.participants.map((p) => (p as { user_id: string }).user_id).sort()).toEqual([u.mgr, u.notetaker, u.other, u.staff].sort());
        expect(after.participants).toContainEqual({ user_id: u.staff, attendance_status: "Hadir" });
      });
    });
  });

  describe("authorization and state", () => {
    it("only a manager in scope may save; invisible meetings read as not found; anonymous is refused", async () => {
      let id = "";

      await inTx(async (q) => {
        id = await create(q);

        for (const [who, code] of [[u.staff, "42501"], [u.notetaker, "42501"], [u.mgrKeu, "P0002"], [u.admin, "P0002"]] as const) {
          await become(q, who);
          expect(await codeOf(q, () => save(q, id, { title: "Tidak boleh" })), who).toBe(code);
        }

        await q("reset role");
        await q("set local role anon");
        expect(await codeOf(q, () => save(q, id, { title: "Tidak boleh" }))).toBe("42501");
        expect(await codeOf(q, () => roster(q, id, 1, base()))).toBe("42501");
      });
    });

    it("the old update and roster functions can no longer be called by clients", async () => {
      await inTx(async (q) => {
        const id = await create(q);

        expect(await codeOf(q, () => q("select public.meeting_update($1, 1, null, 'Judul Baru', null, 'koordinasi', $2, 'internal', 'luring', 'R', null, $3, $4, $5, null, null)", [id, org.PRG, WHEN.starts, WHEN.ends, u.mgr]))).toBe("42501");
        expect(await codeOf(q, () => q("select public.meeting_set_roster($1, $2::uuid[])", [id, `{${u.staff}}`]))).toBe("42501");
      });
    });

    it.each(["berlangsung", "selesai", "dibatalkan"])("a %s meeting cannot be edited or have participants added (55000)", async (status) => {
      await inTx(async (q) => {
        const id = await create(q);

        await q("reset role");
        await q(`update public.meetings set status = $2::public.meeting_status, cancelled_at = case when $2 = 'dibatalkan' then now() end, cancel_reason = case when $2 = 'dibatalkan' then 'Narasumber berhalangan' end where id = $1`, [id, status]);
        const version = (await q<{ v: number }>("select row_version as v from public.meetings where id = $1", [id]))[0].v;

        await become(q, u.mgr);
        expect(await codeOf(q, () => save(q, id, { version, title: "Tidak boleh" }))).toBe("55000");
        expect(await codeOf(q, () => roster(q, id, version, [...base(), [u.other, "Belum konfirmasi"]]))).toBe("55000");
      });
    });

    it("validates people and reason; a responsible manager cannot be locked out by an edit", async () => {
      await inTx(async (q) => {
        const id = await create(q);

        expect(await codeOf(q, () => save(q, id, { participants: [u.gone] }))).toBe("22023");
        expect(await codeOf(q, () => save(q, id, { leader: u.gone }))).toBe("22023");
        expect(await codeOf(q, () => save(q, id, { ...MOVED }))).toBe("22023");
        expect(await codeOf(q, () => save(q, id, { ...MOVED, reason: "abc" }))).toBe("22023");
        expect(await codeOf(q, () => save(q, id, { cls: "umum" }))).toBe("22023");
        expect(await codeOf(q, () => save(q, id, { agendas: [] }))).toBe("22023");
        // Penanggung jawab menjadikan rapat Rahasia dan mengeluarkan dirinya dari peserta: aksesnya tetap ada.
        expect(await codeOf(q, () => save(q, id, { cls: "rahasia", reason: "Menjadi rahasia", leader: u.other, participants: [u.other] , notetaker: null }))).toBe("ok");
        expect(await q("select 1 from public.meetings where id = $1", [id])).toHaveLength(1);
      });
    });
  });

  describe("stale submissions", () => {
    it("a second save or roster change based on the old version is refused and overwrites nothing", async () => {
      await inTx(async (q) => {
        const id = await create(q);

        await become(q, u.mgr);
        await q("select public.meeting_add_manager($1, $2)", [id, u.mgr2]);
        // Perubahan penanggung jawab biasa menunggu persetujuan (20270301000000); yang menyimpan lebih dulu di sini penanggung jawab utama.
        expect(await save(q, id, { version: 1, title: "Perubahan pengelola kedua" })).toBe(2);
        const afterFirst = await snapshot(q, id);

        await become(q, u.mgr);
        expect(await codeOf(q, () => save(q, id, { version: 1, title: "Data usang" }))).toBe("YP001");
        expect(await codeOf(q, () => roster(q, id, 1, [...base(), [u.other, "Belum konfirmasi"]]))).toBe("YP001");
        expect(await snapshot(q, id)).toEqual(afterFirst);
      });
    });

    it("attendance recorded elsewhere makes an older participant list stale instead of overwriting it", async () => {
      await inTx(async (q) => {
        const id = await create(q);

        await become(q, u.staff);
        await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.staff]);

        await become(q, u.mgr);
        expect(await codeOf(q, () => roster(q, id, 1, base()))).toBe("YP001"); // list loaded before the attendance change
        expect((await snapshot(q, id)).participants).toContainEqual({ user_id: u.staff, attendance_status: "Hadir" });
      });
    });

    it("a roster change bumps the version so an older edit form is refused", async () => {
      await inTx(async (q) => {
        const id = await create(q);

        expect(await roster(q, id, 1, [...base(), [u.other, "Belum konfirmasi"]])).toBe(2);
        expect(await codeOf(q, () => save(q, id, { version: 1, title: "Formulir lama" }))).toBe("YP001");
      });
    });
  });

  describe("atomicity", () => {
    it.each(["save", "roster"])("a failure at the last step of %s leaves meeting, participants, agenda, history and audit unchanged", async (kind) => {
      await inTx(async (q) => {
        const id = await create(q);

        await q("reset role");
        await q("create function public.test_break_audit() returns trigger language plpgsql as 'begin raise exception ''audit rusak (uji)''; end'");
        await q("create trigger test_break_audit before insert on public.audit_logs for each row execute function public.test_break_audit()");
        const before = await snapshot(q, id);

        await become(q, u.mgr);
        const code = await codeOf(q, () =>
          kind === "save"
            ? save(q, id, { title: "Setengah jalan", reason: "Pindah tanggal", participants: [u.mgr, u.notetaker, u.other], agendas: [{ topic: "Agenda baru" }], ...MOVED })
            : roster(q, id, 1, [[u.mgr, "Hadir"], [u.notetaker, "Hadir"], [u.other, "Hadir"]]),
        );

        expect(code).toBe("P0001");
        expect(await snapshot(q, id)).toEqual(before);
      });
    });

    it("an invalid agenda item rolls back a request that also changed fields and participants", async () => {
      await inTx(async (q) => {
        const id = await create(q);
        const before = await snapshot(q, id);

        await become(q, u.mgr);
        expect(await codeOf(q, () => save(q, id, { title: "Judul Baru", participants: [u.mgr, u.other], agendas: [{ topic: "Baik" }, { topic: "x" }] }))).toBe("22023");
        expect(await snapshot(q, id)).toEqual(before);
      });
    });
  });

  describe("roster rules", () => {
    it("a manager adds and removes; kept attendance is preserved; required people cannot be removed", async () => {
      await inTx(async (q) => {
        const id = await create(q, { moderator: u.other });
        const rows = (extra: [string, string][] = []): [string, string][] => [[u.mgr, "Belum konfirmasi"], [u.notetaker, "Hadir"], [u.other, "Belum konfirmasi"], ...extra];

        const v1 = await roster(q, id, 1, rows([[u.staff, "Izin"]]));
        const v2 = await roster(q, id, v1, rows([[u.mgr2, "Belum konfirmasi"]]));

        expect(v1).toBeGreaterThan(1);
        expect(v2).toBeGreaterThan(v1);

        const after = await snapshot(q, id);

        expect(after.participants).toContainEqual({ user_id: u.notetaker, attendance_status: "Hadir" });
        expect(after.participants.map((p) => (p as { user_id: string }).user_id)).not.toContain(u.staff);

        await become(q, u.mgr);
        for (const missing of [u.mgr, u.notetaker, u.other]) {
          expect(await codeOf(q, () => roster(q, id, v2, rows().filter(([x]) => x !== missing))), missing).toBe("22023");
        }
        expect(await codeOf(q, () => roster(q, id, v2, rows([[u.gone, "Hadir"]])))).toBe("22023");
        expect(await codeOf(q, () => roster(q, id, v2, rows([[u.staff, "Terbang"]])))).toBe("22023");
        expect(await codeOf(q, () => roster(q, id, v2, rows([[u.mgr, "Hadir"]])))).toBe("22023");
      });
    });

    it("only the responsible manager records attendance; the notetaker cannot; a participant fills only their own row, once", async () => {
      await inTx(async (q) => {
        const id = await create(q);

        // Migrasi 20270227000000: notulis tidak lagi mencatat kehadiran orang lain.
        await become(q, u.notetaker);
        expect(await codeOf(q, () => roster(q, id, 1, [...base(), [u.other, "Hadir"]]))).toBe("42501");
        expect(await codeOf(q, () => roster(q, id, 1, base().slice(0, 2)))).toBe("42501");
        expect(await codeOf(q, () => roster(q, id, 1, base().map(([x]) => [x, "Hadir"])))).toBe("42501");

        await become(q, u.staff);
        expect(await codeOf(q, () => roster(q, id, 1, [[u.mgr, "Izin"], [u.notetaker, "Hadir"], [u.staff, "Hadir"]]))).toBe("42501");
        const v1 = await roster(q, id, 1, [[u.mgr, "Belum konfirmasi"], [u.notetaker, "Belum konfirmasi"], [u.staff, "Online"]]);

        expect(v1).toBeGreaterThan(1);
        expect(await codeOf(q, () => roster(q, id, v1, [[u.mgr, "Belum konfirmasi"], [u.notetaker, "Belum konfirmasi"], [u.staff, "Hadir"]]))).toBe("42501"); // terkunci

        await become(q, u.mgr);

        const v2 = await roster(q, id, v1, base().map(([x]) => [x, "Hadir"]));

        expect(v2).toBeGreaterThan(v1);

        await become(q, u.other);
        expect(await codeOf(q, () => roster(q, id, v2, base()))).toBe("P0002");
      });
    });

    it("an unchanged list creates no new version and no audit entry", async () => {
      await inTx(async (q) => {
        const id = await create(q);
        const before = await snapshot(q, id);

        await become(q, u.mgr);
        expect(await roster(q, id, 1, base())).toBe(1);
        expect((await snapshot(q, id)).audit).toBe(before.audit);
      });
    });
  });

  describe("change history and audit", () => {
    it("stores the reason in history (visible with the meeting only) and never in the audit log", async () => {
      await inTx(async (q) => {
        const id = await create(q, { cls: "rahasia", title: "JUDUL-PENANDA-RAHASIA", participants: [u.staff] });

        await save(q, id, { cls: "rahasia", title: "JUDUL-PENANDA-BARU", purpose: "PENANDA-TUJUAN", reason: "PENANDA-ALASAN pindah", agendas: [{ topic: "PENANDA-AGENDA" }], location: "PENANDA-LOKASI", ...MOVED });

        await q("reset role");
        const audit = (await q<Record<string, unknown>>("select actor_id, at, action, object_type, object_label, summary, changes::text as changes from public.audit_logs order by id desc limit 1"))[0];

        expect(audit).toMatchObject({ actor_id: u.mgr, action: "Ubah", object_type: "Rapat", object_label: "Rapat Rahasia", summary: "Rapat diubah." });
        expect(audit.at).toBeTruthy();
        expect(audit.changes).toContain(id);
        expect(JSON.stringify(audit)).not.toContain("PENANDA");

        await become(q, u.staff);
        expect(await q("select reason, changed_fields from public.meeting_change_history where meeting_id = $1", [id])).toEqual([
          { reason: "PENANDA-ALASAN pindah", changed_fields: ["Judul", "Tujuan", "Tanggal", "Lokasi", "Agenda"] },
        ]);

        for (const who of [u.other, u.admin, u.mgrKeu]) {
          await become(q, who);
          expect(await q("select * from public.meeting_change_history where meeting_id = $1", [id])).toEqual([]);
        }

        await become(q, u.mgr);
        expect(await codeOf(q, () => q("insert into public.meeting_change_history (meeting_id, actor_id, changed_fields, reason) values ($1, $2, '{}', 'palsu sekali')", [id, u.mgr]))).toBe("42501");
        expect(await codeOf(q, () => q("delete from public.meeting_change_history where meeting_id = $1", [id]))).toBe("42501");
        await q("reset role");
        expect(await codeOf(q, () => q("update public.meeting_change_history set reason = 'diubah paksa' where meeting_id = $1", [id]))).toBe("P0001");
      });
    });

    it("records history only for schedule or classification changes", async () => {
      await inTx(async (q) => {
        const id = await create(q);

        await save(q, id, { title: "Hanya judul" });
        expect((await snapshot(q, id)).history).toBe(0);
      });
    });
  });
});
