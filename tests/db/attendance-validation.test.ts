import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrasi 20270224000000: kehadiran yang diisi sendiri baru dihitung setelah divalidasi penanggung jawab. */
describe("validasi kehadiran", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "peserta", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "lain", role: "staff", assignments: [[org.PRG, "Staff"]] },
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

  const codeOf = async (q: Query, run: () => Promise<unknown>) => {
    await q("savepoint s");
    try {
      await run();
      await q("release savepoint s");
      return "ok";
    } catch (error) {
      await q("rollback to savepoint s");
      return (error as { code?: string }).code;
    }
  };

  const create = async (q: Query) => {
    await become(q, "mgr");

    return (
      await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat Validasi', 'Tujuan', 'koordinasi', $1, 'rahasia', 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $2, $3, null, $4::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, u.leader, u.notetaker, `{${u.peserta},${u.lain}}`],
      )
    )[0].id;
  };

  const body = JSON.stringify({ agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas" }], conclusion: "Selesai", obstacles: "", recommendations: "", decisions: [] });
  const state = async (q: Query, id: string, who: string) => {
    await q("reset role");

    return (await q<{ s: string; c: boolean }>("select attendance_status as s, attendance_confirmed_at is not null as c from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, u[who]]))[0];
  };
  const reads = async (q: Query, id: string, who: string) => {
    await become(q, who);

    return (await q("select 1 from public.meeting_minutes where meeting_id = $1", [id])).length;
  };

  it("mengisi sendiri tidak langsung dihitung; penanggung jawab memvalidasi satu per satu atau sekaligus", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      // Penanggung jawab mengisi kehadiran notulis: otomatis sah, sehingga notulis dapat menulis.
      await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.notetaker]);
      expect(await state(q, id, "notetaker")).toEqual({ s: "Hadir", c: true });
      await become(q, "notetaker");
      await q("select public.minute_save_draft($1, 0, $2::jsonb)", [id, body]);

      // Peserta mengisi sendiri: belum sah, notulen Rahasia tetap tertutup.
      await become(q, "peserta");
      await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.peserta]);
      expect(await state(q, id, "peserta")).toEqual({ s: "Hadir", c: false });
      expect(await reads(q, id, "peserta")).toBe(0);

      // Bukan penanggung jawab: tidak dapat memvalidasi, termasuk dirinya sendiri.
      for (const who of ["peserta", "notetaker", "leader"]) {
        await become(q, who);
        expect(await codeOf(q, () => q("select public.meeting_confirm_attendance($1, $2)", [id, u.peserta])), who).toBe("42501");
      }

      await become(q, "mgr");
      expect((await q<{ n: number }>("select public.meeting_confirm_attendance($1, $2) as n", [id, u.peserta]))[0].n).toBe(1);
      expect(await reads(q, id, "peserta")).toBe(1);

      // Tidak ada yang menunggu lagi.
      await become(q, "mgr");
      expect(await codeOf(q, () => q("select public.meeting_confirm_attendance($1)", [id]))).toBe("P0002");

      // Mengubah status membatalkan validasi.
      await become(q, "peserta");
      await q("select public.meeting_set_attendance($1, $2, 'Online')", [id, u.peserta]);
      expect(await state(q, id, "peserta")).toEqual({ s: "Online", c: false });
      await become(q, "lain");
      await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.lain]);
      await become(q, "mgr");
      expect((await q<{ n: number }>("select public.meeting_confirm_attendance($1) as n", [id]))[0].n).toBe(2);
    });
  });

  it("izin, sakit, dan tidak hadir tidak memerlukan validasi dan tidak pernah dihitung hadir", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      await become(q, "peserta");
      await q("select public.meeting_set_attendance($1, $2, 'Izin', 'ada keperluan')", [id, u.peserta]);
      expect(await state(q, id, "peserta")).toEqual({ s: "Izin", c: false });
      expect(await reads(q, id, "peserta")).toBe(0);
    });
  });
});
