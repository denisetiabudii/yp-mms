import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migrations 20261206000000-20261210000000: Super Admin outside workflows, direct-instruction scope, attendance rules,
 * audit metadata and session events, open-ended meetings, structured minute fields, administration and completion rules.
 * In-memory PostgreSQL, `authenticated` role; each test is rolled back. This is NOT Supabase.
 */
describe("remediation rules", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "dirLaz", role: "direktur_unit", assignments: [[org.LAZ, "Direktur"]] },
      { key: "dirWkf", role: "direktur_unit", assignments: [[org.WKF, "Direktur"]] },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "pimpinan_rapat", assignments: [[org.PRG, "Staff"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "wkfStaff", role: "staff", assignments: [[org.WKF, "Staff"]] },
    ]);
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
  const run = (fn: (q: Query) => Promise<void>) => t.as({ id: u.mgr }, fn);
  const owner = async <R = Record<string, unknown>>(q: Query, sql: string, params: unknown[] = []) => {
    const role = (await q<{ r: string }>("select current_user as r"))[0].r;

    await q("reset role");
    const rows = await q<R>(sql, params);

    if (role === "authenticated") await q("set local role authenticated");
    return rows;
  };

  const meeting = (q: Query, over: { cls?: string; ends?: string | null; leader?: string; participants?: string[] } = {}) =>
    q<{ id: string }>(
      `select public.meeting_create(null, 'Rapat Aturan', 'Tujuan', 'koordinasi', $1, $2::public.meeting_classification, 'luring', 'Ruang A', null,
              '2026-12-10T09:00:00+07:00', $3::timestamptz, $4, $5, null, $6::uuid[], '[{"topic":"Pembukaan"}]') as id`,
      [org.PRG, over.cls ?? "internal", over.ends === undefined ? "2026-12-10T11:00:00+07:00" : over.ends, over.leader ?? u.leader, u.notetaker, `{${(over.participants ?? [u.staff]).join(",")}}`],
    ).then(async (r) => {
      // Migrasi 20270221000000: notulis harus tercatat hadir sebelum menulis notulen.
      await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [r[0].id, u.notetaker]);
      return r[0].id;
    });
  const direct = (q: Query, pic: string, verifier: string) =>
    q<{ id: string }>("select public.action_create(null, 'Instruksi', null, null, $1, '{}'::uuid[], '2027-01-10T09:00:00+07:00', 'normal', '', $2) as id", [pic, verifier]).then((r) => r[0].id);
  const content = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({ agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas", ...extra }], conclusion: "Selesai", obstacles: "", recommendations: "", decisions: [] });
  const count = async (q: Query, sql: string, params: unknown[] = []) => (await q<{ n: number }>(`select count(*)::int as n from ${sql}`, params))[0].n;
  const attend = (q: Query, id: string, user: string, status: string, note: string | null = null) => q("select public.meeting_set_attendance($1, $2, $3, $4)", [id, user, status, note]);

  describe("Super Admin stays outside meetings and tasks", () => {
    it("sees nothing and holds no authority even if a row already names them", async () => {
      await run(async (q) => {
        const id = await meeting(q, { cls: "umum" });

        // Baris lama (dibuat langsung oleh pemilik database, seperti data sebelum aturan ini).
        await owner(q, "alter table public.meeting_participants disable trigger meeting_participants_people_guard");
        await owner(q, "insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [id, u.admin]);
        await owner(q, "alter table public.meeting_participants enable trigger meeting_participants_people_guard");
        await become(q, u.admin);
        expect(await count(q, "public.meetings where id = $1", [id])).toBe(0);
        expect((await q<{ v: boolean }>("select public.can_view_meeting($1) as v", [id]))[0].v).toBe(false);
        expect(await codeOf(q, () => attend(q, id, u.admin, "Hadir"))).toBe("P0002");
        expect(await codeOf(q, () => direct(q, u.staff, u.mgr))).toBe("42501");
        expect(await codeOf(q, () => q("select * from public.action_people()"))).toBe("42501");
      });
    });

    it("cannot be added as leader, notulis, participant, PIC or verifier (sharing for reading is allowed)", async () => {
      await run(async (q) => {
        expect(await codeOf(q, () => meeting(q, { leader: u.admin }))).toBe("22023");
        expect(await codeOf(q, () => meeting(q, { participants: [u.admin] }))).toBe("22023");
        const id = await meeting(q);

        // PRD §5 (20261223000000): a meeting manager MAY share a meeting with Super Admin for reading; it never makes them a participant.
        expect(await codeOf(q, () => q("select public.meeting_grant_access($1, $2, null)", [id, u.admin]))).toBe("ok");
        expect(await codeOf(q, () => attend(q, id, u.admin, "Hadir"))).not.toBe("ok");
        await become(q, u.dirLaz);
        expect(await codeOf(q, () => direct(q, u.admin, u.mgr))).toBe("22023");
        expect(await codeOf(q, () => direct(q, u.staff, u.admin))).toBe("22023");
        expect((await q<{ id: string }>("select id from public.action_people()")).map((p) => p.id)).not.toContain(u.admin);
      });
    });
  });

  describe("direct instructions follow the PIC's organisational scope", () => {
    it("another unit's director cannot see, create, reassign or cancel them; CEO of the group can", async () => {
      await run(async (q) => {
        await become(q, u.dirLaz);
        const id = await direct(q, u.staff, u.mgr);

        expect(await codeOf(q, () => direct(q, u.wkfStaff, u.mgr))).toBe("22023");
        await become(q, u.dirWkf);
        expect(await count(q, "public.action_items where id = $1", [id])).toBe(0);
        expect(await codeOf(q, () => q("select public.action_cancel($1, 1, 'coba')", [id]))).toBe("P0002");
        expect(await codeOf(q, () => q("select public.action_reassign($1, 1, null, $2, 'coba')", [id, u.wkfStaff]))).toBe("P0002");
        await become(q, u.dirLaz);
        expect(await codeOf(q, () => q("select public.action_reassign($1, 1, null, $2, 'pindah')", [id, u.wkfStaff]))).toBe("22023");
        await become(q, u.ceo);
        expect(await count(q, "public.action_items where id = $1", [id])).toBe(1);
        expect(await codeOf(q, () => q("select public.action_cancel($1, 1, 'selesai uji')", [id]))).toBe("ok");
      });
    });

    it("a progress update notifies the verifier", async () => {
      await run(async (q) => {
        await become(q, u.dirLaz);
        const id = await direct(q, u.staff, u.mgr);

        await become(q, u.staff);
        await q("select public.action_progress($1, 1, 'berjalan', 40, 'Mulai', '', '')", [id]);
        await become(q, u.mgr);
        expect(await count(q, "public.notifications where action_id = $1 and message like 'Progres%'", [id])).toBe(1);
      });
    });
  });

  describe("attendance rules are enforced for every write path", () => {
    it("no 'Terlambat' before the start; 'Izin' and 'Sakit' need a reason", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        await become(q, u.staff);
        expect(await codeOf(q, () => attend(q, id, u.staff, "Terlambat"))).toBe("22023");
        expect(await codeOf(q, () => attend(q, id, u.staff, "Izin"))).toBe("22023");
        expect(await codeOf(q, () => attend(q, id, u.staff, "Sakit", "  "))).toBe("22023");
        expect(await codeOf(q, () => attend(q, id, u.staff, "Izin", "Keperluan keluarga"))).toBe("ok");
        // Migrasi 20270227000000: kehadiran sendiri terkunci setelah disimpan; langkah berikutnya dilakukan penanggung jawab (pembuat rapat).
        await become(q, u.mgr);
        const version = async () => (await owner<{ v: number }>(q, "select row_version as v from public.meetings where id = $1", [id]))[0].v;
        const rows = async (status: string, note?: string) =>
          JSON.stringify((await owner<{ user_id: string; attendance_status: string }>(q, "select user_id, attendance_status from public.meeting_participants where meeting_id = $1", [id]))
            .map((r) => (r.user_id === u.staff ? { user_id: r.user_id, attendance_status: status, ...(note === undefined ? {} : { absence_note: note }) } : r)));

        expect(await codeOf(q, async () => q("select public.meeting_save_roster($1, $2, $3::jsonb)", [id, await version(), await rows("Sakit", "")]))).toBe("22023");
        expect(await codeOf(q, async () => q("select public.meeting_save_roster($1, $2, $3::jsonb)", [id, await version(), await rows("Sakit", "Demam")]))).toBe("ok");
        expect(await codeOf(q, () => attend(q, id, u.staff, "Hadir"))).toBe("ok");
        expect((await owner<{ n: string | null }>(q, "select absence_note as n from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, u.staff]))[0].n).toBeNull();
        await become(q, u.leader);
        await q("select public.meeting_advance($1, $2, 'berlangsung')", [id, await version()]);
        await become(q, u.mgr);
        expect(await codeOf(q, () => attend(q, id, u.staff, "Terlambat"))).toBe("ok");
      });
    });

    it("approved minutes lock the roster until amended", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        await become(q, u.notetaker);
        await q("select public.minute_submit($1, 0, $2::jsonb)", [id, content()]);
        await become(q, u.leader);
        await q("select public.minute_review($1, 1, 'approve', '')", [id]);
        await become(q, u.staff);
        expect(await codeOf(q, () => attend(q, id, u.staff, "Hadir"))).toBe("55000");
        await become(q, u.mgr);
        expect(await codeOf(q, () => attend(q, id, u.staff, "Hadir"))).toBe("55000");
        await become(q, u.leader);
        await q("select public.minute_amend($1, 2, 'Koreksi daftar hadir')", [id]);
        await become(q, u.staff);
        expect(await codeOf(q, () => attend(q, id, u.staff, "Hadir"))).toBe("ok");
      });
    });
  });

  describe("audit metadata and session events", () => {
    it("records actor role, entity id and the cancel reason (never for confidential meetings)", async () => {
      await run(async (q) => {
        const open = await meeting(q);
        const secret = await meeting(q, { cls: "rahasia" });

        for (const id of [open, secret]) await q("select public.meeting_cancel($1, 2, 'Alasan pembatalan uji')", [id]);
        const rows = await owner<{ entity_id: string; actor_role: string; reason: string | null }>(q, "select entity_id, actor_role, reason from public.audit_logs where action = 'Ubah' or summary like '%dibatalkan%' order by id");
        const of = (id: string) => rows.filter((r) => r.entity_id === id);

        expect(of(open).some((r) => r.reason === "Alasan pembatalan uji" && r.actor_role === "manager")).toBe(true);
        expect(of(secret).every((r) => r.reason === null)).toBe(true);
      });
    });

    it("logs sign-in and sign-out for oneself; failed attempts only through the server role and only for known accounts", async () => {
      await run(async (q) => {
        await q("select public.audit_session('masuk')");
        await q("select public.audit_session('keluar')");
        expect(await codeOf(q, () => q("select public.audit_session('lain')"))).toBe("22023");
        expect(await codeOf(q, () => q("select public.audit_sign_in_failed('mgr@contoh.test')"))).toBe("42501");
        await q("reset role");
        await q("set local role service_role");
        await q("select public.audit_sign_in_failed('mgr@contoh.test')");
        await q("select public.audit_sign_in_failed('mgr@contoh.test')");
        await q("select public.audit_sign_in_failed('tidak-ada@contoh.test')");
        await q("reset role");
        const rows = await q<{ action: string; n: number }>("select action, count(*)::int as n from public.audit_logs where object_type = 'Akun' and action in ('Masuk', 'Keluar', 'Masuk gagal') group by action order by action");

        expect(rows).toEqual([{ action: "Keluar", n: 1 }, { action: "Masuk", n: 1 }, { action: "Masuk gagal", n: 1 }]);
        const rows2 = await q<{ action: string; actor_email: string | null }>("select action, actor_email from public.audit_logs where action like 'Masuk%'");

        // The address TYPED on the sign-in form is never stored (neither a known nor an unknown one). Only a signed-in actor's own
        // email is recorded, as a snapshot of the actor (20261212000000); the failed attempt has no actor and so no email.
        expect(JSON.stringify(await q("select * from public.audit_logs where action like 'Masuk%'"))).not.toMatch(/tidak-ada/);
        expect(rows2.filter((r) => r.action === 'Masuk gagal').every((r) => r.actor_email === null)).toBe(true);
      });
    });
  });

  describe("parity and completion", () => {
    it("accepts open-ended meetings and numbers every meeting", async () => {
      await run(async (q) => {
        const id = await meeting(q, { ends: null });
        const row = (await owner<{ ends_at: string | null; meeting_number: string }>(q, "select ends_at, meeting_number from public.meetings where id = $1", [id]))[0];

        expect(row.ends_at).toBeNull();
        expect(row.meeting_number).toMatch(/^YP\/LAZ\/PRG\//);
        expect(await codeOf(q, () => meeting(q, { ends: "2026-12-10T08:00:00+07:00" }))).toBe("22023");
      });
    });

    it("keeps the structured discussion fields", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        await become(q, u.notetaker);
        await q("select public.minute_save_draft($1, 0, $2::jsonb)", [id, content({ keyPoints: "A", facts: "B", inputs: "C", issues: "D" })]);
        const note = (await owner<{ c: { agendaNotes: Record<string, unknown>[] } }>(q, "select content as c from public.meeting_minutes where meeting_id = $1", [id]))[0].c.agendaNotes[0];

        expect(note).toMatchObject({ discussion: "Dibahas", keyPoints: "A", facts: "B", inputs: "C", issues: "D" });
      });
    });

    it("meeting types, review SLA and completion rules are Super Admin administration only", async () => {
      await run(async (q) => {
        for (const sql of ["select public.admin_save_meeting_type(null, 'uji_jenis', 'Jenis Uji', true, 9)", "select public.admin_set_review_sla(3)", `select public.admin_set_completion_rule('${org.LAZ}', 'evidence_required')`]) {
          await become(q, u.dirLaz);
          expect(await codeOf(q, () => q(sql))).toBe("42501");
          await become(q, u.admin);
          expect(await codeOf(q, () => q(sql))).toBe("ok");
        }
        await become(q, u.dirLaz);
        const id = await direct(q, u.staff, u.mgr);

        await become(q, u.staff);
        expect(await codeOf(q, () => q("select public.action_progress($1, 1, 'menunggu_verifikasi', 100, 'Selesai', '', '')", [id]))).toBe("22023");
        expect(await codeOf(q, () => q("select public.action_progress($1, 1, 'menunggu_verifikasi', 100, '', '', 'https://contoh.test/b')", [id]))).toBe("ok");
        expect(await codeOf(q, () => q("insert into public.unit_completion_rules values ($1, 'evidence_required')", [org.WKF]))).toBe("42501");
      });
    });
  });
});
