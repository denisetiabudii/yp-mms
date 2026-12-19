import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migrations 20261201000000-20261205000000: minute workflow, action items, meeting numbers, assignment history and
 * absence notes. Rules follow the Demo domain commands. In-memory PostgreSQL, `authenticated` role; each test is
 * rolled back. This is NOT Supabase.
 */
describe("production workflow", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "director", role: "direktur_unit", assignments: [[org.LAZ, "Direktur"]] },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "pimpinan_rapat", assignments: [[org.PRG, "Staff"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "support", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "outsider", role: "staff", assignments: [[org.KEU, "Staff"]] },
      { key: "gone", role: "staff", active: false },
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

  const meeting = (q: Query, cls = "internal", title = "Rapat Alur") =>
    q<{ id: string }>(
      `select public.meeting_create(null, $1, 'Tujuan', 'koordinasi', $2, $3::public.meeting_classification, 'luring', 'Ruang A', null,
              '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $4, $5, null, $6::uuid[], '[{"topic":"Pembukaan"}]') as id`,
      [title, org.PRG, cls, u.leader, u.notetaker, `{${u.staff}}`],
    ).then(async (r) => {
      // Migrasi 20270221000000: notulis harus tercatat hadir sebelum menulis notulen.
      await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [r[0].id, u.notetaker]);
      return r[0].id;
    });

  const content = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas" }],
      conclusion: "Selesai dibahas",
      obstacles: "",
      recommendations: "",
      decisions: [{ id: "kep-1", text: "Setuju", basis: "Rapat", needsAction: true, category: "Program", ownerId: "" }],
      ...over,
    });
  const submit = (q: Query, id: string, version: number, body = content()) => q<{ v: number }>("select public.minute_submit($1, $2, $3::jsonb) as v", [id, version, body]).then((r) => r[0].v);
  const review = (q: Query, id: string, version: number, decision: string, note = "") => q<{ n: number }>("select public.minute_review($1, $2, $3, $4) as n", [id, version, decision, note]).then((r) => r[0].n);
  const minute = async (q: Query, id: string) => (await owner<{ status: string; row_version: number; approved_by: string | null }>(q, "select status, row_version, approved_by from public.meeting_minutes where meeting_id = $1", [id]))[0];

  const deadline = "2027-01-15T16:00:00+07:00";
  const create = (q: Query, over: Partial<{ title: string; meeting: string | null; decision: string | null; pic: string; supporters: string[]; deadline: string; verifier: string }> = {}) => {
    const a = { title: "Susun laporan", meeting: null, decision: null, pic: u.staff, supporters: [] as string[], deadline, verifier: u.leader, ...over };

    return q<{ id: string }>("select public.action_create(null, $1, $2, $3, $4, $5::uuid[], $6::timestamptz, 'normal', 'Dokumen', $7) as id", [a.title, a.meeting, a.decision, a.pic, `{${a.supporters.join(",")}}`, a.deadline, a.verifier]).then((r) => r[0].id);
  };
  const action = async (q: Query, id: string) => (await owner<{ status: string; progress: number; row_version: number; pic_id: string; completed_at: string | null }>(q, "select status, progress, row_version, pic_id, completed_at from public.action_items where id = $1", [id]))[0];
  const progress = (q: Query, id: string, version: number, status: string, value: number, note: string, evidence = "") => q("select public.action_progress($1, $2, $3::public.action_status, $4, $5, '', $6)", [id, version, status, value, note, evidence]);
  const seen = async (q: Query, table: string, column: string, id: string) => (await q<{ n: number }>(`select count(*)::int as n from public.${table} where ${column} = $1`, [id]))[0].n;

  describe("minute submission, review and amendment", () => {
    it("only the assigned notulis submits a complete minute; a version is stored and the leader is notified", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        for (const who of [u.mgr, u.leader, u.staff, u.admin]) {
          await become(q, who);
          expect(["42501", "P0002"]).toContain(await codeOf(q, () => submit(q, id, 0)));
        }

        await become(q, u.notetaker);
        expect(await codeOf(q, () => submit(q, id, 0, content({ agendaNotes: [] })))).toBe("22023");
        expect(await codeOf(q, () => submit(q, id, 0, content({ conclusion: "  " })))).toBe("22023");
        expect(await codeOf(q, () => submit(q, id, 0, content({ decisions: [{ id: "x", text: "", basis: "", needsAction: true }] })))).toBe("22023");
        expect(await codeOf(q, () => submit(q, id, 3))).toBe("YP001");
        expect(await submit(q, id, 0)).toBe(1);
        expect((await minute(q, id)).status).toBe("menunggu_review");
        // Menunggu tinjauan: tidak dapat diubah atau diajukan lagi.
        expect(await codeOf(q, () => q("select public.minute_save_draft($1, 1, $2::jsonb)", [id, content()]))).toBe("55000");
        expect(await codeOf(q, () => submit(q, id, 1))).toBe("55000");
        expect(await seen(q, "minute_versions", "meeting_id", id)).toBe(1);

        await become(q, u.leader);
        expect(await q("select kind, entity_type from public.notifications where meeting_id = $1 and kind = 'notulen-review'", [id])).toEqual([{ kind: "notulen-review", entity_type: "minute" }]);
        expect(await codeOf(q, () => q("update public.minute_versions set reason = 'x' where meeting_id = $1", [id]))).toBe("42501");

        await become(q, u.outsider);
        expect(await seen(q, "minute_versions", "meeting_id", id)).toBe(0);
      });
    });

    it("only the leader reviews; revise and reject require a comment; resubmission makes a new version; approval locks", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        await become(q, u.notetaker);
        await submit(q, id, 0);

        for (const who of [u.notetaker, u.mgr, u.staff]) {
          await become(q, who);
          expect(await codeOf(q, () => review(q, id, 1, "approve"))).toBe("42501");
        }

        await become(q, u.leader);
        expect(await codeOf(q, () => review(q, id, 1, "revise"))).toBe("22023");
        expect(await codeOf(q, () => review(q, id, 1, "reject", "  "))).toBe("22023");
        expect(await codeOf(q, () => review(q, id, 9, "approve"))).toBe("YP001");
        await review(q, id, 1, "revise", "Lengkapi angka");
        expect((await minute(q, id)).status).toBe("revisi");

        await become(q, u.notetaker);
        expect(await submit(q, id, 2)).toBe(2);
        expect((await owner<{ reason: string }>(q, "select reason from public.minute_versions where meeting_id = $1 order by version desc limit 1", [id]))[0].reason).toBe("Perbaikan setelah tinjauan");

        await become(q, u.leader);
        // PRD §10 r6 (20261223000000): persetujuan ditahan selama keputusan yang memerlukan tindak lanjut belum memilikinya.
        expect(await codeOf(q, () => review(q, id, 3, "approve"))).toBe("22023");
        await create(q, { meeting: id, decision: "kep-1" });
        expect(await review(q, id, 3, "approve")).toBe(0);
        expect(await minute(q, id)).toMatchObject({ status: "disetujui", approved_by: u.leader });
        expect(await codeOf(q, () => review(q, id, 4, "reject", "terlambat"))).toBe("42501");

        await become(q, u.notetaker);
        expect(await codeOf(q, () => q("select public.minute_save_draft($1, 4, $2::jsonb)", [id, content()]))).toBe("55000");
        expect(await codeOf(q, () => q("select public.minute_amend($1, 4, '  ')", [id]))).toBe("22023");
        await become(q, u.mgr);
        expect(await codeOf(q, () => q("select public.minute_amend($1, 4, 'koreksi')", [id]))).toBe("42501");
        await become(q, u.leader);
        await q("select public.minute_amend($1, 4, 'Koreksi angka')", [id]);
        expect(await minute(q, id)).toMatchObject({ status: "draft", approved_by: null });
        expect(await seen(q, "minute_versions", "meeting_id", id)).toBe(2);
        await become(q, u.notetaker);
        await submit(q, id, 5);
        expect((await owner<{ reason: string }>(q, "select reason from public.minute_versions where meeting_id = $1 order by version desc limit 1", [id]))[0].reason).toBe("Amandemen diajukan ulang");
      });
    });

    it("audits of a confidential meeting carry no title or review comment", async () => {
      await run(async (q) => {
        const id = await meeting(q, "rahasia", "Judul Sangat Rahasia");

        await become(q, u.notetaker);
        await submit(q, id, 0);
        await become(q, u.leader);
        await review(q, id, 1, "revise", "Komentar sensitif");
        const rows = await owner(q, "select object_label, summary, changes::text from public.audit_logs");

        expect(JSON.stringify(rows)).not.toMatch(/Sangat Rahasia|Komentar sensitif/);
      });
    });
  });

  describe("action items", () => {
    it("direct instructions: CEO and unit director only; meeting tasks: leader, notulis or a manager of the meeting", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        for (const who of [u.mgr, u.leader, u.notetaker]) {
          await become(q, who);
          expect(await codeOf(q, () => create(q, { meeting: id }))).toBe("ok");
        }
        for (const who of [u.staff, u.admin, u.outsider]) {
          await become(q, who);
          expect(["42501", "P0002"]).toContain(await codeOf(q, () => create(q, { meeting: id })));
        }
        for (const who of [u.mgr, u.leader, u.staff, u.admin]) {
          await become(q, who);
          expect(await codeOf(q, () => create(q))).toBe("42501");
        }
        for (const who of [u.ceo, u.director]) {
          await become(q, who);
          expect(await codeOf(q, () => create(q))).toBe("ok");
        }
      });
    });

    it("validates PIC, verifier, supporters, deadline and the originating decision", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        await become(q, u.notetaker);
        await submit(q, id, 0);
        await become(q, u.leader);
        expect(await codeOf(q, () => create(q, { meeting: id, verifier: u.staff }))).toBe("22023");
        expect(await codeOf(q, () => create(q, { meeting: id, pic: u.gone }))).toBe("22023");
        expect(await codeOf(q, () => create(q, { meeting: id, supporters: [u.staff] }))).toBe("22023");
        expect(await codeOf(q, () => create(q, { meeting: id, deadline: "2020-01-01T00:00:00+07:00" }))).toBe("22023");
        expect(await codeOf(q, () => create(q, { meeting: id, title: " " }))).toBe("22023");
        expect(await codeOf(q, () => create(q, { meeting: id, decision: "tidak-ada" }))).toBe("22023");
        expect(await codeOf(q, () => create(q, { meeting: id, decision: "kep-1" }))).toBe("ok");
      });
    });

    it("progress, submission, rework and completion follow the five statuses; the verifier is never the PIC", async () => {
      await run(async (q) => {
        await become(q, u.director);
        const id = await create(q, { supporters: [u.support] });

        await become(q, u.support);
        expect(await codeOf(q, () => progress(q, id, 1, "berjalan", 10, "mulai"))).toBe("42501");
        await become(q, u.staff);
        expect(await codeOf(q, () => progress(q, id, 1, "berjalan", 10, ""))).toBe("22023");
        expect(await codeOf(q, () => progress(q, id, 1, "selesai", 100, "x"))).toBe("22023");
        expect(await codeOf(q, () => progress(q, id, 1, "menunggu_verifikasi", 100, "", ""))).toBe("22023");
        await progress(q, id, 1, "berjalan", 40, "Sedang dikerjakan");
        expect(await codeOf(q, () => progress(q, id, 1, "berjalan", 50, "lagi"))).toBe("YP001");
        await progress(q, id, 2, "menunggu_verifikasi", 60, "", "https://contoh.test/bukti");
        expect(await action(q, id)).toMatchObject({ status: "menunggu_verifikasi", progress: 100 });
        expect(await codeOf(q, () => q("select public.action_verify($1, 3, 'ok', '')", [id]))).toBe("42501");

        await become(q, u.leader);
        // Pembaruan progres dan pengajuan sama-sama memberi tahu verifikator (PRD 16.1).
        expect(await q("select kind from public.notifications where action_id = $1 order by kind", [id])).toEqual([{ kind: "tugas-baru" }, { kind: "verifikasi" }]);
        expect(await codeOf(q, () => q("select public.action_verify($1, 3, 'rework', '')", [id]))).toBe("22023");
        await q("select public.action_verify($1, 3, 'rework', 'Perbaiki lampiran')", [id]);
        expect(await action(q, id)).toMatchObject({ status: "berjalan", progress: 90, completed_at: null });

        await become(q, u.staff);
        await progress(q, id, 4, "menunggu_verifikasi", 100, "Sudah diperbaiki");
        await become(q, u.leader);
        await q("select public.action_verify($1, 5, 'ok', '')", [id]);
        expect(await action(q, id)).toMatchObject({ status: "selesai", progress: 100 });
        expect((await action(q, id)).completed_at).not.toBeNull();
        expect(await codeOf(q, () => q("select public.action_cancel($1, 6, 'x')", [id]))).toBe("55000");

        await become(q, u.support);
        expect(await q("select kind from public.notifications where action_id = $1 order by kind", [id])).toEqual([{ kind: "tugas-baru" }, { kind: "tugas-selesai" }]);
      });
    });

    it("reassign and cancel need a reason and authority; history keeps both", async () => {
      await run(async (q) => {
        await become(q, u.director);
        const id = await create(q);

        await become(q, u.staff);
        expect(await codeOf(q, () => q("select public.action_cancel($1, 1, 'tidak jadi')", [id]))).toBe("42501");
        await become(q, u.director);
        expect(await codeOf(q, () => q("select public.action_reassign($1, 1, null, null, 'x')", [id]))).toBe("22023");
        expect(await codeOf(q, () => q("select public.action_reassign($1, 1, null, $2, '')", [id, u.support]))).toBe("22023");
        expect(await codeOf(q, () => q("select public.action_reassign($1, 1, null, $2, 'ganti')", [id, u.leader]))).toBe("22023");
        await q("select public.action_reassign($1, 1, null, $2, 'Cuti')", [id, u.support]);
        expect((await action(q, id)).pic_id).toBe(u.support);
        expect(await codeOf(q, () => q("select public.action_cancel($1, 2, '  ')", [id]))).toBe("22023");
        await q("select public.action_cancel($1, 2, 'Program ditunda')", [id]);
        expect((await action(q, id)).status).toBe("dibatalkan");
        const history = await q<{ action: string }>("select action from public.action_updates where action_id = $1 order by id", [id]);

        expect(history.map((h) => h.action)).toEqual(["Tindak lanjut dibuat", "Penugasan diubah", "Dibatalkan"]);
      });
    });

    it("visibility: involved people and viewers of the source meeting; direct tasks also for CEO and director; no client writes", async () => {
      await run(async (q) => {
        const secret = await meeting(q, "rahasia", "Rapat Tugas Rahasia");

        await become(q, u.leader);
        const fromSecret = await create(q, { meeting: secret, title: "Tugas Rahasia", pic: u.outsider });

        await become(q, u.director);
        const direct = await create(q);

        // PIC tanpa akses rapat tetap melihat tugasnya sendiri, tetapi bukan rapatnya.
        await become(q, u.outsider);
        expect(await seen(q, "action_items", "id", fromSecret)).toBe(1);
        expect(await seen(q, "meetings", "id", secret)).toBe(0);
        expect(await seen(q, "action_items", "id", direct)).toBe(0);

        for (const who of [u.admin, u.director, u.support]) {
          await become(q, who);
          expect(await seen(q, "action_items", "id", fromSecret)).toBe(0);
          expect(await seen(q, "action_updates", "action_id", fromSecret)).toBe(0);
        }
        // The CEO sees every meeting, so the tasks of a confidential meeting too (owner decision 2026-12-15).
        await become(q, u.ceo);
        expect(await seen(q, "action_items", "id", fromSecret)).toBe(1);
        await become(q, u.ceo);
        expect(await seen(q, "action_items", "id", direct)).toBe(1);
        expect(await codeOf(q, () => q("update public.action_items set status = 'selesai' where id = $1", [direct]))).toBe("42501");
        expect(await codeOf(q, () => q("delete from public.action_items where id = $1", [direct]))).toBe("42501");

        const audit = await owner(q, "select object_label, summary, changes::text from public.audit_logs");

        expect(JSON.stringify(audit)).not.toMatch(/Tugas Rahasia|Rapat Tugas Rahasia/);
      });
    });

    it("an approved decision with an active task is no longer awaiting follow-up", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        await become(q, u.notetaker);
        await submit(q, id, 0);
        await become(q, u.leader);
        await create(q, { meeting: id, decision: "kep-1" });
        expect(await review(q, id, 1, "approve")).toBe(0);
      });
    });

    it("a request id makes creation idempotent", async () => {
      await run(async (q) => {
        await become(q, u.director);
        const request = "00000000-0000-4000-8000-0000000000aa";
        const make = () => q<{ id: string }>("select public.action_create($1, 'Sekali', null, null, $2, '{}'::uuid[], $3::timestamptz, 'normal', '', $4) as id", [request, u.staff, deadline, u.leader]);

        expect((await make())[0].id).toBe((await make())[0].id);
      });
    });

    it("notes without assignment follow the same authority and are not tasks", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        await become(q, u.staff);
        expect(await codeOf(q, () => q("select public.action_add_note($1, null, 'catatan')", [id]))).toBe("42501");
        await become(q, u.leader);
        expect(await codeOf(q, () => q("select public.action_add_note($1, null, 'ab')", [id]))).toBe("22023");
        await q("select public.action_add_note($1, null, 'Pantau bulan depan')", [id]);
        expect(await seen(q, "action_notes", "meeting_id", id)).toBe(1);
        expect(await seen(q, "action_items", "meeting_id", id)).toBe(0);
      });
    });

    it("task people lists are restricted", async () => {
      await run(async (q) => {
        await become(q, u.staff);
        expect(await codeOf(q, () => q("select * from public.action_people()"))).toBe("42501");
        expect(await q("select * from public.action_visible_people()")).toEqual([]);
        await become(q, u.director);
        await create(q);
        expect((await q("select * from public.action_people()")).length).toBeGreaterThan(5);
        expect((await q<{ id: string }>("select id from public.action_visible_people()")).map((p) => p.id).sort()).toEqual([u.director, u.leader, u.staff].sort());
      });
    });

    it("read state covers task notifications and derived task reminders, only for what the user may see", async () => {
      await run(async (q) => {
        await become(q, u.director);
        const id = await create(q);
        const read = (keys: string[]) => q<{ n: number }>("select public.notifications_set_read($1::text[], true) as n", [`{${keys.join(",")}}`]).then((r) => r[0].n);

        await become(q, u.outsider);
        expect(await read([`deadline:${id}`])).toBe(0);
        await become(q, u.staff);
        const stored = (await q<{ id: string }>("select id from public.notifications where action_id = $1", [id]))[0].id;

        expect(await read([stored, `deadline:${id}`, `terlambat:${id}`])).toBe(3);
      });
    });
  });

  describe("meeting numbers, assignment history and absence notes", () => {
    it("new meetings are numbered per unit and year", async () => {
      await run(async (q) => {
        const a = await meeting(q);
        const b = await meeting(q);
        const rows = await owner<{ meeting_number: string }>(q, "select meeting_number from public.meetings where id in ($1, $2) order by meeting_number", [a, b]);

        expect(rows.map((r) => r.meeting_number)).toEqual(["YP/LAZ/PRG/001/XII/2026", "YP/LAZ/PRG/002/XII/2026"]);
      });
    });

    it("assignment changes are recorded with start, end and actor; only Super Admin reads them", async () => {
      await run(async (q) => {
        await become(q, u.admin);
        const position = (await q<{ id: string }>("select id from public.positions where name = 'Staff'"))[0].id;
        const set = (node: string) => q("select public.admin_set_user_assignments($1, $2::jsonb)", [u.support, JSON.stringify([{ org_node_id: node, position_id: position }])]);
        const history = () => q<{ org_node_id: string; ended: boolean; changed_by: string | null }>("select org_node_id, ended_at is not null as ended, changed_by from public.user_assignment_history where user_id = $1 order by id", [u.support]);

        await set(org.KEU);
        await set(org.KEU); // tidak berubah: tidak ada baris baru
        expect(await history()).toEqual([
          { org_node_id: org.PRG, ended: true, changed_by: u.admin },
          { org_node_id: org.KEU, ended: false, changed_by: u.admin },
        ]);
        await become(q, u.support);
        expect(await history()).toEqual([]);
      });
    });

    it("permanent deletion still works for an account with assignments and no history, and is refused once it owns a task", async () => {
      await run(async (q) => {
        await become(q, u.admin);
        const remove = (id: string) => codeOf(q, () => q("select public.admin_delete_user($1)", [id]));

        await become(q, u.director);
        await create(q);
        await become(q, u.admin);
        expect(await remove(u.support)).toBe("ok");
        expect((await owner<{ n: number }>(q, "select count(*)::int as n from public.user_assignment_history where user_id = $1", [u.support]))[0].n).toBe(0);
        expect(await remove(u.staff)).not.toBe("ok");
      });
    });

    it("absence notes: own row for a participant, any row for the notulis; omitted key keeps the note; audit has no text", async () => {
      await run(async (q) => {
        const id = await meeting(q);
        const roster = async (who: string, change: Record<string, { status?: string; note?: string | null }>) => {
          await become(q, who);
          const version = (await owner<{ row_version: number }>(q, "select row_version from public.meetings where id = $1", [id]))[0].row_version;
          const rows = await owner<{ user_id: string; attendance_status: string }>(q, "select user_id, attendance_status from public.meeting_participants where meeting_id = $1", [id]);
          const body = rows.map((r) => ({
            user_id: r.user_id,
            attendance_status: change[r.user_id]?.status ?? r.attendance_status,
            ...(change[r.user_id]?.note !== undefined ? { absence_note: change[r.user_id].note } : {}),
          }));

          return codeOf(q, () => q("select public.meeting_save_roster($1, $2, $3::jsonb)", [id, version, JSON.stringify(body)]));
        };
        const noteOf = async (who: string) => (await owner<{ absence_note: string | null }>(q, "select absence_note from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, who]))[0].absence_note;

        expect(await roster(u.staff, { [u.staff]: { status: "Izin", note: "Urusan keluarga" } })).toBe("ok");
        expect(await noteOf(u.staff)).toBe("Urusan keluarga");
        expect(await roster(u.staff, { [u.leader]: { note: "isi orang lain" } })).toBe("42501");
        expect(await roster(u.notetaker, { [u.leader]: { note: "Dicatat notulis" } })).toBe("42501"); // migrasi 20270227000000: notulis tidak lagi
        expect(await roster(u.mgr, { [u.leader]: { note: "Dicatat notulis" } })).toBe("ok");
        expect(await noteOf(u.staff)).toBe("Urusan keluarga");
        expect(await roster(u.notetaker, { [u.staff]: { note: "x".repeat(501) } })).toBe("22023");
        expect(JSON.stringify(await owner(q, "select changes::text from public.audit_logs"))).not.toMatch(/Urusan keluarga|Dicatat notulis/);
      });
    });
  });
});
