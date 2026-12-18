import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrasi 20270220000000: siapa yang boleh menulis notulen, dan penggantian pimpinan rapat Rahasia yang tidak hadir. */
describe("penulis notulen", () => {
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
      { key: "notulis2", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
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

  const create = async (q: Query, cls: string) => {
    await become(q, "mgr");
    return (
      await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat Penulis', 'Tujuan', 'koordinasi', $1, $2::public.meeting_classification, 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $3, $4, null, $5::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, cls, u.leader, u.notetaker, `{${u.notulis2},${u.staff}}`],
      )
    )[0].id;
  };

  const attend = async (q: Query, meeting: string, who: string, status: string) => {
    await q("reset role");
    await q("update public.meeting_participants set attendance_status = $3, absence_note = 'alasan' where meeting_id = $1 and user_id = $2", [meeting, u[who], status]);
    // Migrasi 20270224000000: kehadiran yang diisi sendiri harus divalidasi penanggung jawab; di sini langsung disahkan.
    await q("update public.meeting_participants set attendance_confirmed_at = now() where meeting_id = $1 and user_id = $2 and attendance_status in ('Hadir', 'Online', 'Terlambat')", [meeting, u[who]]);
  };

  const can = async (q: Query, meeting: string) => {
    const out: Record<string, boolean> = {};
    for (const who of ["notetaker", "notulis2", "staff", "leader"]) {
      await become(q, who);
      out[who] = (await q<{ ok: boolean }>("select public.can_write_minute($1) as ok", [meeting]))[0].ok;
    }
    return out;
  };

  const body = JSON.stringify({ agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas" }], conclusion: "Selesai", obstacles: "", recommendations: "", decisions: [] });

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

  it("umum: notulis berjabatan yang hadir ikut menulis; internal hanya notulis yang ditunjuk", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const umum = await create(q, "umum");
      const internal = await create(q, "internal");

      expect(await can(q, umum)).toEqual({ notetaker: false, notulis2: false, staff: false, leader: false });
      for (const id of [umum, internal]) {
        await attend(q, id, "notetaker", "Hadir");
        await attend(q, id, "notulis2", "Hadir");
        await attend(q, id, "staff", "Hadir");
      }
      expect(await can(q, umum)).toEqual({ notetaker: true, notulis2: true, staff: false, leader: false });
      expect(await can(q, internal)).toEqual({ notetaker: true, notulis2: false, staff: false, leader: false });

      await become(q, "notulis2");
      await q("select public.minute_submit($1, 0, $2::jsonb)", [umum, body]);
      expect(await codeOf(q, () => q("select public.minute_save_draft($1, 0, $2::jsonb)", [internal, body]))).toBe("42501");
    });
  });

  it("notulis yang ditunjuk tetapi tercatat tidak hadir tidak dapat menulis", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "internal");

      await attend(q, id, "notetaker", "Tidak hadir");
      await become(q, "notetaker");
      expect(await codeOf(q, () => q("select public.minute_save_draft($1, 0, $2::jsonb)", [id, body]))).toBe("42501");
      expect((await q<{ ok: boolean }>("select public.attachment_can_add('meeting', $1) as ok", [id]))[0].ok).toBe(false);
    });
  });

  it("rahasia: pimpinan yang tidak hadir diganti dulu sebelum menyetujui", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "rahasia");

      await attend(q, id, "notetaker", "Hadir");
      await become(q, "notetaker");
      await q("select public.minute_submit($1, 0, $2::jsonb)", [id, body]);
      await attend(q, id, "leader", "Tidak hadir");

      const version = async () => {
        await q("reset role");
        return {
          meeting: (await q<{ v: number }>("select row_version as v from public.meetings where id = $1", [id]))[0].v,
          minute: (await q<{ v: number }>("select row_version as v from public.meeting_minutes where meeting_id = $1", [id]))[0].v,
        };
      };
      let v = await version();

      await become(q, "leader");
      expect(await codeOf(q, () => q("select public.minute_review($1, $2, 'approve', '')", [id, v.minute]))).toBe("55000");

      await become(q, "mgr");
      expect(await codeOf(q, () => q("select public.meeting_replace_absent_leader($1, $2, $3)", [id, v.meeting, u.staff]))).toBe("22023");
      await attend(q, id, "staff", "Hadir");
      v = await version();
      await become(q, "staff");
      expect(await codeOf(q, () => q("select public.meeting_replace_absent_leader($1, $2, $3)", [id, v.meeting, u.staff]))).toBe("42501");
      await become(q, "mgr");
      await q("select public.meeting_replace_absent_leader($1, $2, $3)", [id, v.meeting, u.staff]);

      v = await version();
      await become(q, "staff");
      await q("select public.minute_review($1, $2, 'approve', '')", [id, v.minute]);
      // Pimpinan lama tetap dapat membaca.
      await become(q, "leader");
      expect(await q("select 1 from public.meeting_minutes where meeting_id = $1", [id])).toHaveLength(1);
    });
  });
});
