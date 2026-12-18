import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrasi 20270218000000: notulen rapat Rahasia hanya untuk yang hadir, pimpinan (juga yang lama), CEO, dan akses eksplisit. */
describe("akses notulen rapat rahasia", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "newleader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "hadir", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "absen", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "diberi", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
    ]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(who, Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
  };

  const create = (q: Query, cls: string) =>
    q<{ id: string }>(
      `select public.meeting_create(null, 'Rapat Akses', 'Tujuan', 'koordinasi', $1, $2::public.meeting_classification, 'luring', 'Ruang A', null,
              '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $3, $4, null, $5::uuid[], '[{"topic":"Pembukaan"}]') as id`,
      [org.PRG, cls, u.leader, u.notetaker, `{${u.hadir},${u.absen},${u.newleader}}`],
    ).then((r) => r[0].id);

  const body = JSON.stringify({ agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas" }], conclusion: "Kesimpulan rahasia", obstacles: "", recommendations: "", decisions: [] });

  /** Jumlah baris notulen yang terlihat oleh tiap pengguna. */
  const seen = async (q: Query, meeting: string) => {
    const out: Record<string, number> = {};

    for (const key of ["leader", "newleader", "notetaker", "hadir", "absen", "diberi", "mgr", "ceo"]) {
      await become(q, u[key]);
      out[key] = (await q("select 1 from public.meeting_minutes where meeting_id = $1", [meeting])).length;
    }
    return out;
  };

  it("rahasia: hanya yang hadir, pimpinan, CEO, dan akses eksplisit; pimpinan lama tetap", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "rahasia");

      // Notulis yang belum tercatat hadir belum dapat menulis maupun membaca.
      await q("reset role");
      await q("update public.meeting_participants set attendance_status = 'Hadir' where meeting_id = $1 and user_id = $2", [id, u.notetaker]);
      await q("update public.meeting_participants set attendance_confirmed_at = now() where meeting_id = $1 and user_id = $2 and attendance_status in ('Hadir', 'Online', 'Terlambat')", [id, u.notetaker]);
      await become(q, u.notetaker);
      await q("select public.minute_save_draft($1, $2, $3::jsonb)", [id, 0, body]);
      await q("reset role");
      await q("update public.meeting_participants set attendance_status = 'Hadir' where meeting_id = $1 and user_id = $2", [id, u.hadir]);
      await q("update public.meeting_participants set attendance_confirmed_at = now() where meeting_id = $1 and user_id = $2 and attendance_status in ('Hadir', 'Online', 'Terlambat')", [id, u.hadir]);
      await q("insert into public.meeting_access (meeting_id, user_id, granted_by) values ($1, $2, $3)", [id, u.diberi, u.mgr]);

      expect(await seen(q, id)).toEqual({ leader: 1, newleader: 0, notetaker: 1, hadir: 1, absen: 0, diberi: 1, mgr: 0, ceo: 1 });

      // Detail rapat tetap terlihat oleh undangan yang tidak hadir.
      await become(q, u.absen);
      expect(await q("select 1 from public.meetings where id = $1", [id])).toHaveLength(1);
      expect(await q("select 1 from public.minute_versions where meeting_id = $1", [id])).toHaveLength(0);
      // Rapatnya tetap muncul di daftar dan pencarian, tetapi isi notulennya tidak diindeks.
      expect(await q("select minute_text from public.meeting_search where meeting_id = $1", [id])).toEqual([{ minute_text: "" }]);

      // Lampiran: daftar dan tautan unduh mengikuti aturan yang sama (keduanya melewati RLS tabel).
      await q("reset role");
      const [file] = await q<{ id: string }>(
        "insert into public.attachments (kind, meeting_id, storage_path, file_name, mime_type, size_bytes, uploaded_by) values ('lampiran', $1, 'm/rapat-uji-rahasia/bahan.pdf', 'bahan.pdf', 'application/pdf', 10, $2) returning id",
        [id, u.notetaker],
      );
      await become(q, u.absen);
      expect(await q("select 1 from public.attachment_list('meeting', $1)", [id])).toHaveLength(0);
      expect(await q("select 1 from public.attachment_path($1)", [file.id])).toHaveLength(0);
      await become(q, u.hadir);
      expect(await q("select 1 from public.attachment_list('meeting', $1)", [id])).toHaveLength(1);
      expect(await q("select 1 from public.attachment_path($1)", [file.id])).toHaveLength(1);

      // Pimpinan diganti: yang lama tetap dapat membaca.
      await q("reset role");
      await q("update public.meetings set leader_id = $2 where id = $1", [id, u.newleader]);
      const after = await seen(q, id);

      expect(after.leader).toBe(1);
      expect(after.newleader).toBe(1);

      // Notulis yang tercatat tidak hadir kehilangan akses; yang kemudian tercatat hadir bisa membaca.
      await q("reset role");
      await q("update public.meeting_participants set attendance_status = 'Tidak hadir' where meeting_id = $1 and user_id = $2", [id, u.notetaker]);
      await q("update public.meeting_participants set attendance_confirmed_at = now() where meeting_id = $1 and user_id = $2 and attendance_status in ('Hadir', 'Online', 'Terlambat')", [id, u.notetaker]);
      expect((await seen(q, id)).notetaker).toBe(0);
      await q("reset role");
      await q("update public.meeting_participants set attendance_status = 'Hadir' where meeting_id = $1 and user_id = $2", [id, u.absen]);
      await q("update public.meeting_participants set attendance_confirmed_at = now() where meeting_id = $1 and user_id = $2 and attendance_status in ('Hadir', 'Online', 'Terlambat')", [id, u.absen]);
      expect((await seen(q, id)).absen).toBe(1);
    });
  });

  it("internal tidak berubah: undangan yang tidak hadir tetap membaca notulen", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, "internal");

      await q("reset role");
      await q("update public.meeting_participants set attendance_status = 'Hadir' where meeting_id = $1 and user_id = $2", [id, u.notetaker]);
      await q("update public.meeting_participants set attendance_confirmed_at = now() where meeting_id = $1 and user_id = $2 and attendance_status in ('Hadir', 'Online', 'Terlambat')", [id, u.notetaker]);
      await become(q, u.notetaker);
      await q("select public.minute_save_draft($1, $2, $3::jsonb)", [id, 0, body]);
      const out = await seen(q, id);

      expect(out.absen).toBe(1);
      expect(out.notetaker).toBe(1);
    });
  });
});
