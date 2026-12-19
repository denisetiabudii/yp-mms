import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migrasi 20270302000000 dan 20270303000000: aturan yang tadinya hanya dijaga tampilan kini juga dijaga database.
 * Pemilik keputusan: peserta, atau orang di lingkup unit rapat (rapat Rahasia: hanya peserta), dan bukan penyimpannya sendiri.
 */
describe("pemilik keputusan dan notulis CEO ditegakkan database", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let otherUnit: string;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    // Unit lain: di luar lingkup rapat Program (bukan induk dan bukan turunannya).
    otherUnit = (await t.admin<{ id: string }>("select id from public.org_nodes where kind = 'unit' and is_active and id <> coalesce((select parent_id from public.org_nodes where id = $1), $1) order by name limit 1", [org.PRG]))[0].id;
    u = await t.seedUsers([
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "peer", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "outsider", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "elsewhere", role: "staff", assignments: [[otherUnit, "Staff"]] },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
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
      return "";
    } catch (error) {
      await q("rollback to savepoint s");
      return (error as { code?: string }).code;
    }
  };

  /** Rapat Program; yang Rahasia melibatkan pembuatnya (manajer) sebagai peserta, sesuai aturan rapat Rahasia. */
  const create = async (q: Query, notetaker: string, classification = "internal") => {
    await become(q, "mgr");

    return (
      await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat Pemilik Keputusan', 'Tujuan', 'koordinasi', $1, $5::public.meeting_classification, 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $2, $3, null, $4::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, u.leader, u[notetaker], `{${u.peer},${u.mgr}}`, classification],
      )
    )[0].id;
  };

  const present = async (q: Query, meeting: string, who: string) => {
    await q("reset role");
    await q("update public.meeting_participants set attendance_status = 'Hadir', attendance_confirmed_at = now() where meeting_id = $1 and user_id = $2", [meeting, u[who]]);
  };

  const decision = (ownerId: string, id = "d1") => ({ id, text: "Keputusan uji", basis: "", needsAction: false, category: "", ownerId });
  const body = (decisions: unknown[]) => JSON.stringify({ agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas" }], conclusion: "Selesai", obstacles: "", recommendations: "", decisions });

  const save = (q: Query, meeting: string, version: number, decisions: unknown[]) => q<{ v: number }>("select public.minute_save_draft($1, $2, $3::jsonb) as v", [meeting, version, body(decisions)]);

  it("menerima peserta atau orang di lingkup unit sebagai pemilik, menolak diri sendiri dan orang di luar lingkup", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "notetaker");

      await present(q, id, "notetaker");
      await become(q, "notetaker");

      expect(await codeOf(q, () => save(q, id, 0, [decision(u.notetaker)]))).toBe("22023"); // diri sendiri
      expect(await codeOf(q, () => save(q, id, 0, [decision(u.elsewhere)]))).toBe("22023"); // unit lain
      expect(await codeOf(q, () => save(q, id, 0, [decision(u.peer)]))).toBe(""); // peserta
      expect(await codeOf(q, () => save(q, id, 1, [decision(u.outsider)]))).toBe(""); // satu unit, bukan peserta
      expect(await codeOf(q, () => save(q, id, 2, [decision(u.ceo)]))).toBe(""); // tingkat atas (grup)
    });
  });

  it("rapat Rahasia: hanya peserta yang boleh menjadi pemilik, walau satu unit", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "notetaker", "rahasia");

      await present(q, id, "notetaker");
      await become(q, "notetaker");

      expect(await codeOf(q, () => save(q, id, 0, [decision(u.outsider)]))).toBe("22023");
      expect(await codeOf(q, () => save(q, id, 0, [decision(u.peer)]))).toBe("");
    });
  });

  it("pesan galat menjelaskan sebabnya", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "notetaker");

      await present(q, id, "notetaker");
      await become(q, "notetaker");
      await q("savepoint s");
      await expect(save(q, id, 0, [decision(u.notetaker)])).rejects.toThrow(/tidak boleh diri sendiri/);
      await q("rollback to savepoint s");
      await q("savepoint s");
      await expect(save(q, id, 0, [decision(u.elsewhere)])).rejects.toThrow(/peserta rapat ini atau orang di lingkup unit/);
      await q("rollback to savepoint s");
    });
  });

  it("pemilik yang sudah tercatat tidak menghalangi penyimpanan ulang, walau ia kemudian di luar yang diizinkan", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "notetaker", "rahasia");

      await present(q, id, "notetaker");
      await become(q, "notetaker");

      const version = (await save(q, id, 0, [decision(u.peer)]))[0].v;

      await q("reset role");
      await q("delete from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, u.peer]);
      await become(q, "notetaker");

      // Isi lain berubah, pemilik tetap: diterima.
      expect(await codeOf(q, () => save(q, id, version, [{ ...decision(u.peer), text: "Keputusan uji (diperbaiki)" }]))).toBe("");
      // Keputusan baru dengan pemilik yang bukan peserta pada rapat Rahasia: ditolak.
      expect(await codeOf(q, () => save(q, id, version + 1, [decision(u.peer), decision(u.peer, "d2")]))).toBe("22023");
    });
  });

  it("keputusan tanpa pemilik tetap diterima", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "notetaker");

      await present(q, id, "notetaker");
      await become(q, "notetaker");
      expect(await codeOf(q, () => save(q, id, 0, [decision("")]))).toBe("");
    });
  });

  it("CEO tidak dapat menjadi notulis lewat buat rapat maupun ubah langsung; notulis biasa tetap bisa", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      expect(await codeOf(q, () => create(q, "ceo"))).toBe("22023");
      expect(await codeOf(q, () => create(q, "notetaker"))).toBe("");

      const id = await create(q, "notetaker");

      await q("reset role");
      expect(await codeOf(q, () => q("update public.meetings set notetaker_id = $2 where id = $1", [id, u.ceo]))).toBe("22023");
      // Tidak ada perubahan notulis: pemicu tidak mengganggu pembaruan lain.
      expect(await codeOf(q, () => q("update public.meetings set purpose = 'Tujuan baru' where id = $1", [id]))).toBe("");
    });
  });

  describe("daftar kandidat pemilik keputusan (minute_owner_candidates)", () => {
    const candidates = async (q: Query, meeting: string) => (await q<{ full_name: string; is_participant: boolean }>("select * from public.minute_owner_candidates($1)", [meeting])).map((r) => `${r.full_name}${r.is_participant ? "*" : ""}`);

    it("memuat peserta dan orang di lingkup unit, tidak memuat unit lain; Rahasia hanya peserta", async () => {
      await t.as({ id: u.mgr }, async (q) => {
        const internal = await create(q, "notetaker");
        const secret = await create(q, "notetaker", "rahasia");

        await q("reset role");

        const names = await q<{ id: string; full_name: string }>("select id, full_name from public.profiles where id = any ($1::uuid[])", [`{${Object.values(u).join(",")}}`]);

        await become(q, "notetaker");
        const nameOf = (key: string) => names.find((n) => n.id === u[key])!.full_name;
        const open = await candidates(q, internal);

        expect(open).toContain(`${nameOf("peer")}*`); // peserta
        expect(open).toContain(nameOf("outsider")); // satu unit, bukan peserta
        expect(open).not.toContain(nameOf("elsewhere")); // unit lain
        expect(open).not.toContain(nameOf("elsewhere") + "*");

        const closed = await candidates(q, secret);

        expect(closed).toContain(`${nameOf("peer")}*`);
        expect(closed).not.toContain(nameOf("outsider")); // Rahasia: hanya peserta
      });
    });

    it("hanya untuk yang boleh melihat rapatnya; orang unit lain ditolak seperti rapat yang tidak ada", async () => {
      await t.as({ id: u.mgr }, async (q) => {
        const id = await create(q, "notetaker");

        await become(q, "elsewhere");
        expect(await codeOf(q, () => q("select * from public.minute_owner_candidates($1)", [id]))).toBe("P0002");
        await q("reset role");
        await q("savepoint s");
        await q("set local role anon");
        expect(await codeOf(q, () => q("select * from public.minute_owner_candidates($1)", [id]))).toBe("42501");
      });
    });
  });
});
