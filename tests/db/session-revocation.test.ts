import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migrasi 20261128000000: token yang SUDAH terbit ditolak pada permintaan berikutnya, untuk baca dan tulis, walau belum
 * kedaluwarsa. Sesi = session_id + waktu mulai (amr), seperti token Supabase.
 */
describe("immediate session revocation", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  const epoch = () => Math.floor(Date.now() / 1000);
  /** session_id adalah UUID, seperti pada token Supabase. */
  const sid = (n: number) => `0000beef-0000-4000-8000-${String(n).padStart(12, "0")}`;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin", assignments: [] },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
    ]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  type Token = { who: string; session: string; started: number; issued?: number };

  const signInAs = async (q: Query, token: Token) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [u[token.who]]);
    await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u[token.who], role: "authenticated", session_id: token.session, amr: [{ method: "password", timestamp: token.started }, ...(token.issued ? [{ method: "token_refresh", timestamp: token.issued }] : [])], iat: token.issued ?? token.started })]);
    await q("set local role authenticated");
  };

  /** What a token can do: rows readable and whether writes take effect. */
  const reach = async (q: Query, token: Token, meetingId: string) => {
    await signInAs(q, token);
    const count = async (sql: string) => (await q<{ n: number }>(sql))[0].n;
    const read = {
      meetings: await count("select count(*)::int as n from public.meetings"),
      org: (await count("select count(*)::int as n from public.org_nodes")) > 0,
      types: (await count("select count(*)::int as n from public.meeting_types")) > 0,
      role: (await q<{ r: string | null }>("select public.my_role()::text as r"))[0].r,
      scope: (await count("select count(*)::int as n from public.my_org_scope()")) > 0,
    };
    const renamed = (await q("update public.profiles set full_name = full_name returning 1")).length;
    await q("savepoint w");
    let write = "ok";

    try {
      await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [meetingId, u[token.who]]);
      await q("release savepoint w");
    } catch (error) {
      await q("rollback to savepoint w");
      write = (error as { code?: string }).code ?? "error";
    }

    return { ...read, renamed, write };
  };

  const ALIVE = { meetings: 1, org: true, types: true, role: "manager", scope: true, renamed: 1, write: "ok" };
  const DEAD = { meetings: 0, org: false, types: false, role: null, scope: false, renamed: 0, write: "P0002" };

  const withMeeting = (run: (q: Query, meetingId: string) => Promise<void>) =>
    t.as({ id: u.mgr }, async (q) => {
      const id = (await q<{ id: string }>("select public.meeting_create(null, 'Rapat', null, 'koordinasi', $1, 'rahasia', 'luring', 'R', null, '2026-12-10T09:00:00+07:00', '2026-12-10T10:00:00+07:00', $2, null, null, '{}'::uuid[], '[{\"topic\":\"Satu\"}]') as id", [org.PRG, u.mgr]))[0].id;

      await run(q, id);
    });

  it("sign out other devices: old tokens lose reads and writes at once, even after a refresh; this session and new sign-ins work", async () => {
    await withMeeting(async (q, id) => {
      const now = epoch();
      const lost = { who: "mgr", session: sid(1), started: now - 600 };
      const here = { who: "mgr", session: sid(2), started: now - 300 };

      expect(await reach(q, lost, id)).toEqual(ALIVE);
      await signInAs(q, here);
      await q("select public.session_revoke_others()");

      expect(await reach(q, lost, id)).toEqual(DEAD);
      // Token yang diperbarui dari sesi lama: iat baru, tetapi sesi dan waktu mulainya sama.
      expect(await reach(q, { ...lost, issued: now + 60 }, id)).toEqual(DEAD);
      expect(await reach(q, here, id)).toEqual(ALIVE);
      expect(await reach(q, { who: "mgr", session: sid(3), started: now + 10 }, id)).toEqual(ALIVE);
      // Sesi yang dicabut tidak dapat "mencabut balik".
      await signInAs(q, lost);
      await q("savepoint s");
      await expect(q("select public.session_revoke_others()")).rejects.toMatchObject({ code: "42501" });
      await q("rollback to savepoint s");
    });
  });

  it("sign out this device: its token is dead, others are untouched", async () => {
    await withMeeting(async (q, id) => {
      const now = epoch();
      const a = { who: "mgr", session: sid(4), started: now - 600 };
      const b = { who: "mgr", session: sid(5), started: now - 500 };

      await signInAs(q, a);
      await q("select public.session_end_current()");
      expect(await reach(q, a, id)).toEqual(DEAD);
      expect(await reach(q, { ...a, issued: now + 60 }, id)).toEqual(DEAD);
      expect(await reach(q, b, id)).toEqual(ALIVE);
    });
  });

  it("a token without a valid session_id or a valid amr reads and writes nothing, whatever its iat", async () => {
    await withMeeting(async (q, id) => {
      const now = epoch();
      const good = { sub: u.mgr, role: "authenticated", iat: now + 60, session_id: sid(20), amr: [{ method: "password", timestamp: now - 100 }] };
      const probe = async (patch: Record<string, unknown>) => {
        await q("reset role");
        await q("select set_config('request.jwt.claim.sub', $1, true)", [u.mgr]);
        await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ ...good, ...patch })]);
        await q("set local role authenticated");
        const valid = (await q<{ v: boolean }>("select public.is_session_valid() as v"))[0].v;
        const meetings = (await q("select 1 from public.meetings where id = $1", [id])).length;
        const orgNodes = (await q("select 1 from public.org_nodes")).length > 0;
        const renamed = (await q("update public.profiles set full_name = full_name returning 1")).length;

        return { valid, meetings, orgNodes, renamed };
      };
      const REFUSED = { valid: false, meetings: 0, orgNodes: false, renamed: 0 };

      expect(await probe({})).toEqual({ valid: true, meetings: 1, orgNodes: true, renamed: 1 });

      const bad: [string, Record<string, unknown>][] = [
        ["no session_id", { session_id: undefined }],
        ["empty session_id", { session_id: "" }],
        ["session_id not a UUID", { session_id: "abc" }],
        ["session_id not a string", { session_id: 12345 }],
        ["no amr", { amr: undefined }],
        ["amr empty", { amr: [] }],
        ["amr not an array", { amr: "password" }],
        ["amr of strings", { amr: ["pwd"] }],
        ["amr entry without timestamp", { amr: [{ method: "password" }] }],
        ["amr timestamp as text", { amr: [{ method: "password", timestamp: "1700000000" }] }],
        ["amr timestamp zero", { amr: [{ method: "password", timestamp: 0 }] }],
        ["one entry invalid among valid ones", { amr: [{ method: "password", timestamp: now }, { method: "totp" }] }],
        ["only token_refresh entries", { amr: [{ method: "token_refresh", timestamp: now + 60 }] }],
      ];

      for (const [name, patch] of bad) expect(await probe(patch), name).toEqual(REFUSED);

      // Tanpa session_id yang sah tidak ada pencatatan pencabutan, dan tidak ada pencabutan atas nama pengguna.
      await probe({ session_id: undefined });
      await q("savepoint s");
      await expect(q("select public.session_revoke_others()")).rejects.toMatchObject({ code: "42501" });
      await q("rollback to savepoint s");
      await q("select public.session_end_current()");
      await q("reset role");
      expect(await q("select 1 from public.ended_sessions")).toEqual([]);
    });
  });

  it("a refreshed token of a session revoked by either sign-out method stays dead", async () => {
    await withMeeting(async (q, id) => {
      const now = epoch();
      const signedOut = { who: "mgr", session: sid(30), started: now - 600 };
      const otherDevice = { who: "mgr", session: sid(31), started: now - 500 };
      const keeper = { who: "mgr", session: sid(32), started: now - 400 };

      await signInAs(q, signedOut);
      await q("select public.session_end_current()"); // keluar dari perangkat ini
      await signInAs(q, keeper);
      await q("select public.session_revoke_others()"); // keluar dari perangkat lain

      for (const token of [signedOut, otherDevice]) {
        // Diperbarui sesudah pencabutan: iat dan entri token_refresh baru, sesi serta waktu autentikasi tetap.
        expect(await reach(q, { ...token, issued: now + 3600 }, id)).toEqual(DEAD);
      }
      expect(await reach(q, { ...keeper, issued: now + 3600 }, id)).toEqual(ALIVE);
    });
  });

  it("deactivation then reactivation never revives an earlier session; a new sign-in works", async () => {
    await withMeeting(async (q, id) => {
      const now = epoch();
      const before = { who: "mgr", session: sid(6), started: now - 600 };
      const admin = { who: "admin", session: sid(7), started: now + 10 };

      // mgr adalah satu-satunya penanggung jawab rapat Rahasia; jadikan rapatnya Internal agar akun dapat dinonaktifkan.
      await q("reset role");
      await q("update public.meetings set classification = 'internal' where id = $1", [id]);
      await signInAs(q, admin);
      await q("select public.admin_set_user_active($1, false)", [u.mgr]);
      expect(await reach(q, before, id)).toEqual(DEAD);
      await signInAs(q, admin);
      await q("select public.admin_set_user_active($1, true)", [u.mgr]);
      expect(await reach(q, before, id)).toEqual(DEAD);
      expect(await reach(q, { ...before, issued: now + 60 }, id)).toEqual(DEAD);
      expect(await reach(q, { who: "mgr", session: sid(8), started: now + 10 }, id)).toEqual(ALIVE);
    });
  });

  it("the profile stays readable for its owner, and the revocation records cannot be read or written by clients", async () => {
    await withMeeting(async (q) => {
      const token = { who: "mgr", session: sid(9), started: epoch() - 600 };

      await signInAs(q, token);
      await q("select public.session_end_current()");
      expect(await q("select id from public.profiles")).toHaveLength(1);

      for (const sql of ["select * from public.ended_sessions", "select * from public.session_cutoffs", "delete from public.ended_sessions"]) {
        await q("savepoint s");
        await expect(q(sql), sql).rejects.toMatchObject({ code: "42501" });
        await q("rollback to savepoint s");
      }
    });
  });
});
