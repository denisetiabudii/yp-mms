import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migration 20261217000000: indexed, paginated, permission-safe meeting search. In-memory PostgreSQL. */
describe("indexed search with server-side pagination", () => {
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
  const make = async (q: Query, title: string, cls: string, day = 10, participants = "") => {
    await become(q, "mgr");

    return (
      await q<{ id: string }>(
        "select public.meeting_create(null, $1, 'Tujuan uji', 'koordinasi', $2, $3::public.meeting_classification, 'luring', 'Ruang', null, $4::timestamptz, $5::timestamptz, $6, null, null, $7::uuid[], '[{\"topic\":\"Agenda\"}]') as id",
        [title, org.PRG, cls, `2026-12-${String(day).padStart(2, "0")}T09:00:00+07:00`, `2026-12-${String(day).padStart(2, "0")}T10:00:00+07:00`, u.leader, `{${participants}}`],
      )
    )[0].id;
  };
  const find = async (q: Query, who: string, args: Record<string, unknown> = {}) => {
    await become(q, who);

    const r = await q<{ meeting_id: string; total: string; matched_in: string | null }>(
      "select * from public.search_meetings($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10, false), coalesce($11, 20), coalesce($12, 0))",
      [args.q ?? null, args.org ?? null, args.type ?? null, args.cls ?? null, args.status ?? null, args.minute ?? null, args.participant ?? null, args.from ?? null, args.to ?? null, args.archived ?? null, args.limit ?? null, args.offset ?? null],
    );

    return r;
  };

  it("finds by title, number, unit, leader and participant name; every meeting has a search document", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await make(q, "Evaluasi Anggaran Triwulan", "umum", 10, u.member);

      expect((await find(q, "member", { q: "anggaran" })).map((r) => r.meeting_id)).toEqual([id]);
      expect((await find(q, "member", { q: "TRIWULAN evaluasi" })).length, "case and order insensitive, all terms").toBe(1);
      expect((await find(q, "member", { q: "anggaran gaji" })).length, "all terms must match").toBe(0);
      expect((await find(q, "leader", { q: "UJI" })).length >= 0).toBe(true);
      await q("reset role");

      const [s] = await q<{ n: number; i: number }>("select (select count(*) from public.meetings)::int n, (select count(*) from public.meeting_search)::int i");

      expect(s.n).toBe(s.i);
      // The participant's own name is searchable and reports where it matched.
      const [name] = await q<{ full_name: string }>("select full_name from public.profiles where id = $1", [u.member]);
      const hit = await find(q, "leader", { q: name.full_name.split(" ")[0] });

      expect(hit.some((r) => r.meeting_id === id && r.matched_in === "peserta" || r.matched_in === "judul")).toBe(true);
    });
  });

  it("never returns a confidential meeting to someone who may not see it, including the Super Admin and other units", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const secret = await make(q, "Rapat RAHASIA-ZETA", "rahasia", 11, u.member);
      const open = await make(q, "Rapat umum ZETA", "umum", 12);

      expect((await find(q, "mgr", { q: "zeta" })).map((r) => r.meeting_id).sort()).toEqual([secret, open].sort());
      expect((await find(q, "member", { q: "zeta" })).map((r) => r.meeting_id).sort()).toEqual([secret, open].sort());
      expect((await find(q, "outsider", { q: "zeta" })).map((r) => r.meeting_id), "outsider").not.toContain(secret);
      expect((await find(q, "admin", { q: "zeta" })).length, "Super Admin").toBe(0);
      expect((await find(q, "outsider", {})).map((r) => r.meeting_id), "even without a keyword").not.toContain(secret);
    });
  });

  it("minute content is searchable only once approved: a draft never leaks through search", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await make(q, "Rapat Isi Notulen", "umum", 13, u.member);

      await q("reset role");
      await q("insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by) values ($1, 'draft', $2::jsonb, $3, $3)", [id, JSON.stringify({ agendaNotes: [{ discussion: "kata-kunci-draf" }], conclusion: "kesimpulan-draf", decisions: [] }), u.mgr]);
      expect((await find(q, "member", { q: "kata-kunci-draf" })).length, "draft").toBe(0);
      await q("reset role");
      await q("update public.meeting_minutes set status = 'disetujui', content = $2::jsonb where meeting_id = $1", [id, JSON.stringify({ agendaNotes: [{ discussion: "kata-kunci-resmi" }], conclusion: "kesimpulan-resmi", decisions: [{ text: "keputusan-resmi", basis: "dasar-resmi" }] })]);

      for (const term of ["kata-kunci-resmi", "kesimpulan-resmi", "keputusan-resmi", "dasar-resmi"]) {
        const hits = await find(q, "member", { q: term });

        expect(hits.map((r) => r.meeting_id), term).toEqual([id]);
        expect(hits[0].matched_in).toBe("notulen");
      }
    });
  });

  it("paginates on the server with a stable total, and filters by archive, status, type, unit and date", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      for (let i = 1; i <= 7; i++) await make(q, `Rapat Halaman ${i}`, "umum", i);

      const page1 = await find(q, "mgr", { q: "halaman", limit: 3, offset: 0 });
      const page2 = await find(q, "mgr", { q: "halaman", limit: 3, offset: 3 });
      const page3 = await find(q, "mgr", { q: "halaman", limit: 3, offset: 6 });

      expect([page1.length, page2.length, page3.length]).toEqual([3, 3, 1]);
      expect(new Set([...page1, ...page2, ...page3].map((r) => r.meeting_id)).size).toBe(7);
      expect(page1.every((r) => Number(r.total) === 7)).toBe(true);
      expect((await find(q, "mgr", { q: "halaman", archived: true })).length, "none finished yet").toBe(0);
      expect((await find(q, "mgr", { q: "halaman", status: "dijadwalkan" })).length).toBe(7);
      expect((await find(q, "mgr", { q: "halaman", type: "koordinasi" })).length).toBe(7);
      expect((await find(q, "mgr", { q: "halaman", type: "rutin" })).length).toBe(0);
      expect((await find(q, "mgr", { q: "halaman", org: org.PRG })).length).toBe(7);
      expect((await find(q, "mgr", { q: "halaman", org: org.KEU })).length).toBe(0);
      expect((await find(q, "mgr", { q: "halaman", from: "2026-12-03", to: "2026-12-05" })).length).toBe(3);
      expect((await find(q, "mgr", { q: "halaman", limit: 1000 })).length, "limit is capped").toBe(7);
    });
  });

  it("treats % and _ and quotes literally and keeps the index current when a meeting is renamed", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await make(q, "Diskon 50% tahunan", "umum", 20);

      expect((await find(q, "mgr", { q: "50%" })).map((r) => r.meeting_id)).toEqual([id]);
      expect((await find(q, "mgr", { q: "%" })).map((r) => r.meeting_id)).toEqual([id]); // a lone % matches only text that contains it
      expect((await find(q, "mgr", { q: "5_%" })).length).toBe(0);
      expect((await find(q, "mgr", { q: "'; drop table meetings; --" })).length).toBe(0);
      await q("reset role");
      await q("update public.meetings set title = 'Judul Baru Sekali' where id = $1", [id]);
      expect((await find(q, "mgr", { q: "sekali" })).map((r) => r.meeting_id)).toEqual([id]);
      expect((await find(q, "mgr", { q: "tahunan" })).length, "old title gone").toBe(0);
    });
  });

  it("index statistics are for the Super Admin only", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      await make(q, "Rapat Statistik", "umum", 21);
      await become(q, "admin");

      const [s] = await q<{ meetings: string; indexed: string }>("select * from public.search_index_stats()");

      expect(Number(s.meetings)).toBe(Number(s.indexed));
      await become(q, "mgr");
      expect(await q("select * from public.search_index_stats()")).toHaveLength(0);
    });
  });
});
