import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261215000000: a user who lost write authority hands a COPY of their draft to the meeting's responsible manager,
 * who accepts it as their own draft and saves it with their own authority. No new privilege is created. In-memory PostgreSQL.
 */
describe("draft hand-off to the responsible manager", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "mgr2", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "far", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "writer", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "other", role: "staff", assignments: [[org.PRG, "Staff"]] },
    ]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string, role = "authenticated") => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [u[who]]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(u[who], Math.floor(Date.now() / 1000) + 10)]);
    await q(`set local role ${role}`);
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
  const PAYLOAD = { title: "ISI-DRAF-RAHASIA", purpose: "tujuan" };

  /** An internal meeting in the PRG unit with the writer as participant, and the writer's draft for it. */
  const fixture = async (q: Query) => {
    await become(q, "mgr");

    const meeting = (
      await q<{ id: string }>(
        "select public.meeting_create(null, 'PENANDA-JUDUL-RAPAT', null, 'koordinasi', $1, 'internal', 'luring', 'Ruang', null, '2026-12-10T09:00:00+07:00', '2026-12-10T10:00:00+07:00', $2, null, null, $3::uuid[], '[{\"topic\":\"Agenda satu\"}]') as id",
        [org.PRG, u.leader, `{${u.writer}}`],
      )
    )[0].id;

    // Pengelola kedua adalah penanggung jawab kedua rapat ini (sejak 20261228000000 hanya penanggung jawab yang mengelola).
    await q("select public.meeting_add_manager($1, $2)", [meeting, u.mgr2]);
    await become(q, "writer");

    const draft = (await q<{ id: string }>("select id from public.work_draft_save(null, 'meeting_edit', $1, 'Perubahan rapat (draf)', $2::jsonb, null)", [meeting, JSON.stringify(PAYLOAD)]))[0].id;

    return { meeting, draft };
  };
  const submit = (q: Query, draft: string, note: string | null = "Mohon dilanjutkan") => q<{ id: string }>("select public.handoff_submit($1, $2) as id", [draft, note]).then((r) => r[0].id);
  const inbox = async (q: Query, who: string) => {
    await become(q, who);

    return q<{ id: string; meeting_title: string; from_name: string }>("select id, meeting_title, from_name from public.handoff_inbox()");
  };

  it("only the sender and the meeting's managers can see a hand-off; the Super Admin, other staff and managers elsewhere cannot", async () => {
    await t.as({ id: u.writer }, async (q) => {
      const { draft } = await fixture(q);
      const id = await submit(q, draft);

      for (const who of ["mgr", "mgr2"]) expect(await inbox(q, who), who).toHaveLength(1);
      for (const who of ["far", "admin", "other", "leader", "writer"]) expect(await inbox(q, who), who).toHaveLength(0);

      // The table itself follows the same rule.
      for (const [who, n] of [["writer", 1], ["mgr", 1], ["mgr2", 1], ["far", 0], ["admin", 0], ["other", 0]] as const) {
        await become(q, who);
        expect(await q("select 1 from public.draft_handoffs where id = $1", [id]), who).toHaveLength(n);
      }

      // The inbox lists who and which meeting, never the draft's content.
      const [row] = await inbox(q, "mgr");

      expect(JSON.stringify(row)).not.toContain("ISI-DRAF-RAHASIA");
      expect(row.from_name).toBeTruthy();
    });
  });

  it("accepting copies the draft to the manager as THEIR OWN draft, empties the hand-off, and a second manager is refused", async () => {
    await t.as({ id: u.writer }, async (q) => {
      const { meeting, draft } = await fixture(q);
      const id = await submit(q, draft);

      await become(q, "mgr");

      const mine = (await q<{ r: string }>("select public.handoff_accept($1) as r", [id]))[0].r;

      expect((await q<{ owner_id: string; kind: string; subject_id: string; payload: { title: string } }>("select owner_id, kind, subject_id, payload from public.work_drafts where id = $1", [mine]))[0]).toMatchObject({ owner_id: u.mgr, kind: "meeting_edit", subject_id: meeting, payload: { title: "ISI-DRAF-RAHASIA" } });
      await become(q, "mgr2");
      expect(await codeOf(q, () => q("select public.handoff_accept($1)", [id])), "second manager").toBe("YP001");
      expect(await codeOf(q, () => q("select public.handoff_reject($1)", [id])), "reject after accept").toBe("YP001");
      expect(await q("select 1 from public.work_drafts where id = $1", [mine]), "the manager's draft is private to the manager").toHaveLength(0);
      await q("reset role");

      const [h] = await q<{ status: string; payload: object; decided_by: string }>("select status, payload, decided_by from public.draft_handoffs where id = $1", [id]);

      expect(h).toEqual({ status: "accepted", payload: {}, decided_by: u.mgr });
      // The sender's own draft is untouched by the hand-off.
      expect(await q("select 1 from public.work_drafts where id = $1 and status = 'active'", [draft])).toHaveLength(1);
    });
  });

  it("nobody gains write power: the sender, an unrelated manager and the Super Admin cannot accept, and the sender cannot accept their own", async () => {
    await t.as({ id: u.writer }, async (q) => {
      const { draft } = await fixture(q);
      const id = await submit(q, draft);

      for (const who of ["writer", "far", "admin", "other"]) {
        await become(q, who);
        expect(await codeOf(q, () => q("select public.handoff_accept($1)", [id])), `accept as ${who}`).toBe("42501");
        expect(await codeOf(q, () => q("select public.handoff_reject($1)", [id])), `reject as ${who}`).toBe("42501");
      }
      await q("reset role");
      expect((await q<{ status: string }>("select status from public.draft_handoffs where id = $1", [id]))[0].status).toBe("submitted");
      // The sender still cannot edit the meeting itself: the hand-off did not change their authority.
      await become(q, "writer");
      expect(await q("select 1 from public.work_drafts where kind = 'meeting_edit'")).toHaveLength(1);
    });
  });

  it("only one's own active edit draft for a real meeting can be handed off, once", async () => {
    await t.as({ id: u.writer }, async (q) => {
      const { draft } = await fixture(q);

      await become(q, "other");
      expect(await codeOf(q, () => submit(q, draft)), "someone else's draft").toBe("P0002");
      await become(q, "writer");

      const fresh = (await q<{ id: string }>("select id from public.work_draft_save(null, 'meeting_new', null, 'Rapat baru (draf)', '{}'::jsonb, null)"))[0].id;

      expect(await codeOf(q, () => submit(q, fresh)), "a new-meeting draft").toBe("P0002");
      expect(await codeOf(q, () => q("select public.handoff_submit($1, $2)", [draft, "x".repeat(301)])), "note too long").toBe("22023");
      await submit(q, draft);
      expect(await codeOf(q, () => submit(q, draft)), "duplicate").toBe("YP001");
      await become(q, "admin");
      expect(await codeOf(q, () => submit(q, draft)), "super admin").toBe("42501");
    });
  });

  it("an accept that cannot create the manager's draft leaves the hand-off waiting", async () => {
    await t.as({ id: u.writer }, async (q) => {
      const { meeting, draft } = await fixture(q);
      const id = await submit(q, draft);

      await become(q, "mgr");
      await q("select public.work_draft_save(null, 'meeting_edit', $1, 'Perubahan rapat (draf)', '{}'::jsonb, null)", [meeting]);
      expect(await codeOf(q, () => q("select public.handoff_accept($1)", [id]))).toBe("YP001");
      await q("reset role");
      expect((await q<{ status: string }>("select status from public.draft_handoffs where id = $1", [id]))[0].status).toBe("submitted");
    });
  });

  it("the sender can withdraw; a rejection carries a note the sender can read; both empty the content", async () => {
    await t.as({ id: u.writer }, async (q) => {
      const { draft } = await fixture(q);
      const first = await submit(q, draft);

      await become(q, "other");
      expect(await codeOf(q, () => q("select public.handoff_withdraw($1)", [first])), "not the sender").toBe("YP001");
      await become(q, "writer");
      await q("select public.handoff_withdraw($1)", [first]);

      const second = await submit(q, draft);

      await become(q, "mgr");
      await q("select public.handoff_reject($1, 'Belum perlu diubah')", [second]);
      await become(q, "writer");

      const mine = await q<{ status: string; decision_note: string | null }>("select status, decision_note from public.handoff_mine() order by created_at");

      expect(mine.map((r) => r.status)).toEqual(["withdrawn", "rejected"]);
      expect(mine.find((r) => r.status === "rejected")?.decision_note).toBe("Belum perlu diubah");
      await q("reset role");
      expect((await q<{ n: number }>("select count(*)::int n from public.draft_handoffs where payload <> '{}'::jsonb"))[0].n).toBe(0);
    });
  });

  it("an unanswered hand-off expires on its own: content emptied, audited by the system, gone from the inbox", async () => {
    await t.as({ id: u.writer }, async (q) => {
      const { draft } = await fixture(q);
      const id = await submit(q, draft);

      await q("reset role");
      await q("update public.draft_handoffs set expires_at = now() - interval '1 second' where id = $1", [id]);
      expect(await inbox(q, "mgr"), "expired entries are not offered").toHaveLength(0);
      await q("reset role");
      await q("select set_config('request.jwt.claim.sub', '', true)"); // the scheduler has no signed-in user
      await q("select set_config('request.jwt.claims', '{}', true)");
      await q("set local role service_role");
      expect((await q<{ r: { handoffs_expired: number } }>("select public.yp_maintenance_sweep() as r"))[0].r.handoffs_expired).toBeGreaterThanOrEqual(1);
      await q("reset role");
      expect((await q<{ status: string; payload: object }>("select status, payload from public.draft_handoffs where id = $1", [id]))[0]).toEqual({ status: "expired", payload: {} });

      const [a] = await q<{ actor_id: string | null; initiator: string; target_user_id: string }>("select actor_id, initiator, target_user_id from public.audit_logs where action = 'Penyerahan draf berakhir'");

      expect(a).toMatchObject({ actor_id: null, initiator: "system", target_user_id: u.writer });
    });
  });

  it("every step is audited with actor, target and a meeting prefix, never the title or the draft content", async () => {
    await t.as({ id: u.writer }, async (q) => {
      const { draft } = await fixture(q);
      const id = await submit(q, draft);

      await become(q, "mgr");
      await q("select public.handoff_accept($1)", [id]);
      await q("reset role");

      const rows = await q<{ action: string; actor_id: string; target_user_id: string; summary: string }>("select action, actor_id, target_user_id, summary from public.audit_logs where action in ('Draf diserahkan', 'Draf diterima') order by id");

      expect(rows.map((r) => r.action)).toEqual(["Draf diserahkan", "Draf diterima"]);
      expect(rows[0]).toMatchObject({ actor_id: u.writer, target_user_id: u.writer });
      expect(rows[1]).toMatchObject({ actor_id: u.mgr, target_user_id: u.writer });
      expect(JSON.stringify(rows)).not.toMatch(/PENANDA-JUDUL-RAPAT|ISI-DRAF-RAHASIA/);
    });
  });
});
