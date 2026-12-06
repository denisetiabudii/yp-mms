import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261213000000: server-side unfinished work (owner-only, versioned, retained), account-change notices that arrive
 * with a real session revocation, and exact-item temporary read access approved by the Super Admin. In-memory PostgreSQL.
 */
describe("recoverable work, account notices and temporary access", () => {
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
      { key: "writer1", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "writer2", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "outsider", role: "staff", assignments: [[org.LAZ, "Staff"]] },
    ]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string, iat = Math.floor(Date.now() / 1000) + 10) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [u[who]]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(u[who], iat)]);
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
  /** A confidential meeting in the manager's unit that `outsider` cannot see. */
  const meeting = async (q: Query) => {
    await become(q, "mgr");

    return (
      await q<{ id: string }>(
        "select public.meeting_create(null, 'PENANDA-RAHASIA', null, 'koordinasi', $1, 'rahasia', 'luring', 'Ruang', null, '2026-12-10T09:00:00+07:00', '2026-12-10T10:00:00+07:00', $2, null, null, '{}'::uuid[], '[{\"topic\":\"Agenda satu\"}]') as id",
        [org.PRG, u.leader],
      )
    )[0].id;
  };
  const save = (q: Query, id: string | null, kind: string, subject: string | null, payload: object, version: number | null) =>
    q<{ id: string; row_version: number }>("select * from public.work_draft_save($1, $2, $3, 'Draf', $4::jsonb, $5)", [id, kind, subject, JSON.stringify(payload), version]);

  it("a draft is owned: others, including the Super Admin, cannot read it; the owner can read and update it with version checks", async () => {
    await t.as({ id: u.writer1 }, async (q) => {
      await become(q, "writer1");

      const [d] = await save(q, null, "meeting_new", null, { title: "Rahasia isi draf" }, null);

      expect(d.row_version).toBe(1);
      expect((await q("select 1 from public.work_drafts"))).toHaveLength(1);

      const [d2] = await save(q, d.id, "meeting_new", null, { title: "Rahasia isi draf v2" }, 1);

      expect(d2.row_version).toBe(2);
      // A stale tab (still on version 1) is refused instead of silently overwriting.
      expect(await codeOf(q, () => save(q, d.id, "meeting_new", null, { title: "usang" }, 1))).toBe("YP001");

      for (const who of ["writer2", "admin", "mgr"]) {
        await become(q, who);
        expect(await q("select 1 from public.work_drafts"), who).toHaveLength(0);
        expect(await codeOf(q, () => q("select public.work_draft_close($1, 'discarded')", [d.id])), who).toBe("ok"); // no-op for non-owners
      }

      await become(q, "writer1");
      expect(await q("select 1 from public.work_drafts where status = 'active'")).toHaveLength(1);
    });
  });

  it("only one active new-meeting draft per owner; the Super Admin cannot create work drafts; payload size is capped", async () => {
    await t.as({ id: u.writer1 }, async (q) => {
      await become(q, "writer1");
      await save(q, null, "meeting_new", null, { a: 1 }, null);
      expect(await codeOf(q, () => save(q, null, "meeting_new", null, { a: 2 }, null))).toBe("YP001");
      expect(await codeOf(q, () => save(q, null, "meeting_new", null, { big: "x".repeat(210_000) }, null))).not.toBe("ok");
      await become(q, "admin");
      expect(await codeOf(q, () => save(q, null, "meeting_new", null, {}, null))).toBe("42501");
    });
  });

  it("discarding or expiring a draft empties its content; retention is 30 days from the last change", async () => {
    await t.as({ id: u.writer1 }, async (q) => {
      await become(q, "writer1");

      const [d] = await save(q, null, "meeting_new", null, { title: "isi" }, null);

      await q("reset role");
      expect((await q<{ days: number }>("select round(extract(epoch from (expires_at - updated_at)) / 86400)::int as days from public.work_drafts where id = $1", [d.id]))[0].days).toBe(30);
      await q("update public.work_drafts set expires_at = now() - interval '1 minute' where id = $1", [d.id]);
      await become(q, "writer1");
      expect(await q("select * from public.work_draft_list()")).toHaveLength(0);
      await q("reset role");

      const [row] = await q<{ status: string; payload: object }>("select status, payload from public.work_drafts where id = $1", [d.id]);

      expect(row.status).toBe("expired");
      expect(row.payload).toEqual({});
    });
  });

  it("a role change by the Super Admin ends only that account's sessions and leaves an accurate notice with the pending-work count", async () => {
    await t.as({ id: u.writer1 }, async (q) => {
      await become(q, "writer1");
      await save(q, null, "meeting_new", null, { title: "belum selesai" }, null);
      await q("reset role");
      await q("delete from public.account_notices"); // notices written while seeding accounts are not under test
      await become(q, "admin");
      await q("select public.admin_set_user_role($1, 'staff')", [u.writer1]);
      await q("reset role");

      const [revoked] = await q<{ revoked: boolean }>("select session_revoked_at is not null as revoked from public.profiles where id = $1", [u.writer1]);
      const [other] = await q<{ revoked: boolean }>("select session_revoked_at is not null as revoked from public.profiles where id = $1", [u.writer2]);

      expect(revoked.revoked).toBe(true);
      expect(other.revoked).toBe(false);

      const notices = await q<{ kind: string; message: string; pending_count: number; recipient_id: string }>("select kind, message, pending_count, recipient_id from public.account_notices");

      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatchObject({ kind: "perubahan_peran", pending_count: 1, recipient_id: u.writer1 });
      expect(notices[0].message).toContain("dari Notulis menjadi Staff/Karyawan");
      expect(notices[0].message).toContain("1 pekerjaan belum selesai tersimpan di server");
      expect(notices[0].message).not.toContain("belum selesai\"");
      // The notice is delivered after the session ended: the recipient reads it with an OLD token, others never see it.
      await become(q, "writer1", Math.floor(Date.now() / 1000) - 3600);
      expect(await q("select 1 from public.account_notices")).toHaveLength(1);
      await become(q, "writer2");
      expect(await q("select 1 from public.account_notices")).toHaveLength(0);
      // The draft survives the role change and can still be read by its owner after signing in again.
      await become(q, "writer1");
      expect(await q("select 1 from public.work_drafts where status = 'active'")).toHaveLength(1);
    });
  });

  it("deactivation and assignment changes notify accurately; an unchanged assignment set revokes nothing", async () => {
    await t.as({ id: u.admin }, async (q) => {
      await q("reset role");
      await q("delete from public.account_notices");
      await become(q, "admin");
      await q("select public.admin_set_user_active($1, false)", [u.writer2]);
      await q("reset role");
      expect((await q<{ message: string }>("select message from public.account_notices where recipient_id = $1 and kind = 'akun_dinonaktifkan'", [u.writer2]))[0].message).toContain("dinonaktifkan");

      await become(q, "admin");

      const same = await q<{ r: boolean }>("select public.admin_set_user_assignments($1, '[]'::jsonb) as r", [u.outsider]);
      const before = same[0].r;

      expect(before).toBe(true); // outsider had one assignment, now none: a real change

      await q("reset role");
      expect((await q<{ revoked: boolean }>("select session_revoked_at is not null as revoked from public.profiles where id = $1", [u.outsider]))[0].revoked).toBe(true);
      expect((await q("select 1 from public.account_notices where recipient_id = $1 and kind = 'penugasan_diubah'", [u.outsider]))).toHaveLength(1);

      await q("update public.profiles set session_revoked_at = null where id = $1", [u.leader]);
      await become(q, "admin");
      expect((await q<{ r: boolean }>("select public.admin_set_user_assignments($1, '[]'::jsonb) as r", [u.outsider]))[0].r).toBe(false);
      await q("reset role");
      expect((await q("select 1 from public.account_notices where recipient_id = $1 and kind = 'penugasan_diubah'", [u.outsider]))).toHaveLength(1); // no second notice
    });
  });

  describe("temporary access", () => {
    const request = (q: Query, id: string, reason = "Perlu menyelesaikan notulen") => q<{ id: string }>("select public.temp_access_request($1, $2) as id", [id, reason]).then((r) => r[0].id);

    it("requires pending work for exactly that meeting; unrelated users and meetings are refused", async () => {
      await t.as({ id: u.mgr }, async (q) => {
        const a = await meeting(q);
        const b = await meeting(q);

        await become(q, "outsider");
        expect(await codeOf(q, () => request(q, a)), "no pending work").toBe("42501");
        // Pending work for meeting A (a minute draft written by the outsider) does not open meeting B.
        await q("reset role");
        await q("insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by) values ($1, 'draft', '{}'::jsonb, $2, $2)", [a, u.outsider]);
        await become(q, "outsider");
        expect(await codeOf(q, () => request(q, b)), "other meeting").toBe("42501");
        expect(await codeOf(q, () => request(q, a, "x")), "reason too short").toBe("22023");
        expect(await codeOf(q, () => request(q, a)), "valid").toBe("ok");
        expect(await codeOf(q, () => request(q, a)), "duplicate open request").toBe("23505");
        await become(q, "leader");
        expect(await codeOf(q, () => request(q, a)), "already has access").toBe("22023");
      });
    });

    it("only the Super Admin decides; an approved grant is read-only, exact-meeting, per-user, and ends at expiry or on revoke", async () => {
      await t.as({ id: u.mgr }, async (q) => {
        const a = await meeting(q);
        const b = await meeting(q);

        await q("reset role");
        await q("insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by) values ($1, 'draft', '{}'::jsonb, $2, $2)", [a, u.outsider]);
        await become(q, "outsider");

        const id = await request(q, a);
        const sees = async (who: string, m: string) => {
          await become(q, who);

          return (await q("select 1 from public.meetings where id = $1", [m])).length > 0;
        };

        expect(await sees("outsider", a)).toBe(false);
        expect(await codeOf(q, () => q("select public.temp_access_decide($1, true, 24)", [id])), "requester cannot self-approve").toBe("42501");
        await become(q, "mgr");
        expect(await codeOf(q, () => q("select public.temp_access_decide($1, true, 24)", [id])), "manager cannot approve").toBe("42501");
        await become(q, "admin");
        expect(await codeOf(q, () => q("select public.temp_access_decide($1, true, 500)", [id])), "duration cap").toBe("22023");
        expect(await codeOf(q, () => q("select public.temp_access_decide($1, true, 24)", [id]))).toBe("ok");
        // A second, racing decision on the same request is refused (row lock + status check).
        expect(await codeOf(q, () => q("select public.temp_access_decide($1, false)", [id]))).toBe("YP001");

        expect(await sees("outsider", a), "granted meeting").toBe(true);
        expect(await sees("outsider", b), "other meeting stays hidden").toBe(false);
        expect(await sees("writer1", a), "other users unaffected").toBe(false);
        await become(q, "outsider");
        expect(await codeOf(q, () => q("select public.meeting_cancel($1, 1, 'tidak berhak')", [a])), "read-only: no write").not.toBe("ok");

        await q("reset role");
        await q("update public.temp_access set expires_at = now() - interval '1 second' where id = $1", [id]);
        expect(await sees("outsider", a), "expired").toBe(false);

        await become(q, "admin");
        await q("select public.temp_access_sweep()");
        await q("reset role");
        expect((await q<{ status: string }>("select status from public.temp_access where id = $1", [id]))[0].status).toBe("expired");

        const actions = (await q<{ action: string; actor_id: string | null; initiator: string; target_user_id: string; object_label: string; summary: string }>(
          "select action, actor_id, initiator, target_user_id, object_label, summary from public.audit_logs where action like 'Akses sementara%' order by id",
        ));

        expect(actions.map((r) => r.action)).toEqual(["Akses sementara diminta", "Akses sementara disetujui", "Akses sementara berakhir"]);
        expect(actions[0]).toMatchObject({ actor_id: u.outsider, target_user_id: u.outsider, initiator: "user" });
        expect(actions[1]).toMatchObject({ actor_id: u.admin, target_user_id: u.outsider });
        expect(actions[2]).toMatchObject({ actor_id: null, initiator: "system" });
        expect(JSON.stringify(actions)).not.toContain("PENANDA-RAHASIA"); // the confidential title is never written to the audit log
      });
    });

    it("the Super Admin sees how many requests wait; nobody else learns it", async () => {
      await t.as({ id: u.mgr }, async (q) => {
        const a = await meeting(q);

        await q("reset role");
        await q("insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by) values ($1, 'draft', '{}'::jsonb, $2, $2)", [a, u.outsider]);
        await become(q, "outsider");
        await request(q, a);

        const pending = async (who: string) => {
          await become(q, who);

          return (await q<{ n: number }>("select public.temp_access_pending() as n"))[0].n;
        };

        expect(await pending("admin")).toBe(1);
        for (const who of ["outsider", "mgr", "leader", "writer1"]) expect(await pending(who), who).toBe(0);
        // An approved request no longer counts as waiting.
        await become(q, "admin");

        const [row] = await q<{ id: string }>("select id from public.temp_access where status = 'requested'");

        await q("select public.temp_access_decide($1, true, 4)", [row.id]);
        expect(await pending("admin")).toBe(0);
      });
    });

    it("automatic expiry: the grant ends at expires_at on its own; the sweep closes it and audits it exactly once, even when run twice", async () => {
      await t.as({ id: u.mgr }, async (q) => {
        const a = await meeting(q);

        await q("reset role");
        await q("insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by) values ($1, 'draft', '{}'::jsonb, $2, $2)", [a, u.outsider]);
        await become(q, "outsider");

        const id = await request(q, a);

        await become(q, "admin");
        await q("select public.temp_access_decide($1, true, 1)", [id]);
        await q("reset role");
        // Time passes: the grant is past its end, but nothing has swept yet.
        await q("update public.temp_access set expires_at = now() - interval '1 second' where id = $1", [id]);
        await become(q, "outsider");
        expect(await q("select 1 from public.meetings where id = $1", [a]), "access already ended before any sweep").toHaveLength(0);
        expect((await q<{ status: string }>("select status from public.temp_access where id = $1", [id]))[0].status).toBe("approved");

        await q("reset role");
        await q("set local role service_role");
        expect((await q<{ r: { temp_access_expired: number } }>("select public.yp_maintenance_sweep() as r"))[0].r.temp_access_expired).toBe(1);
        expect((await q<{ r: { temp_access_expired: number } }>("select public.yp_maintenance_sweep() as r"))[0].r.temp_access_expired).toBe(0);
        await q("reset role");
        expect((await q<{ status: string }>("select status from public.temp_access where id = $1", [id]))[0].status).toBe("expired");

        const ended = await q<{ actor_id: string | null; initiator: string; target_user_id: string }>("select actor_id, initiator, target_user_id from public.audit_logs where action = 'Akses sementara berakhir'");

        expect(ended).toHaveLength(1);
        expect(ended[0]).toMatchObject({ actor_id: null, initiator: "system", target_user_id: u.outsider });
        // A revoke after the fact is refused: the grant is already over.
        await become(q, "admin");
        expect(await codeOf(q, () => q("select public.temp_access_revoke($1)", [id]))).toBe("YP001");
      });
    });

    it("the maintenance sweep is not callable by signed-in users, and also expires stale drafts", async () => {
      await t.as({ id: u.writer1 }, async (q) => {
        await become(q, "writer1");
        expect(await codeOf(q, () => q("select public.yp_maintenance_sweep()"))).toBe("42501");

        const [d] = await save(q, null, "meeting_new", null, { title: "kedaluwarsa" }, null);

        await q("reset role");
        await q("update public.work_drafts set expires_at = now() - interval '1 minute' where id = $1", [d.id]);
        await q("set local role service_role");
        expect((await q<{ r: { drafts_expired: number } }>("select public.yp_maintenance_sweep() as r"))[0].r.drafts_expired).toBeGreaterThanOrEqual(1);
        await q("reset role");
        expect((await q<{ status: string; payload: object }>("select status, payload from public.work_drafts where id = $1", [d.id]))[0]).toEqual({ status: "expired", payload: {} });
      });
    });

    it("the Super Admin can revoke early; a rejected request grants nothing", async () => {
      await t.as({ id: u.mgr }, async (q) => {
        const a = await meeting(q);

        await q("reset role");
        await q("insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by) values ($1, 'draft', '{}'::jsonb, $2, $2)", [a, u.outsider]);
        await become(q, "outsider");

        const id = await request(q, a);

        await become(q, "admin");
        await q("select public.temp_access_decide($1, false)", [id]);
        await become(q, "outsider");
        expect(await q("select 1 from public.meetings where id = $1", [a])).toHaveLength(0);

        const second = await request(q, a);

        await become(q, "admin");
        await q("select public.temp_access_decide($1, true, 4)", [second]);
        await become(q, "outsider");
        expect(await q("select 1 from public.meetings where id = $1", [a])).toHaveLength(1);
        await become(q, "admin");
        await q("select public.temp_access_revoke($1)", [second]);
        await become(q, "outsider");
        expect(await q("select 1 from public.meetings where id = $1", [a])).toHaveLength(0);
      });
    });
  });
});
