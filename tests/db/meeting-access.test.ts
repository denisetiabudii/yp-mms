import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Access grants (20261126000000) under the authority rules of 20261129000000, and a cancel audit without free text.
 * Behaviour follows Demo Mode. Roles mirror the preview test accounts. In-memory PostgreSQL, `authenticated` role.
 */
describe("confidential meetings and access grants", () => {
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
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "member", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "gone", role: "staff", active: false },
    ]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [u[who]]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(u[who], Math.floor(Date.now() / 1000) + 10)]);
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

  /** Created by the manager, who is NOT a participant. */
  const create = (q: Query, cls = "rahasia") =>
    q<{ id: string }>(
      "select public.meeting_create(null, 'PENANDA-JUDUL', null, 'koordinasi', $1, $2::public.meeting_classification, 'luring', 'Ruang', null, '2026-12-10T09:00:00+07:00', '2026-12-10T10:00:00+07:00', $3, null, null, $4::uuid[], '[{\"topic\":\"PENANDA-AGENDA\"}]') as id",
      [org.PRG, cls, u.leader, `{${u.member}}`],
    ).then((r) => r[0].id);

  const sees = async (q: Query, who: string, id: string) => {
    await become(q, who);
    const n = await q<{ n: number }>(
      "select (select count(*) from public.meetings where id = $1)::int + (select count(*) from public.meeting_agendas where meeting_id = $1)::int + (select count(*) from public.meeting_participants where meeting_id = $1)::int as n",
      [id],
    );
    return n[0].n > 0;
  };
  const grant = (q: Query, id: string, who: string, note: string | null = null) => q("select public.meeting_grant_access($1, $2, $3)", [id, u[who], note]);
  const revoke = (q: Query, id: string, who: string) => q("select public.meeting_revoke_access($1, $2)", [id, u[who]]);

  it("a non-involved creator of a Rahasia meeting is its responsible manager; involved people see it; others do not", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      for (const who of ["mgr", "leader", "member"]) expect(await sees(q, who, id), who).toBe(true);
      for (const who of ["admin", "director"]) expect(await sees(q, who, id), who).toBe(false);
      expect(await sees(q, "ceo", id), "ceo").toBe(true); // the CEO sees every meeting (owner decision 2026-12-15)
      await q("reset role");
      expect(await q("select user_id, assigned_by from public.meeting_managers where meeting_id = $1", [id])).toEqual([{ user_id: u.mgr, assigned_by: u.mgr }]);
      expect(await q("select 1 from public.meeting_access where meeting_id = $1", [id])).toEqual([]); // tanggung jawab, bukan izin
    });
  });

  it("no grant row is needed for other classifications", async () => {
    await inTx(async (q) => {
      const id = await create(q, "internal");

      await q("reset role");
      expect(await q("select 1 from public.meeting_access where meeting_id = $1", [id])).toEqual([]);
    });
  });

  it("a granted person can open it and is told; revoking removes access and the notification", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await grant(q, id, "director", "Perlu tahu");
      expect(await sees(q, "director", id)).toBe(true);
      expect(await q("select message from public.notifications")).toEqual([{ message: 'Anda diberi akses ke rapat "PENANDA-JUDUL".' }]);

      await become(q, "mgr");
      expect((await q("select user_id from public.meeting_access where meeting_id = $1", [id])).length).toBe(1); // responsible manager reads the list
      await revoke(q, id, "director");
      expect(await sees(q, "director", id)).toBe(false);
      expect(await q("select * from public.notifications")).toEqual([]);
    });
  });

  it("only a responsible manager may grant or revoke; invalid grants are refused", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      for (const [who, code] of [["admin", "P0002"], ["director", "P0002"], ["ceo", "42501"], ["member", "42501"], ["leader", "42501"]] as const) {
        await become(q, who);
        expect(await codeOf(q, () => grant(q, id, who === "member" ? "director" : "member")), who).toBe(code);
        expect(await codeOf(q, () => revoke(q, id, "mgr")), who).toBe(code);
      }

      await become(q, "mgr");
      expect(await codeOf(q, () => grant(q, id, "gone"))).toBe("22023");
      expect(await codeOf(q, () => grant(q, id, "mgr"))).toBe("22023"); // already has access
      expect(await codeOf(q, () => grant(q, id, "director", "x".repeat(301)))).toBe("22023");
      expect(await codeOf(q, () => revoke(q, id, "director"))).toBe("P0002");
      expect(await codeOf(q, () => q("insert into public.meeting_access (meeting_id, user_id) values ($1, $2)", [id, u.director]))).toBe("42501");
      await q("reset role");
      await q("set local role anon");
      expect(await codeOf(q, () => grant(q, id, "director"))).toBe("42501");
    });
  });

  it("no audit entry of a Rahasia meeting carries its title, agenda or cancellation reason", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await grant(q, id, "director", "PENANDA-CATATAN");
      await revoke(q, id, "director");
      await q("select public.meeting_cancel($1, 1, 'PENANDA-ALASAN pembatalan')", [id]);
      await q("reset role");
      const rows = await q<{ object_label: string; line: string }>("select object_label, concat_ws(' ', object_label, summary, changes::text) as line from public.audit_logs where object_type in ('Rapat', 'Akses Rapat')");

      expect(rows.length).toBeGreaterThanOrEqual(5);
      expect(rows.every((r) => r.object_label === "Rapat Rahasia")).toBe(true);
      expect(rows.map((r) => r.line).join(" ")).not.toContain("PENANDA");
      expect(await q("select cancel_reason from public.meetings where id = $1", [id])).toEqual([{ cancel_reason: "PENANDA-ALASAN pembatalan" }]);
    });
  });
});
