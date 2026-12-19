import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrasi 20270301000000: perubahan penanggung jawab biasa dan moderator menunggu persetujuan penanggung jawab utama. */
describe("persetujuan penanggung jawab utama", () => {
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
      return (error as { code?: string }).code ?? "?";
    }
  };

  const create = async (q: Query) => {
    await become(q, "mgr");

    const id = (
      await q<{ id: string }>(
        `select public.meeting_create(null, 'Rapat Persetujuan', 'Tujuan', 'koordinasi', $1, 'internal', 'luring', 'Ruang A', null,
                '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $2, $3, $4, $5::uuid[], '[{"topic":"Pembukaan"}]') as id`,
        [org.PRG, u.leader, u.notetaker, u.mod, `{${u.peserta},${u.lain},${u.mgr2}}`],
      )
    )[0].id;

    await q("select public.meeting_add_manager($1, $2)", [id, u.mgr2]);

    return id;
  };

  const ask = (q: Query, id: string, action: string, args: Record<string, unknown>) =>
    q<{ r: string }>("select public.meeting_change_request($1, $2, $3::jsonb) as r", [id, action, JSON.stringify(args)]).then((r) => r[0].r);
  const decide = (q: Query, request: string, approve: boolean, note: string | null = null) =>
    q<{ r: string }>("select public.meeting_change_decide($1, $2, $3) as r", [request, approve, note]).then((r) => r[0].r);
  const statusOf = async (q: Query, request: string) => {
    await q("reset role");

    return (await q<{ status: string }>("select status from public.meeting_change_requests where id = $1", [request]))[0].status;
  };
  const attendance = async (q: Query, id: string, who: string) => {
    await q("reset role");

    return (await q<{ s: string; c: boolean }>("select attendance_status as s, attendance_confirmed_at is not null as c from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, u[who]]))[0];
  };

  it("penanggung jawab biasa dan moderator ditolak dengan YP003; penanggung jawab utama dan pengisian sendiri tidak terikat", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      for (const who of ["mgr2", "mod"]) {
        await become(q, who);
        expect(await codeOf(q, () => q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.peserta])), who).toBe("YP003");
      }

      // Pengisian sendiri tidak terikat persetujuan, dan penanggung jawab utama langsung.
      await become(q, "mgr2");
      await q("select public.meeting_set_attendance($1, $2, 'Online')", [id, u.mgr2]);
      await become(q, "mgr");
      await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.peserta]);
      expect(await attendance(q, id, "peserta")).toEqual({ s: "Hadir", c: true });

      // Fungsi lain yang dijaga.
      await become(q, "mgr2");
      expect(await codeOf(q, () => q("select public.meeting_set_notetaker($1, (select row_version from public.meetings where id = $1), $2)", [id, u.lain]))).toBe("YP003");
      expect(await codeOf(q, () => q("select public.meeting_grant_access($1, $2, null)", [id, u.lain]))).toBe("YP003");
      expect(await codeOf(q, () => q("select public.meeting_advance($1, (select row_version from public.meetings where id = $1), 'berlangsung')", [id]))).toBe("YP003");
      expect(await codeOf(q, () => q("select public.meeting_set_scope_nodes($1, '{}')", [id]))).toBe("YP003");
    });
  });

  it("permintaan disetujui: dijalankan sekali atas nama penyetuju, dengan pengaju dan penyetuju di Audit Log", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      await become(q, "mgr2");

      const request = await ask(q, id, "atur_kehadiran", { user: u.peserta, status: "Hadir" });

      expect(await statusOf(q, request)).toBe("menunggu");
      await become(q, "mgr2");
      expect(await codeOf(q, () => decide(q, request, true))).toBe("42501"); // pengaju bukan penyetuju

      await become(q, "mgr");
      expect((await q<{ summary: string; can_decide: boolean }>("select summary, can_decide from public.meeting_change_list($1)", [id]))[0]).toMatchObject({ can_decide: true });
      expect(await decide(q, request, true)).toBe("dilaksanakan");
      expect(await attendance(q, id, "peserta")).toEqual({ s: "Hadir", c: true });
      expect(await statusOf(q, request)).toBe("dilaksanakan");
      expect((await q<{ n: number }>("select count(*)::int as n from public.audit_logs where summary like '%Pengaju: %Penyetuju: %'"))[0].n).toBeGreaterThan(0);

      // Sudah diputuskan: tidak dapat diputuskan lagi.
      await become(q, "mgr");
      expect(await codeOf(q, () => decide(q, request, true))).toBe("55000");
    });
  });

  it("satu permintaan aktif per hal yang sama: yang baru menggantikan yang lama, dan yang dijalankan hanya yang terbaru", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      await become(q, "mgr2");

      const first = await ask(q, id, "atur_kehadiran", { user: u.peserta, status: "Izin", note: "ada keperluan" });
      const second = await ask(q, id, "atur_kehadiran", { user: u.peserta, status: "Online" });
      const other = await ask(q, id, "atur_kehadiran", { user: u.lain, status: "Hadir" }); // hal lain: tidak saling menggantikan

      expect(await statusOf(q, first)).toBe("digantikan");
      expect(await statusOf(q, second)).toBe("menunggu");
      expect(await statusOf(q, other)).toBe("menunggu");

      await become(q, "mgr");
      expect((await q<{ n: number }>("select count(*)::int as n from public.meeting_change_list($1) where status = 'menunggu'", [id]))[0].n).toBe(2);
      expect(await codeOf(q, () => decide(q, first, true))).toBe("55000"); // yang digantikan tidak berlaku
      await decide(q, second, true);
      expect(await attendance(q, id, "peserta")).toEqual({ s: "Online", c: true });
    });
  });

  it("ditolak dengan alasan; pengaju melihatnya; pengaju dapat membatalkan miliknya", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      await become(q, "mod");

      const request = await ask(q, id, "atur_kehadiran", { user: u.lain, status: "Hadir" });

      await become(q, "mgr");
      expect(await decide(q, request, false, "belum waktunya")).toBe("ditolak");
      expect(await attendance(q, id, "lain")).toEqual({ s: "Belum konfirmasi", c: false });
      await become(q, "mod");
      expect((await q<{ status: string; decision_note: string }>("select status, decision_note from public.meeting_change_list($1)", [id]))[0]).toEqual({ status: "ditolak", decision_note: "belum waktunya" });

      const again = await ask(q, id, "atur_kehadiran", { user: u.lain, status: "Hadir" });

      await become(q, "mgr2");
      expect(await codeOf(q, () => q("select public.meeting_change_cancel($1)", [again]))).toBe("P0002"); // bukan milik mgr2
      await become(q, "mod");
      await q("select public.meeting_change_cancel($1)", [again]);
      expect(await statusOf(q, again)).toBe("dibatalkan");
    });
  });

  it("permintaan yang menimpa seluruh isi kedaluwarsa bila rapatnya sudah berubah", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      await q("reset role");

      const version = (await q<{ v: number }>("select row_version as v from public.meetings where id = $1", [id]))[0].v;
      const rows = (await q<{ user_id: string; attendance_status: string }>("select user_id, attendance_status from public.meeting_participants where meeting_id = $1", [id])).map((r) => ({
        user_id: r.user_id,
        attendance_status: r.user_id === u.peserta ? "Hadir" : r.attendance_status,
      }));

      await become(q, "mgr2");

      const request = await ask(q, id, "daftar_peserta", { rows, base_version: version });

      // Rapat berubah (kehadiran lain dicatat penanggung jawab utama) sebelum permintaan diputuskan.
      await become(q, "mgr");
      await q("select public.meeting_set_attendance($1, $2, 'Online')", [id, u.lain]);
      expect(await decide(q, request, true)).toBe("kedaluwarsa");
      expect(await statusOf(q, request)).toBe("kedaluwarsa");
      expect(await attendance(q, id, "peserta")).toEqual({ s: "Belum konfirmasi", c: false });
    });
  });

  it("aksi lain: notulis, mulai rapat, dan izin akses dijalankan setelah disetujui; moderator hanya kehadiran", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      await become(q, "mod");
      expect(await codeOf(q, () => ask(q, id, "tetapkan_notulis", { user: u.lain }))).toBe("42501");

      await become(q, "mgr2");

      const notetaker = await ask(q, id, "tetapkan_notulis", { user: u.peserta });
      const start = await ask(q, id, "ubah_status", { to: "berlangsung" });
      const access = await ask(q, id, "beri_akses", { user: u.lain, note: "pemantau", can_edit: false });

      await become(q, "mgr");
      for (const r of [notetaker, start, access]) expect(await decide(q, r, true), r).toBe("dilaksanakan");
      await q("reset role");
      expect((await q<{ notetaker_id: string; status: string }>("select notetaker_id, status from public.meetings where id = $1", [id]))[0]).toEqual({ notetaker_id: u.peserta, status: "berlangsung" });
      expect(await q("select 1 from public.meeting_access where meeting_id = $1 and user_id = $2", [id, u.lain])).toHaveLength(1);
    });
  });

  it("validasi kehadiran oleh penanggung jawab biasa juga melalui permintaan, dan penanggung jawab utama dapat menyetujuinya", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      await become(q, "lain");
      await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.lain]); // mengisi sendiri: menunggu validasi
      await become(q, "mgr2");
      expect(await codeOf(q, () => q("select public.meeting_confirm_attendance($1, $2)", [id, u.lain]))).toBe("YP003");

      const request = await ask(q, id, "validasi_kehadiran", { user: u.lain });

      await become(q, "mgr");
      expect(await decide(q, request, true)).toBe("dilaksanakan");
      expect(await attendance(q, id, "lain")).toEqual({ s: "Hadir", c: true });
    });
  });

  it("yang tidak terikat tidak dapat mengajukan, dan rapat terkunci menolak permintaan baru", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const id = await create(q);

      for (const who of ["notetaker", "peserta", "mgr"]) {
        await become(q, who);
        expect(await codeOf(q, () => ask(q, id, "atur_kehadiran", { user: u.lain, status: "Hadir" })), who).toBe("42501");
      }

      await q("reset role");
      await q("update public.meetings set locked_at = now() where id = $1", [id]);
      await become(q, "mgr2");
      expect(await codeOf(q, () => ask(q, id, "atur_kehadiran", { user: u.lain, status: "Hadir" }))).toBe("55000");
    });
  });
});
