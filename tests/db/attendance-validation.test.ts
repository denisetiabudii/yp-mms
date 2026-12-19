import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migrasi 20270224000000 (validasi) dan 20270227000000 (kewenangan tiga tingkat):
 *  - penanggung jawab utama: semua status, termasuk penanggung jawab lain dan moderator;
 *  - penanggung jawab biasa dan moderator: peserta yang bukan penanggung jawab atau moderator;
 *  - selain itu hanya kehadiran sendiri, satu kali, lalu terkunci dan menunggu validasi.
 */
describe("kehadiran: tiga tingkat kewenangan", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "mgr2", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "mod", role: "staff", assignments: [[org.PRG, "Staff"]] },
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

  /** Rapat Rahasia: mgr = penanggung jawab utama (pembuat), mgr2 = penanggung jawab biasa, mod = moderator. */
  const create = async (q: Query) => {
    await become(q, "mgr");

    const id = (
      await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat Kehadiran', 'Tujuan', 'koordinasi', $1, 'rahasia', 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $2, $3, $4, $5::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, u.leader, u.notetaker, u.mod, `{${u.peserta},${u.lain},${u.mgr2}}`],
      )
    )[0].id;

    await q("select public.meeting_add_manager($1, $2)", [id, u.mgr2]);

    return id;
  };

  const body = JSON.stringify({ agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas" }], conclusion: "Selesai", obstacles: "", recommendations: "", decisions: [] });
  const state = async (q: Query, id: string, who: string) => {
    await q("reset role");

    return (await q<{ s: string; c: boolean }>("select attendance_status as s, attendance_confirmed_at is not null as c from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, u[who]]))[0];
  };
  const set = (q: Query, id: string, target: string, status: string, note?: string) =>
    note === undefined ? q("select public.meeting_set_attendance($1, $2, $3)", [id, u[target], status]) : q("select public.meeting_set_attendance($1, $2, $3, $4)", [id, u[target], status, note]);
  const roster = async (q: Query, id: string, change: Record<string, string>) => {
    await q("reset role");

    const meeting = (await q<{ v: number }>("select row_version as v from public.meetings where id = $1", [id]))[0].v;
    const rows = (await q<{ user_id: string; attendance_status: string }>("select user_id, attendance_status from public.meeting_participants where meeting_id = $1", [id])).map((r) => ({
      user_id: r.user_id,
      attendance_status: change[r.user_id] ?? r.attendance_status,
    }));

    return { meeting, rows: JSON.stringify(rows) };
  };

  it("penanggung jawab biasa dan moderator berwenang atas peserta tetapi perubahannya menunggu persetujuan (YP003); tidak atas penanggung jawab atau moderator", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      for (const who of ["mgr2", "mod"]) {
        // Berwenang atas peserta, tetapi tidak langsung: perlu persetujuan penanggung jawab utama (diuji di meeting-change-approval.test.ts).
        for (const target of ["peserta", "notetaker"]) {
          await become(q, who);
          expect(await codeOf(q, () => set(q, id, target, "Hadir")), `${who} -> ${target}`).toBe("YP003");
        }

        // Tidak berwenang atas penanggung jawab utama, penanggung jawab lain, atau moderator.
        for (const target of ["mgr", "mgr2", "mod"].filter((x) => x !== who)) {
          await become(q, who);
          expect(await codeOf(q, () => set(q, id, target, "Hadir")), `${who} -> ${target}`).toBe("42501");
        }
      }

      // Penanggung jawab utama mencatatnya langsung dan sah; notulis yang disahkan dapat menulis.
      await become(q, "mgr");
      await set(q, id, "notetaker", "Online");
      expect(await state(q, id, "notetaker")).toEqual({ s: "Online", c: true });
      await become(q, "notetaker");
      await q("select public.minute_save_draft($1, 0, $2::jsonb)", [id, body]);
    });
  });

  it("penanggung jawab utama mengubah status siapa pun kapan pun, dan hasilnya sah", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      for (const target of ["mgr2", "mod", "peserta", "leader"]) {
        await become(q, "mgr");
        await set(q, id, target, "Hadir");
        expect(await state(q, id, target), target).toEqual({ s: "Hadir", c: true });
      }

      await become(q, "mgr");
      await set(q, id, "mod", "Tidak hadir", "koreksi");
      expect(await state(q, id, "mod")).toEqual({ s: "Tidak hadir", c: false });
    });
  });

  it("notulis, pimpinan, dan peserta hanya mengisi kehadirannya sendiri satu kali; tidak boleh atas orang lain", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      for (const [who, target] of [["notetaker", "peserta"], ["leader", "peserta"], ["peserta", "lain"], ["lain", "mgr"], ["peserta", "mod"]] as const) {
        await become(q, who);
        expect(await codeOf(q, () => set(q, id, target, "Hadir")), `${who} -> ${target}`).toBe("42501");
      }

      await become(q, "lain");
      await set(q, id, "lain", "Hadir");
      expect(await state(q, id, "lain")).toEqual({ s: "Hadir", c: false });
      await become(q, "lain");
      expect(await codeOf(q, () => set(q, id, "lain", "Izin", "ada keperluan"))).toBe("42501");
      expect(await codeOf(q, () => set(q, id, "lain", "Belum konfirmasi"))).toBe("42501");
    });
  });

  it("validasi: penanggung jawab biasa dan moderator hanya untuk peserta; penanggung jawab lain dan moderator hanya oleh yang utama", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      for (const who of ["lain", "mgr2", "mod"]) {
        await become(q, who);
        await set(q, id, who, "Hadir");
        expect(await state(q, id, who), who).toEqual({ s: "Hadir", c: false });
      }

      // Penanggung jawab biasa dan moderator tidak memvalidasi langsung (YP003: menunggu persetujuan); peserta biasa tidak berwenang (42501).
      for (const [who, target, code] of [["mgr2", "mgr2", "YP003"], ["mod", "mgr2", "YP003"], ["mgr2", "mod", "YP003"], ["mod", "lain", "YP003"], ["lain", "lain", "42501"]] as const) {
        await become(q, who);
        expect(await codeOf(q, () => q("select public.meeting_confirm_attendance($1, $2)", [id, u[target]])), `${who} -> ${target}`).toBe(code);
      }

      // Penanggung jawab utama memvalidasi semuanya.
      await become(q, "mgr");
      expect((await q<{ n: number }>("select public.meeting_confirm_attendance($1) as n", [id]))[0].n).toBe(3);
      expect(await state(q, id, "mgr2")).toEqual({ s: "Hadir", c: true });
    });
  });

  it("daftar peserta: kewenangan per baris sama dengan di atas", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      // Penanggung jawab biasa: peserta berwenang tetapi menunggu persetujuan (YP003); moderator tidak berwenang (42501).
      const ok = await roster(q, id, { [u.peserta]: "Hadir" });

      await become(q, "mgr2");
      expect(await codeOf(q, () => q("select public.meeting_save_roster($1, $2, $3::jsonb)", [id, ok.meeting, ok.rows]))).toBe("YP003");
      expect(await state(q, id, "peserta")).toEqual({ s: "Belum konfirmasi", c: false });

      const no = await roster(q, id, { [u.mod]: "Hadir" });

      await become(q, "mgr2");
      expect(await codeOf(q, () => q("select public.meeting_save_roster($1, $2, $3::jsonb)", [id, no.meeting, no.rows]))).toBe("42501");

      // Notulis dan pimpinan: tidak boleh sama sekali atas orang lain.
      for (const who of ["notetaker", "leader"]) {
        const r = await roster(q, id, { [u.lain]: "Hadir" });

        await become(q, who);
        expect(await codeOf(q, () => q("select public.meeting_save_roster($1, $2, $3::jsonb)", [id, r.meeting, r.rows])), who).toBe("42501");
      }

      // Penanggung jawab utama: boleh semuanya.
      const all = await roster(q, id, { [u.mod]: "Hadir", [u.mgr2]: "Online" });

      await become(q, "mgr");
      await q("select public.meeting_save_roster($1, $2, $3::jsonb)", [id, all.meeting, all.rows]);
      expect(await state(q, id, "mod")).toEqual({ s: "Hadir", c: true });
    });
  });

  it("attendance_editable memberi tahu layar siapa yang boleh diurus pemanggil", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);
      const editable = async (who: string) => {
        await become(q, who);

        return (await q<{ user_id: string }>("select user_id from public.attendance_editable($1)", [id])).map((r) => r.user_id).sort();
      };
      // Pembuat rapat belum tentu tercatat sebagai peserta, jadi barisnya tidak ada.
      const everyone = [u.mgr2, u.mod, u.leader, u.notetaker, u.peserta, u.lain].sort();
      const plain = [u.leader, u.notetaker, u.peserta, u.lain].sort();

      expect(await editable("mgr")).toEqual(everyone);
      expect(await editable("mgr2")).toEqual(plain);
      expect(await editable("mod")).toEqual(plain);
      expect(await editable("peserta")).toEqual([]);
    });
  });
});
