import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrasi 20270228000000: rapat terkunci tidak dapat diubah apa pun oleh siapa pun, termasuk penanggung jawab utama. */
describe("rapat terkunci", () => {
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

  const codeOf = async (q: Query, run: () => Promise<unknown>) => {
    await q("savepoint s");
    try {
      await run();
      await q("release savepoint s");
      return "ok";
    } catch (error) {
      await q("rollback to savepoint s");
      return (error as { code?: string }).code ?? "?";
    }
  };

  const body = JSON.stringify({ agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas" }], conclusion: "Selesai", obstacles: "", recommendations: "", decisions: [] });
  const ver = async (q: Query, id: string) => {
    await q("reset role");

    return (await q<{ v: number }>("select row_version as v from public.meetings where id = $1", [id]))[0].v;
  };

  /** Rapat yang sudah selesai dengan notulen disetujui; `ready=false` berhenti sebelum dimulai. */
  const create = async (q: Query, ready = true) => {
    await become(q, "mgr");

    const id = (
      await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat Kunci', 'Tujuan', 'koordinasi', $1, 'internal', 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $2, $3, null, $4::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, u.leader, u.notetaker, `{${u.staff}}`],
      )
    )[0].id;

    await q("select public.meeting_add_manager($1, $2)", [id, u.mgr2]);
    if (!ready) return id;

    await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.notetaker]);
    await q("select public.meeting_advance($1, $2, 'berlangsung')", [id, await ver(q, id)]);
    await become(q, "mgr");
    await q("select public.meeting_advance($1, $2, 'selesai')", [id, await ver(q, id)]);
    await become(q, "notetaker");
    await q("select public.minute_submit($1, 0, $2::jsonb)", [id, body]);
    await q("reset role");

    const minuteVersion = (await q<{ v: number }>("select row_version as v from public.meeting_minutes where meeting_id = $1", [id]))[0].v;

    await become(q, "leader");
    await q("select public.minute_review($1, $2, 'approve', '')", [id, minuteVersion]);

    return id;
  };

  it("hanya penanggung jawab utama yang dapat mengunci, dan hanya setelah rapat final", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const early = await create(q, false);

      await become(q, "mgr");
      expect(await codeOf(q, async () => q("select public.meeting_lock($1, $2)", [early, await ver(q, early)]))).toBe("55000");

      const id = await create(q);

      // Penanggung jawab biasa, pimpinan, notulis, dan peserta tidak dapat mengunci.
      for (const who of ["mgr2", "leader", "notetaker", "staff"]) {
        const v = await ver(q, id);

        await become(q, who);
        expect(await codeOf(q, () => q("select public.meeting_lock($1, $2)", [id, v])), who).toBe("42501");
      }

      await become(q, "mgr2");
      expect((await q<{ lockable: boolean }>("select lockable from public.meeting_lock_info($1)", [id]))[0].lockable).toBe(false);
      await become(q, "mgr");
      expect((await q<{ lockable: boolean }>("select lockable from public.meeting_lock_info($1)", [id]))[0].lockable).toBe(true);
      await q("select public.meeting_lock($1, $2)", [id, await ver(q, id)]);

      const info = (await q<{ locked: boolean; locked_by_name: string | null; auto_locked: boolean }>("select locked, locked_by_name, auto_locked from public.meeting_lock_info($1)", [id]))[0];

      expect(info.locked).toBe(true);
      expect(info.auto_locked).toBe(false);
      expect(await codeOf(q, async () => q("select public.meeting_lock($1, $2)", [id, await ver(q, id)]))).toBe("55000"); // sudah terkunci
    });
  });

  it("setelah terkunci, tidak ada yang dapat mengubah apa pun, termasuk penanggung jawab utama dan pemilik database", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      await become(q, "mgr");
      await q("select public.meeting_lock($1, $2)", [id, await ver(q, id)]);

      // Lewat fungsi aplikasi.
      const calls: [string, string, unknown[]][] = [
        ["mgr", "select public.meeting_set_notetaker($1, (select row_version from public.meetings where id = $1), $2)", [id, u.staff]],
        ["mgr", "select public.meeting_set_attendance($1, $2, 'Online')", [id, u.staff]],
        ["staff", "select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.staff]],
        ["mgr", "select public.meeting_grant_access($1, $2, null)", [id, u.staff]],
        ["mgr", "select public.meeting_add_manager($1, $2)", [id, u.staff]],
        ["mgr", "select public.minute_amend($1, (select row_version from public.meeting_minutes where meeting_id = $1), 'alasan')", [id]],
        ["notetaker", "select public.minute_save_draft($1, 0, $2::jsonb)", [id, body]],
      ];

      for (const [who, sql, params] of calls) {
        await become(q, who);
        expect(await codeOf(q, () => q(sql, params)), sql.slice(0, 60)).not.toBe("ok");
      }

      // Lewat tabel langsung sebagai pemilik database: pemicu tetap menolak.
      await q("reset role");
      for (const sql of [
        "update public.meetings set title = 'diubah' where id = $1",
        "update public.meetings set locked_at = null where id = $1",
        "delete from public.meetings where id = $1",
        "update public.meeting_minutes set status = 'draft' where meeting_id = $1",
        "update public.meeting_participants set attendance_status = 'Izin', absence_note = 'x' where meeting_id = $1",
        "delete from public.meeting_agendas where meeting_id = $1",
        "insert into public.meeting_access (meeting_id, user_id, granted_by) select $1, id, id from public.profiles limit 1",
      ]) {
        expect(await codeOf(q, () => q(sql, [id])), sql.slice(0, 60)).toBe("55000");
      }

      expect(await codeOf(q, () => q("insert into public.attachments (kind, meeting_id, storage_path, file_name, mime_type, size_bytes, uploaded_by) values ('lampiran', $1, 'm/rapat-kunci/bahan.pdf', 'bahan.pdf', 'application/pdf', 10, $2)", [id, u.mgr]))).toBe("55000");

      // Penanggung jawab tidak lagi dapat menambah lampiran lewat aplikasi, dan layar tahu siapa yang boleh mengatur kehadiran: tidak ada.
      await become(q, "mgr");
      expect((await q<{ ok: boolean }>("select public.attachment_can_add('meeting', $1) as ok", [id]))[0].ok).toBe(false);
      expect(await q("select user_id from public.attendance_editable($1)", [id])).toEqual([]);

      // Membaca tidak terpengaruh, dan tindak lanjut tetap berjalan.
      expect(await q("select 1 from public.meetings where id = $1", [id])).toHaveLength(1);
      expect(
        await codeOf(q, () =>
          q("select public.action_create(null, 'Tindak lanjut setelah kunci', $1, null, $2, '{}'::uuid[], '2027-01-15T16:00:00+07:00'::timestamptz, 'normal', 'Hasil', $3)", [id, u.leader, u.mgr]),
        ),
      ).toBe("ok");
    });
  });

  it("kunci otomatis (opsional) mengikuti pengaturan hari setelah notulen disetujui", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      await q("reset role");
      expect((await q<{ locked: boolean }>("select public.meeting_locked($1) as locked", [id]))[0].locked).toBe(false);

      await q("insert into public.app_settings (key, value, description) values ('meeting_auto_lock_days', '1'::jsonb, 'uji')");
      expect((await q<{ locked: boolean }>("select public.meeting_locked($1) as locked", [id]))[0].locked).toBe(false); // baru disetujui

      await q("update public.meeting_minutes set approved_at = now() - interval '2 days' where meeting_id = $1", [id]);
      expect((await q<{ locked: boolean }>("select public.meeting_locked($1) as locked", [id]))[0].locked).toBe(true);
      expect(await codeOf(q, () => q("update public.meetings set title = 'diubah' where id = $1", [id]))).toBe("55000");

      await become(q, "mgr");

      const info = (await q<{ locked: boolean; auto_locked: boolean; lockable: boolean }>("select locked, auto_locked, lockable from public.meeting_lock_info($1)", [id]))[0];

      expect(info).toMatchObject({ locked: true, auto_locked: true, lockable: false });
    });
  });

  it("my_meeting_roles memberi peran tertinggi pengguna pada tiap rapat", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q, false);
      const roleOf = async (who: string) => {
        await become(q, who);

        return (await q<{ role: string }>("select role from public.my_meeting_roles(array[$1]::uuid[])", [id]))[0]?.role;
      };

      expect(await roleOf("mgr")).toBe("utama");
      expect(await roleOf("mgr2")).toBe("pj");
      expect(await roleOf("notetaker")).toBe("notulis");
      expect(await roleOf("leader")).toBe("pimpinan");
      expect(await roleOf("staff")).toBe("peserta");
    });
  });
});
