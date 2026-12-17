import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261223000000 (owner decisions 2026-12-07):
 *  1. PRD §10 r6 — approval is held while a decision marked "needs follow-up" has no active follow-up.
 *  2. PRD §5 — Super Admin reads only meetings explicitly shared with them by a meeting manager; read-only, never a participant.
 *  3. PRD §13 — "Auditor" designation (granted by Super Admin) reads the Audit Log; nothing else changes.
 */
describe("PRD business rules (owner decisions 2026-12-07)", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "pimpinan_rapat", assignments: [[org.PRG, "Staff"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "outsider", role: "staff", assignments: [[org.KEU, "Staff"]] },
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

  const meeting = (q: Query, cls = "internal") =>
    q<{ id: string }>(
      `select public.meeting_create(null, 'Rapat Aturan', 'Tujuan', 'koordinasi', $1, $2::public.meeting_classification, 'luring', 'Ruang A', null,
              '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $3, $4, null, $5::uuid[], '[{"topic":"Pembukaan"}]') as id`,
      [org.PRG, cls, u.leader, u.notetaker, `{${u.staff}}`],
    ).then(async (r) => {
      // Migrasi 20270221000000: notulis harus tercatat hadir sebelum menulis notulen.
      await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [r[0].id, u.notetaker]);
      return r[0].id;
    });
  const content = (decisions: unknown[]) =>
    JSON.stringify({ agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas" }], conclusion: "Selesai", obstacles: "", recommendations: "", decisions });
  const submit = (q: Query, id: string, version: number, body: string) => q("select public.minute_submit($1, $2, $3::jsonb)", [id, version, body]);
  const review = (q: Query, id: string, version: number, decision: string, note = "") => q("select public.minute_review($1, $2, $3, $4)", [id, version, decision, note]);
  const createAction = (q: Query, meetingId: string, decision: string) =>
    q<{ id: string }>("select public.action_create(null, 'Tindak lanjut', $1, $2, $3, '{}'::uuid[], '2027-01-15T16:00:00+07:00'::timestamptz, 'normal', 'Dokumen', $4) as id",
      [meetingId, decision, u.staff, u.leader]).then((r) => r[0].id);
  const status = async (q: Query, id: string) => {
    await q("reset role");
    const row = (await q<{ status: string }>("select status from public.meeting_minutes where meeting_id = $1", [id]))[0].status;

    return row;
  };

  describe("§10 r6: decisions that need follow-up must have one before approval", () => {
    it("holds approval until every flagged decision has an active follow-up; unflagged decisions do not count", async () => {
      await run(async (q) => {
        const id = await meeting(q);
        const decisions = [
          { id: "kep-1", text: "Perbaiki alur", basis: "Rapat", needsAction: true },
          { id: "kep-2", text: "Evaluasi rutin", basis: "Rapat", needsAction: false },
        ];

        await become(q, u.notetaker);
        await submit(q, id, 0, content(decisions));

        await become(q, u.leader);
        expect(await codeOf(q, () => review(q, id, 1, "approve"))).toBe("22023");
        expect(await status(q, id)).toBe("menunggu_review");

        // A follow-up can be created during review, from the decision.
        await become(q, u.leader);
        const action = await createAction(q, id, "kep-1");
        expect(await codeOf(q, () => review(q, id, 1, "approve"))).toBe("ok");
        expect(await status(q, id)).toBe("disetujui");

        expect(action).toBeTruthy();
      });
    });

    it("a cancelled follow-up does not count; revise and reject are never held", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        await become(q, u.notetaker);
        await submit(q, id, 0, content([{ id: "kep-1", text: "Perbaiki alur", basis: "Rapat", needsAction: true }]));

        await become(q, u.leader);
        const action = await createAction(q, id, "kep-1");
        await q("reset role");
        await q("update public.action_items set status = 'dibatalkan' where id = $1", [action]);
        await become(q, u.leader);
        expect(await codeOf(q, () => review(q, id, 1, "approve"))).toBe("22023");
        expect(await codeOf(q, () => review(q, id, 1, "revise", "Perbaiki penanda keputusan"))).toBe("ok");
        expect(await status(q, id)).toBe("revisi");
      });
    });

    it("the guard also applies to direct status updates by the table owner path (trigger, not only the RPC)", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        await become(q, u.notetaker);
        await submit(q, id, 0, content([{ id: "kep-1", text: "Perbaiki alur", basis: "Rapat", needsAction: true }]));
        await q("reset role");
        expect(await codeOf(q, () => q("update public.meeting_minutes set status = 'disetujui' where meeting_id = $1", [id]))).toBe("22023");
      });
    });
  });

  describe("§5 Super Admin: read-only access to explicitly shared meetings", () => {
    it("sees nothing by default; sees a meeting (and its minutes) once a manager shares it; cannot write or join", async () => {
      await run(async (q) => {
        const id = await meeting(q, "rahasia");
        const other = await meeting(q, "umum");

        await become(q, u.admin);
        expect(await q("select id from public.meetings where id in ($1, $2)", [id, other])).toEqual([]);
        expect((await q<{ v: boolean }>("select public.can_view_meeting($1) as v", [id]))[0].v).toBe(false);
        // Super Admin cannot share a meeting with themself.
        expect(["42501", "P0002"]).toContain(await codeOf(q, () => q("select public.meeting_grant_access($1, $2, 'Audit')", [id, u.admin])));

        // Only people who manage a meeting get the Super Admin list for the "share" picker.
        await become(q, u.staff);
        expect(await q("select id from public.shareable_super_admins()")).toEqual([]);
        await become(q, u.mgr);
        expect(await q("select id from public.shareable_super_admins()")).toEqual([{ id: u.admin }]);
        await q("select public.meeting_grant_access($1, $2, 'Pemeriksaan')", [id, u.admin]);

        await become(q, u.admin);
        expect(await q("select id from public.meetings where id in ($1, $2)", [id, other])).toEqual([{ id }]);
        expect((await q<{ v: boolean }>("select public.can_view_meeting($1) as v", [id]))[0].v).toBe(true);
        expect((await q<{ n: number }>("select count(*)::int as n from public.meeting_agendas where meeting_id = $1", [id]))[0].n).toBe(1);
        // Read-only: workflow commands stay closed to Super Admin.
        expect(["42501", "P0002", "55000"]).toContain(await codeOf(q, () => q("select public.minute_save_draft($1, 0, $2::jsonb)", [id, content([])])));
        expect(await codeOf(q, () => q("update public.meetings set title = 'x' where id = $1", [id]))).not.toBe("ok");
        expect(await q("select id from public.meetings where id = $1 and title = 'x'", [id])).toEqual([]);

        // Still never a participant.
        await q("reset role");
        expect(await codeOf(q, () => q("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [id, u.admin]))).not.toBe("ok");

        // Revoking removes the access again.
        await become(q, u.mgr);
        await q("select public.meeting_revoke_access($1, $2)", [id, u.admin]);
        await become(q, u.admin);
        expect(await q("select id from public.meetings where id = $1", [id])).toEqual([]);
      });
    });

    it("a deleted meeting is not visible even when shared", async () => {
      await run(async (q) => {
        const id = await meeting(q);

        await q("select public.meeting_grant_access($1, $2, 'Pemeriksaan')", [id, u.admin]);
        await q("reset role");
        await q("update public.meetings set deleted_at = now() where id = $1", [id]);
        await become(q, u.admin);
        expect(await q("select id from public.meetings where id = $1", [id])).toEqual([]);
      });
    });
  });

  describe("§13 Auditor designation", () => {
    it("only Super Admin grants it; the auditor reads the Audit Log; revoking closes it again", async () => {
      await run(async (q) => {
        await become(q, u.outsider);
        expect((await q<{ n: number }>("select count(*)::int as n from public.audit_logs"))[0].n).toBe(0);
        expect((await q<{ v: boolean }>("select public.is_auditor() as v"))[0].v).toBe(false);

        for (const who of [u.mgr, u.outsider]) {
          await become(q, who);
          expect(await codeOf(q, () => q("select public.admin_set_auditor($1, true)", [u.outsider]))).toBe("42501");
        }

        await become(q, u.admin);
        expect(await codeOf(q, () => q("select public.admin_set_auditor($1, true)", [u.admin]))).toBe("P0002");
        await q("select public.admin_set_auditor($1, true)", [u.outsider]);
        await q("select public.admin_set_auditor($1, true)", [u.outsider]);

        await become(q, u.outsider);
        expect((await q<{ v: boolean }>("select public.is_auditor() as v"))[0].v).toBe(true);
        const logs = await q<{ action: string }>("select action from public.audit_logs where action = 'Beri akses auditor'");
        expect(logs.length).toBeGreaterThan(0);
        // Export is logged first and allowed for the auditor; for other users it stays closed.
        expect(await codeOf(q, () => q("select public.admin_log_audit_export(3, 'uji')"))).toBe("ok");
        // Read-only: no direct writes and no admin functions.
        expect(await codeOf(q, () => q("delete from public.audit_logs"))).not.toBe("ok");
        expect(await codeOf(q, () => q("select public.admin_set_auditor($1, true)", [u.staff]))).toBe("42501");
        expect(await codeOf(q, () => q("insert into public.audit_viewers (user_id) values ($1)", [u.staff]))).not.toBe("ok");

        // Other users still see nothing.
        await become(q, u.staff);
        expect((await q<{ n: number }>("select count(*)::int as n from public.audit_logs"))[0].n).toBe(0);
        expect(await codeOf(q, () => q("select public.admin_log_audit_export(3, 'uji')"))).toBe("42501");
        expect((await q<{ n: number }>("select count(*)::int as n from public.audit_viewers"))[0].n).toBe(0);

        await become(q, u.admin);
        await q("select public.admin_set_auditor($1, false)", [u.outsider]);
        expect(await q<{ action: string }>("select action from public.audit_logs where action = 'Cabut akses auditor'")).toHaveLength(1);
        await become(q, u.outsider);
        expect((await q<{ n: number }>("select count(*)::int as n from public.audit_logs"))[0].n).toBe(0);
      });
    });
  });
});
