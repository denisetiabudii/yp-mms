import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20261219000000: the scheduler writes reminders, near-deadline, overdue and decision follow-up notices once per recipient and object. */
describe("scheduled notifications", () => {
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
      { key: "member", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "gone", role: "staff", assignments: [[org.PRG, "Staff"]], active: false },
      { key: "outsider", role: "staff", assignments: [[org.KEU, "Staff"]] },
    ]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [u[who]]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(u[who], Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
  };
  const sweep = async (q: Query) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', '', true)");
    await q("select set_config('request.jwt.claims', '{}', true)");
    await q("set local role service_role");

    const r = (await q<{ r: { notified: number } }>("select public.yp_maintenance_sweep() as r"))[0].r.notified;

    await q("reset role");

    return r;
  };
  const make = async (q: Query, startsIn: string, extra = "") => {
    await become(q, "mgr");

    const id = (
      await q<{ id: string }>(
        `select public.meeting_create(null, 'PENANDA-JUDUL-RAHASIA', null, 'koordinasi', $1, 'rahasia', 'luring', 'Ruang A', null, now() + interval '${startsIn}', now() + interval '${startsIn}' + interval '1 hour', $2, null, null, $3::uuid[], '[{"topic":"Agenda"}]') as id`,
        [org.PRG, u.leader, `{${u.member}${extra}}`],
      )
    )[0].id;

    return id;
  };
  const rows = (q: Query, kind: string) => q<{ recipient_id: string; message: string; meeting_id: string | null; action_id: string | null }>("select recipient_id, message, meeting_id, action_id from public.notifications where kind = $1", [kind]);

  it("reminds participants, the leader and the notetaker of a meeting within 24 hours, once, never inactive users or outsiders", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const near = await make(q, "10 hours");

      await make(q, "5 days");
      await q("reset role");
      await q("update public.profiles set is_active = true where id = $1", [u.gone]); // become inactive only AFTER being invited
      await q("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [near, u.gone]);
      await q("update public.profiles set is_active = false where id = $1", [u.gone]);
      await q("delete from public.notifications");
      expect(await sweep(q)).toBeGreaterThan(0);

      const got = await rows(q, "pengingat");

      expect(new Set(got.map((r) => r.recipient_id)), "only the near meeting's active people").toEqual(new Set([u.leader, u.member]));
      expect(got.every((r) => r.meeting_id === near)).toBe(true);
      expect(got[0].message).toContain("Ruang A");
      expect(JSON.stringify(got)).not.toContain("PENANDA-JUDUL-RAHASIA"); // no meeting title in the stored text
      expect(await sweep(q), "second run adds nothing").toBe(0);
      expect((await rows(q, "pengingat")).length).toBe(got.length);
    });
  });

  it("warns the PIC of a task due within 3 days, and later once it is overdue; closed tasks and other people are left alone", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const meeting = await make(q, "7 days");

      await become(q, "mgr");

      const soon = (await q<{ id: string }>("select public.action_create(null, 'Segera', $1, null, $2, '{}'::uuid[], now() + interval '2 days', 'normal', 'Hasil', $3) as id", [meeting, u.member, u.leader]))[0].id;
      const far = (await q<{ id: string }>("select public.action_create(null, 'Nanti', $1, null, $2, '{}'::uuid[], now() + interval '10 days', 'normal', 'Hasil', $3) as id", [meeting, u.member, u.leader]))[0].id;
      const done = (await q<{ id: string }>("select public.action_create(null, 'Selesai', $1, null, $2, '{}'::uuid[], now() + interval '1 day', 'normal', 'Hasil', $3) as id", [meeting, u.member, u.leader]))[0].id;

      await q("reset role");
      await q("update public.action_items set status = 'selesai', completed_at = now(), progress = 100 where id = $1", [done]);
      await q("delete from public.notifications");
      await sweep(q);

      expect((await rows(q, "deadline")).map((r) => r.action_id)).toEqual([soon]);
      expect((await rows(q, "deadline"))[0].recipient_id).toBe(u.member);
      expect((await rows(q, "terlambat")).length).toBe(0);
      expect(far).toBeTruthy();
      // Time passes: the near task becomes overdue.
      await q("update public.action_items set deadline_at = now() - interval '1 hour' where id = $1", [soon]);
      await sweep(q);
      expect((await rows(q, "terlambat")).map((r) => r.action_id)).toEqual([soon]);
      expect(await sweep(q)).toBe(0);
    });
  });

  it("flags approved minutes whose decisions need follow-up but have none, to the leader and notetaker, without blocking anything", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const meeting = await make(q, "9 days");

      await q("reset role");
      await q("update public.meetings set notetaker_id = $2 where id = $1", [meeting, u.member]);
      await q("insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by, approved_by, approved_at) values ($1, 'disetujui', $2::jsonb, $3, $3, $3, now() - interval '3 days')",
        [meeting, JSON.stringify({ agendaNotes: [], decisions: [{ id: "d1", text: "A", needsAction: true }, { id: "d2", text: "B", needsAction: true }, { id: "d3", text: "C", needsAction: false }] }), u.mgr]);
      await q("delete from public.notifications");
      await sweep(q);

      const got = await rows(q, "tindak-lanjut-kosong");

      expect(new Set(got.map((r) => r.recipient_id))).toEqual(new Set([u.leader, u.member]));
      expect(got[0].message).toContain("2 keputusan");
      // Once a decision gets its follow-up the count stays; the notice is not repeated.
      expect(await sweep(q)).toBe(0);
    });
  });

  it("a recent approval is not flagged, and the scheduled kinds cannot be forged by users", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const meeting = await make(q, "11 days");

      await q("reset role");
      await q("insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by, approved_by, approved_at) values ($1, 'disetujui', $2::jsonb, $3, $3, $3, now() - interval '1 hour')", [meeting, JSON.stringify({ agendaNotes: [], decisions: [{ id: "d1", text: "A", needsAction: true }] }), u.mgr]);
      await q("delete from public.notifications");
      await sweep(q);
      expect((await rows(q, "tindak-lanjut-kosong")).length).toBe(0);
      await become(q, "leader");
      await q("savepoint s");
      await expect(q("select public.notify_due()")).rejects.toMatchObject({ code: "42501" });
      await q("rollback to savepoint s");
      await expect(q("insert into public.notifications (recipient_id, kind, entity_type, meeting_id, message) values ($1, 'deadline', 'meeting', $2, 'palsu')", [u.leader, meeting])).rejects.toBeTruthy();
    });
  });
});
