import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrasi 20270302000000: aturan yang tadinya hanya dijaga tampilan kini juga dijaga database. */
describe("pemilik keputusan dan notulis CEO ditegakkan database", () => {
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
      { key: "peer", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "outsider", role: "staff", assignments: [[org.PRG, "Staff"]] },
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

  const create = async (q: Query, notetaker: string) => {
    await become(q, "mgr");

    return (
      await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat Pemilik Keputusan', 'Tujuan', 'koordinasi', $1, 'internal', 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $2, $3, null, $4::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, u.leader, u[notetaker], `{${u.peer}}`],
      )
    )[0].id;
  };

  const present = async (q: Query, meeting: string, who: string) => {
    await q("reset role");
    await q("update public.meeting_participants set attendance_status = 'Hadir', attendance_confirmed_at = now() where meeting_id = $1 and user_id = $2", [meeting, u[who]]);
  };

  const decision = (ownerId: string, id = "d1") => ({ id, text: "Keputusan uji", basis: "", needsAction: false, category: "", ownerId });
  const body = (decisions: unknown[]) => JSON.stringify({ agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas" }], conclusion: "Selesai", obstacles: "", recommendations: "", decisions });

  it("menerima peserta lain sebagai pemilik keputusan, menolak diri sendiri dan orang yang bukan peserta", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "notetaker");

      await present(q, id, "notetaker");
      await become(q, "notetaker");

      expect(await codeOf(q, () => q("select public.minute_save_draft($1, 0, $2::jsonb)", [id, body([decision(u.notetaker)])]))).toBe("22023");
      expect(await codeOf(q, () => q("select public.minute_save_draft($1, 0, $2::jsonb)", [id, body([decision(u.outsider)])]))).toBe("22023");
      expect(await codeOf(q, () => q("select public.minute_save_draft($1, 0, $2::jsonb)", [id, body([decision(u.peer)])]))).toBe("");
    });
  });

  it("pesan galat menjelaskan sebabnya", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "notetaker");

      await present(q, id, "notetaker");
      await become(q, "notetaker");
      await q("savepoint s");
      await expect(q("select public.minute_save_draft($1, 0, $2::jsonb)", [id, body([decision(u.notetaker)])])).rejects.toThrow(/tidak boleh diri sendiri/);
      await q("rollback to savepoint s");
      await q("savepoint s");
      await expect(q("select public.minute_save_draft($1, 0, $2::jsonb)", [id, body([decision(u.outsider)])])).rejects.toThrow(/harus peserta rapat/);
      await q("rollback to savepoint s");
    });
  });

  it("pemilik yang sudah tercatat tidak menghalangi penyimpanan ulang, walau ia kemudian bukan peserta lagi", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "notetaker");

      await present(q, id, "notetaker");
      await become(q, "notetaker");

      const version = (await q<{ v: number }>("select public.minute_save_draft($1, 0, $2::jsonb) as v", [id, body([decision(u.peer)])]))[0].v;

      await q("reset role");
      await q("delete from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, u.peer]);
      await become(q, "notetaker");

      // Isi lain berubah, pemilik tetap: diterima.
      const again = body([{ ...decision(u.peer), text: "Keputusan uji (diperbaiki)" }]);

      expect(await codeOf(q, () => q("select public.minute_save_draft($1, $2, $3::jsonb)", [id, version, again]))).toBe("");
      // Keputusan baru dengan pemilik yang bukan peserta: ditolak.
      expect(await codeOf(q, () => q("select public.minute_save_draft($1, $2, $3::jsonb)", [id, version + 1, body([decision(u.peer), decision(u.peer, "d2")])]))).toBe("22023");
    });
  });

  it("keputusan tanpa pemilik tetap diterima", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "notetaker");

      await present(q, id, "notetaker");
      await become(q, "notetaker");
      expect(await codeOf(q, () => q("select public.minute_save_draft($1, 0, $2::jsonb)", [id, body([decision("")])]))).toBe("");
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
});
