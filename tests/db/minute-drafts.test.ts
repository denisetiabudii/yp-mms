import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261125000000: persisted minute drafts. Rules follow Demo Mode (canEditMinute, canViewMeeting,
 * saveMinuteDraft); the production audit carries no minute text. In-memory PostgreSQL, `authenticated` role.
 */
describe("minute drafts", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "next", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "colleague", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "outsider", role: "staff", assignments: [[org.KEU, "Staff"]] },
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
  const inTx = (fn: (q: Query) => Promise<void>) => t.as({ id: u.mgr }, fn);

  const create = (q: Query, cls = "internal", title = "Rapat Notulen", notetaker: string | null = u.notetaker) =>
    q<{ id: string }>(
      `select public.meeting_create(null, $1, 'Tujuan', 'koordinasi', $2, $3::public.meeting_classification, 'luring', 'Ruang A', null,
              '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $4, $5, null, $6::uuid[], '[{"topic":"Pembukaan"},{"topic":"Pembahasan"}]') as id`,
      [title, org.PRG, cls, u.leader, notetaker, `{${u.staff},${u.mgr}}`],
    ).then(async (r) => {
      // Migrasi 20270221000000: notulis harus tercatat hadir sebelum menulis notulen.
      if (notetaker) await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [r[0].id, notetaker]);
      return r[0].id;
    });

  const content = (over: Record<string, unknown> = {}) => ({
    agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas" }, { agendaOrder: 2, discussion: "" }],
    conclusion: "Kesimpulan awal",
    obstacles: "",
    recommendations: "",
    decisions: [{ id: "kep-1", text: "Setuju", basis: "Rapat", needsAction: true, category: "Program", ownerId: "" }],
    ...over,
  });
  const save = (q: Query, id: string, version: number, body: unknown = content()) =>
    q<{ v: number }>("select public.minute_save_draft($1, $2, $3::jsonb) as v", [id, version, JSON.stringify(body)]).then((r) => r[0].v);
  const stored = async (q: Query, id: string) => {
    await q("reset role");
    return {
      minute: (await q<Record<string, unknown>>("select status, content, row_version, created_by, updated_by from public.meeting_minutes where meeting_id = $1", [id]))[0] ?? null,
      events: await q<{ actor_id: string; action: string }>("select actor_id, action from public.minute_events where meeting_id = $1", [id]),
      audits: (await q<{ n: number }>("select count(*)::int as n from public.audit_logs where object_type = 'Notulen'"))[0].n,
      notifications: (await q<{ n: number }>("select count(*)::int as n from public.notifications where entity_type = 'minute'"))[0].n,
    };
  };

  it("the notulis saves an incomplete draft; it persists for a new session; one creation event, no notification", async () => {
    let id = "";
    const q: Query = async (sql, params = []) => (await t.db.query(sql, params)).rows as never;

    await t.db.exec("begin");
    await become(q, u.mgr);
    id = await create(q);
    await become(q, u.notetaker);
    expect(await save(q, id, 0, { conclusion: "Baru sebagian" })).toBe(1);
    expect(await save(q, id, 1)).toBe(2);
    await q("reset role");
    await t.db.exec("commit");

    await t.as({ id: u.notetaker }, async (fresh) => {
      const row = (await fresh<{ status: string; content: ReturnType<typeof content>; row_version: number }>("select status, content, row_version from public.meeting_minutes where meeting_id = $1", [id]))[0];

      expect(row).toMatchObject({ status: "draft", row_version: 2 });
      // Sejak 20261210000000 setiap catatan agenda juga menyimpan poin penting, fakta, masukan, dan isu (kosong bila tidak diisi).
      expect(row.content).toMatchObject({ ...content(), agendaNotes: content().agendaNotes.map((n) => ({ ...n, keyPoints: "", facts: "", inputs: "", issues: "" })) });
      expect(await fresh("select action from public.minute_events where meeting_id = $1", [id])).toEqual([{ action: "Notulen dibuat" }]);
      const after = await stored(fresh, id);

      expect(after).toMatchObject({ audits: 2, notifications: 0 });
    });
  });

  it.each(["dijadwalkan", "berlangsung", "selesai"])("saving works for a %s meeting", async (status) => {
    await inTx(async (q) => {
      const id = await create(q);

      if (status !== "dijadwalkan") await q("select public.meeting_advance($1, 2, 'berlangsung')", [id]);
      if (status === "selesai") await q("select public.meeting_advance($1, 3, 'selesai')", [id]);
      await become(q, u.notetaker);
      expect(await save(q, id, 0)).toBe(1);
    });
  });

  it("only the current notulis may save: leader, participant, manager are refused; others see 'not found'", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      for (const [who, code] of [["leader", "42501"], ["staff", "42501"], ["mgr", "42501"], ["outsider", "P0002"], ["admin", "P0002"], ["colleague", "P0002"]] as const) {
        await become(q, u[who]);
        expect(await codeOf(q, () => save(q, id, 0)), who).toBe(code);
      }

      await q("reset role");
      await q("set local role anon");
      expect(await codeOf(q, () => save(q, id, 0))).toBe("42501");
      expect((await stored(q, id)).minute).toBeNull();
    });
  });

  it("after reassignment the new notulis continues the draft and the old one cannot; with none, nobody can", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      // Migrasi 20270225000000: pada rapat Internal notulis baru harus sudah diundang.
      await q("reset role");
      await q("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [id, u.next]);
      await become(q, u.notetaker);
      await save(q, id, 0);
      await become(q, u.mgr);

      const current = (await q<{ v: number }>("select row_version as v from public.meetings where id = $1", [id]))[0].v;
      const v = (await q<{ v: number }>("select public.meeting_set_notetaker($1, $2, $3) as v", [id, current, u.next]))[0].v;
      await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.next]);

      await become(q, u.notetaker);
      expect(await codeOf(q, () => save(q, id, 1))).toBe("42501");
      await become(q, u.next);
      expect(await save(q, id, 1, content({ conclusion: "Dilanjutkan" }))).toBe(2);
      await become(q, u.mgr);
      await q("select public.meeting_set_notetaker($1, $2, null)", [id, v + 1]);
      await become(q, u.next);
      expect(await codeOf(q, () => save(q, id, 2))).toBe("42501");
    });
  });

  it("a stale save (including a second 'first save') is refused with YP001 and overwrites nothing", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await become(q, u.notetaker);
      await save(q, id, 0, content({ conclusion: "Simpanan pertama" }));
      const winner = await stored(q, id);

      await become(q, u.notetaker);
      for (const version of [0, 5]) expect(await codeOf(q, () => save(q, id, version, content({ conclusion: "Usang" })))).toBe("YP001");
      expect(await stored(q, id)).toEqual(winner);
    });
  });

  it("refused for a cancelled meeting and for statuses beyond draft/revisi/ditolak", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await become(q, u.notetaker);
      await save(q, id, 0);
      // PRD §10 r6 (20261223000000): an approved minute needs a follow-up for each decision that requires one.
      await q("reset role");
      await q("insert into public.action_items (title, meeting_id, decision_id, pic_id, deadline_at, priority, status, progress, verifier_id, created_by) values ('Tindak lanjut', $1, 'kep-1', $2, now() + interval '5 days', 'normal', 'belum_dimulai', 0, $3, $3)", [id, u.notetaker, u.mgr]);
      for (const [status, code] of [["revisi", "ok"], ["ditolak", "ok"], ["menunggu_review", "55000"], ["disetujui", "55000"]] as const) {
        await q("reset role");
        await q("update public.meeting_minutes set status = $2::public.minute_status where meeting_id = $1", [id, status]);
        const version = (await q<{ v: number }>("select row_version as v from public.meeting_minutes where meeting_id = $1", [id]))[0].v;

        await become(q, u.notetaker);
        expect(await codeOf(q, () => save(q, id, version)), status).toBe(code);
      }

      const second = await (async () => {
        await become(q, u.mgr);
        const other = await create(q);

        await q("select public.meeting_cancel($1, 2, 'Narasumber berhalangan')", [other]);
        return other;
      })();

      await become(q, u.notetaker);
      expect(await codeOf(q, () => save(q, second, 0))).toBe("55000");
    });
  });

  it("validates shape, agenda, ids, owners and lengths; unknown keys are dropped", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await become(q, u.notetaker);
      for (const bad of [
        "teks", { agendaNotes: "x" }, { agendaNotes: [{ agendaOrder: 3, discussion: "tidak ada" }] }, { agendaNotes: [{ agendaOrder: 1 }, { agendaOrder: 1 }] },
        { conclusion: "x".repeat(5001) }, { conclusion: 12 }, { agendaNotes: [{ agendaOrder: 1, discussion: "x".repeat(5001) }] },
        { decisions: [{ id: "a", text: "x".repeat(1001) }] }, { decisions: [{ id: "a" }, { id: "a" }] }, { decisions: [{ id: "ada spasi" }] },
        { decisions: [{ id: "a", ownerId: u.gone }] }, { decisions: [{ id: "a", ownerId: "bukan-id" }] }, { decisions: [{ id: "a", category: "x".repeat(61) }] },
        { decisions: [{ id: "a", needsAction: "ya" }] },
      ]) {
        expect(await codeOf(q, () => save(q, id, 0, bad)), JSON.stringify(bad).slice(0, 60)).toBe("22023");
      }

      await save(q, id, 0, { conclusion: "x".repeat(5000), asing: "buang", decisions: [{ text: "tanpa id", ownerId: u.staff }] });
      const body = (await stored(q, id)).minute!.content as ReturnType<typeof content> & Record<string, unknown>;

      expect(body.asing).toBeUndefined();
      expect(body.decisions[0]).toMatchObject({ text: "tanpa id", needsAction: true, ownerId: u.staff });
      expect(body.decisions[0].id).toMatch(/^[0-9a-f-]{36}$/);
    });
  });

  it.each([
    ["internal", ["notetaker", "leader", "staff", "mgr"], ["outsider", "admin", "colleague"]],
    ["rahasia", ["notetaker", "leader"], ["staff", "outsider", "admin", "colleague"]], // invited but not recorded present: meeting detail only
    ["umum", ["notetaker", "colleague", "staff"], ["admin", "outsider"]], // by assignment scope (Tahap E): the outsider is another department and no longer sees it
  ])("a %s meeting's draft and history are readable exactly by those who can view the meeting", async (cls, can, cannot) => {
    await inTx(async (q) => {
      const id = await create(q, cls);

      await become(q, u.notetaker);
      await save(q, id, 0);
      const count = async (who: string) => {
        await become(q, u[who]);
        return (await q<{ n: number }>("select (select count(*) from public.meeting_minutes where meeting_id = $1)::int + (select count(*) from public.minute_events where meeting_id = $1)::int as n", [id]))[0].n;
      };

      for (const who of can) expect(await count(who), who).toBe(2);
      for (const who of cannot) expect(await count(who), who).toBe(0);
    });
  });

  it("clients cannot write the tables or call the internal helper; history cannot be edited", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await become(q, u.notetaker);
      await save(q, id, 0);
      expect(await codeOf(q, () => q("update public.meeting_minutes set content = '{}' where meeting_id = $1", [id]))).toBe("42501");
      expect(await codeOf(q, () => q("delete from public.meeting_minutes where meeting_id = $1", [id]))).toBe("42501");
      expect(await codeOf(q, () => q("insert into public.minute_events (meeting_id, actor_id, action) values ($1, $2, 'palsu')", [id, u.notetaker]))).toBe("42501");
      expect(await codeOf(q, () => q("select public.minute_text('{}', 'a', 1, 'x')"))).toBe("42501");
      await q("reset role");
      expect(await codeOf(q, () => q("update public.minute_events set action = 'diubah' where meeting_id = $1", [id]))).toBe("P0001");
    });
  });

  it("the audit carries no minute text and a neutral label for a Rahasia meeting; its failure rolls the save back", async () => {
    await inTx(async (q) => {
      const id = await create(q, "rahasia", "JUDUL-PENANDA");

      await become(q, u.notetaker);
      await save(q, id, 0, { agendaNotes: [{ agendaOrder: 1, discussion: "PENANDA-BAHAS" }], conclusion: "PENANDA-KESIMPULAN", obstacles: "PENANDA-KENDALA", recommendations: "PENANDA-SARAN", decisions: [{ id: "a", text: "PENANDA-KEPUTUSAN", basis: "PENANDA-DASAR" }] });
      await q("reset role");
      const log = (await q("select actor_id, action, object_label, summary, changes::text as changes from public.audit_logs where object_type = 'Notulen' order by id desc limit 1"))[0];

      expect(log).toMatchObject({ actor_id: u.notetaker, action: "Buat", object_label: "Rapat Rahasia", summary: "Draf notulen dibuat." });
      expect(JSON.stringify(log)).not.toContain("PENANDA");

      const before = await stored(q, id);

      await q("create function public.test_break_audit() returns trigger language plpgsql as 'begin raise exception ''audit rusak (uji)''; end'");
      await q("create trigger test_break_audit before insert on public.audit_logs for each row execute function public.test_break_audit()");
      await become(q, u.notetaker);
      expect(await codeOf(q, () => save(q, id, 1, content({ conclusion: "Tidak boleh tersimpan" })))).toBe("P0001");
      expect(await stored(q, id)).toEqual(before);
    });
  });
});
