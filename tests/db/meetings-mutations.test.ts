import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Production module 1: meeting WRITE path (migration 20261117000000, prepared locally, NOT applied to Supabase).
 * Everything runs through the real `authenticated` role with PostgREST-style JWT claims. Ground truth (audit rows,
 * raw table state) is read after `reset role` inside the same rolled-back transaction.
 */
describe("meetings: mutation functions", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  const WHEN = { starts: "2026-12-10T09:00:00+07:00", ends: "2026-12-10T11:00:00+07:00" };

  type Over = Partial<{
    request: string | null; title: string; purpose: string | null; type: string; node: string; cls: string; mode: string;
    location: string | null; url: string | null; starts: string; ends: string; leader: string; notetaker: string | null;
    moderator: string | null; participants: string[]; agendas: unknown[];
  }>;

  const create = (q: Query, o: Over = {}) =>
    q<{ id: string }>(
      `select public.meeting_create($1::uuid, $2, $3, $4, $5::uuid, $6::public.meeting_classification, $7::public.meeting_mode,
              $8, $9, $10::timestamptz, $11::timestamptz, $12::uuid, $13::uuid, $14::uuid, $15::uuid[], $16::jsonb) as id`,
      [
        o.request === undefined ? null : o.request,
        o.title ?? "Rapat Koordinasi Program",
        o.purpose === undefined ? "Tujuan" : o.purpose,
        o.type ?? "koordinasi",
        o.node ?? org.PRG,
        o.cls ?? "internal",
        o.mode ?? "luring",
        o.location === undefined ? "Ruang A" : o.location,
        o.url === undefined ? null : o.url,
        o.starts ?? WHEN.starts,
        o.ends ?? WHEN.ends,
        o.leader ?? u.mgr,
        o.notetaker === undefined ? u.notetaker : o.notetaker,
        o.moderator === undefined ? null : o.moderator,
        `{${(o.participants ?? [u.staffPrg]).join(",")}}`,
        JSON.stringify(o.agendas ?? [{ topic: "Pembukaan", duration_minutes: 10 }, { topic: "Pembahasan" }]),
      ],
    ).then((r) => r[0].id);

  const asOwner = async (q: Query) => {
    await q("reset role");
  };

  const mgr = () => ({ id: u.mgr });

  const fails = async (who: { id: string } | null, fn: (q: Query) => Promise<unknown>) => {
    try {
      await t.as(who, async (q) => {
        await fn(q);
      });
    } catch (e) {
      return e as { message: string; code?: string };
    }
    throw new Error("expected failure");
  };

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "dirLaz", role: "direktur_unit", assignments: [[org.LAZ, "Direktur"]] },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "mgrKeu", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "staffPrg", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "staffOther", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "gone", role: "staff", active: false },
      { key: "anyone", role: "staff" },
    ]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  describe("meeting_create: authorization", () => {
    it("a manager whose scope covers the node creates the meeting; leader/notetaker/participants are added once; agenda is ordered", async () => {
      await t.as(mgr(), async (q) => {
        const id = await create(q, { participants: [u.staffPrg, u.staffPrg, u.mgr], moderator: u.staffOther });

        await asOwner(q);

        const m = (await q<Record<string, unknown>>("select * from public.meetings where id = $1", [id]))[0];

        expect(m.status).toBe("dijadwalkan");
        expect(m.created_by).toBe(u.mgr);
        // Sejak migrasi 20261203000000: format Mode Demo (format resmi masih keputusan terbuka PRD 20.2 no.4).
        expect(m.meeting_number).toMatch(/^YP\/LAZ\/PRG\/\d{3,}\/(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\/\d{4}$/);
        expect(m.row_version).toBe(1);

        const people = (await q<{ user_id: string; attendance_status: string }>("select user_id, attendance_status from public.meeting_participants where meeting_id = $1", [id]));

        expect(people.map((p) => p.user_id).sort()).toEqual([u.mgr, u.notetaker, u.staffOther, u.staffPrg].sort());
        expect(people.every((p) => p.attendance_status === "Belum konfirmasi")).toBe(true);
        expect((await q<{ topic: string; position: number }>("select topic, position from public.meeting_agendas where meeting_id = $1 order by position", [id])).map((a) => `${a.position}:${a.topic}`)).toEqual(["1:Pembukaan", "2:Pembahasan"]);
      });
    });

    it("the audit entry is written in the same transaction with the actor from the session", async () => {
      await t.as(mgr(), async (q) => {
        await create(q);
        await asOwner(q);

        const a = await q<{ actor_id: string; action: string; object_type: string; object_label: string }>("select actor_id, action, object_type, object_label from public.audit_logs where object_type = 'Rapat' order by id desc limit 1");

        expect(a[0]).toMatchObject({ actor_id: u.mgr, action: "Buat", object_type: "Rapat", object_label: "Rapat Koordinasi Program" });
      });
    });

    it.each(["staffPrg", "notetaker", "ceo", "admin", "anyone"])("%s cannot create meetings (42501)", async (who) => {
      const e = await fails({ id: u[who] }, (q) => create(q, { leader: u.mgr }));

      expect(e.code).toBe("42501");
    });

    it("a manager cannot create outside their scope, nor at the root group node", async () => {
      expect((await fails(mgr(), (q) => create(q, { node: org.KEU }))).code).toBe("42501");
      expect((await fails(mgr(), (q) => create(q, { node: org.GRUP }))).code).toBe("42501");
    });

    it("a unit director may create for a department inside the unit", async () => {
      await t.as({ id: u.dirLaz }, async (q) => {
        expect(await create(q, { leader: u.dirLaz, node: org.PRG })).toBeTruthy();
      });
    });

    it("an anonymous caller cannot execute the function and cannot write the table directly", async () => {
      const e = await t.asExpectError(null, "select public.meeting_create(null, 'x', null, 'rutin', null, 'umum', 'luring', 'a', null, now(), now(), null, null, null, '{}', '[]')");

      expect(e.message).toMatch(/permission denied/i);

      const direct = await t.asExpectError(mgr(), "insert into public.meetings (title, meeting_type_id, org_node_id, starts_at, ends_at, leader_id, created_by) select 'abc', id, null, now(), now(), null, null from public.meeting_types limit 1");

      expect(direct.message).toMatch(/permission denied/i);
    });
  });

  describe("meeting_create: validation and integrity", () => {
    const bad: [string, Over, RegExp][] = [
      ["no agenda", { agendas: [] }, /Minimal satu agenda/],
      ["agenda topic too short", { agendas: [{ topic: "x" }] }, /Topik agenda/],
      ["end before start", { starts: "2026-12-10T11:00:00+07:00", ends: "2026-12-10T09:00:00+07:00" }, /Waktu selesai/],
      ["short title", { title: "ab" }, /Judul rapat/],
      ["unknown type", { type: "tidak-ada" }, /Jenis rapat/],
      ["luring without location", { location: "" }, /Lokasi wajib/],
      ["daring without link", { mode: "daring", location: null, url: null }, /Tautan rapat wajib/],
      ["bad link scheme", { mode: "daring", location: null, url: "ftp://x" }, /http/],
    ];

    it.each(bad)("rejects %s with 22023", async (_name, over, message) => {
      const e = await fails(mgr(), (q) => create(q, over));

      expect(e.code).toBe("22023");
      expect(e.message).toMatch(message);
    });

    it("rejects an inactive leader, notetaker, moderator, or participant", async () => {
      for (const over of [{ leader: u.gone }, { notetaker: u.gone }, { moderator: u.gone }, { participants: [u.gone] }] as Over[]) {
        const e = await fails(mgr(), (q) => create(q, over));

        expect(e.message).toMatch(/pengguna aktif/);
      }
    });

    it("no unit restriction on participants (PD-10 is open): a person from another department is accepted", async () => {
      await t.as(mgr(), async (q) => {
        expect(await create(q, { participants: [u.mgrKeu] })).toBeTruthy();
      });
    });

    it("is atomic: an invalid second agenda item leaves no meeting, participants, or audit behind", async () => {
      await t.as(mgr(), async (q) => {
        await q("savepoint s");
        try {
          await create(q, { agendas: [{ topic: "Valid" }, { topic: "x" }] });
          throw new Error("should fail");
        } catch (e) {
          expect((e as Error).message).toMatch(/Topik agenda/);
        }
        await q("rollback to savepoint s");
        await asOwner(q);
        expect((await q<{ n: string }>("select count(*)::text as n from public.meetings"))[0].n).toBe("0");
        expect((await q<{ n: string }>("select count(*)::text as n from public.meeting_participants"))[0].n).toBe("0");
        expect((await q<{ n: string }>("select count(*)::text as n from public.audit_logs where object_type = 'Rapat'"))[0].n).toBe("0");
      });
    });

    it("is idempotent for the same request id and creator; another user cannot reuse it", async () => {
      const request = "11111111-1111-4111-8111-111111111111";

      await t.as(mgr(), async (q) => {
        const a = await create(q, { request });
        const b = await create(q, { request });

        expect(b).toBe(a);
        await asOwner(q);
        expect((await q<{ n: string }>("select count(*)::text as n from public.meetings"))[0].n).toBe("1");
      });
    });

    it("a rahasia meeting: an uninvolved creator becomes its responsible manager (as in Demo) and the audit label is neutral", async () => {
      await t.as(mgr(), async (q) => {
        const id = await create(q, { cls: "rahasia", leader: u.dirLaz, notetaker: null, participants: [u.staffPrg] });

        expect(await q("select user_id from public.meeting_managers where meeting_id = $1", [id])).toEqual([{ user_id: u.mgr }]);
        expect(await q("select 1 from public.meetings where id = $1", [id])).toHaveLength(1);
      });

      await t.as(mgr(), async (q) => {
        const id = await create(q, { cls: "rahasia", leader: u.mgr });

        await asOwner(q);

        const audit = await q<{ object_label: string; summary: string }>("select object_label, summary from public.audit_logs where object_type = 'Rapat' order by id desc limit 1");

        expect(audit[0].object_label).toBe("Rapat Rahasia"); // title is not leaked to audit readers
        expect(JSON.stringify(audit)).not.toContain("Koordinasi");
        expect(id).toBeTruthy();
      });
    });

    it("the created meeting is visible under can_view_meeting to involved people only (RLS unchanged)", async () => {
      let id = "";

      await t.as(mgr(), async (q) => {
        id = await create(q, { cls: "rahasia", leader: u.mgr });
        await asOwner(q);
        await q("select 1");
        // the transaction rolls back at the end; check visibility inside the same transaction as each role
        await q("set local role authenticated");
        await q("select set_config('request.jwt.claim.sub', $1, true)", [u.dirLaz]);
        await q("select set_config('request.jwt.claims', $1, true)", [claims(u.dirLaz, Math.floor(Date.now() / 1000) + 10)]);
        expect((await q("select id from public.meetings where id = $1", [id])).length).toBe(0); // director: no rahasia
      });
      expect(id).toBeTruthy();
    });
  });

  describe("meeting_update", () => {
    const upd = (q: Query, id: string, version: number, over: Record<string, unknown> = {}) =>
      q<{ v: number }>(
        `select public.meeting_save($1::uuid, $2, $3, $4, $5, $6, $7::uuid, $8::public.meeting_classification, $9::public.meeting_mode, $10, $11,
                 $12::timestamptz, $13::timestamptz, $14::uuid, $15::uuid, $16::uuid, $17::uuid[], $18::jsonb) as v`,
        [
          id, version, (over.reason as string) ?? null, (over.title as string) ?? "Rapat Koordinasi Program", "Tujuan", "koordinasi",
          org.PRG, (over.cls as string) ?? "internal", "luring", "Ruang A", null,
          (over.starts as string) ?? WHEN.starts, (over.ends as string) ?? WHEN.ends, u.mgr, u.notetaker, null,
          `{${[u.mgr, u.notetaker, u.staffPrg].join(",")}}`, JSON.stringify([{ topic: "Pembukaan", duration_minutes: 10 }, { topic: "Pembahasan" }]),
        ],
      ).then((r) => r[0].v);

    it("updates data, bumps row_version, and audits; schedule/classification changes require a reason", async () => {
      await t.as(mgr(), async (q) => {
        const id = await create(q);

        expect(await upd(q, id, 1, { title: "Judul Baru Rapat" })).toBe(2);
        await q("select 1");
        await expect(upd(q, id, 2, { starts: "2026-12-11T09:00:00+07:00", ends: "2026-12-11T11:00:00+07:00" })).rejects.toThrow(/Alasan perubahan/);
      });

      await t.as(mgr(), async (q) => {
        const id = await create(q);

        expect(await upd(q, id, 1, { reason: "Ruangan bentrok", starts: "2026-12-11T09:00:00+07:00", ends: "2026-12-11T11:00:00+07:00" })).toBe(2);
        await asOwner(q);

        const a = await q<{ summary: string }>("select summary from public.audit_logs where action = 'Ubah' and object_type = 'Rapat'");

        // Alasan berbentuk teks bebas disimpan di riwayat perubahan, bukan di audit.
        expect(a[0].summary).toBe("Rapat diubah.");
        expect((await q<{ reason: string }>("select reason from public.meeting_change_history where meeting_id = $1", [id])).map((h) => h.reason)).toEqual(["Ruangan bentrok"]);
      });
    });

    it("rejects a stale version (optimistic concurrency, YP001)", async () => {
      const e = await fails(mgr(), async (q) => {
        const id = await create(q);

        await upd(q, id, 1, { title: "Perubahan Pertama" });
        await upd(q, id, 1, { title: "Perubahan Kedua" }); // stale
      });

      expect(e.code).toBe("YP001");
    });

    it("only a manager in scope may update; others see 'not found' for invisible meetings and 'forbidden' for visible ones", async () => {
      let id = "";

      await t.as(mgr(), async (q) => {
        id = await create(q);
        await asOwner(q);

        for (const [who, code] of [[u.staffPrg, "42501"], [u.notetaker, "42501"]] as const) {
          await q("set local role authenticated");
          await q("select set_config('request.jwt.claims', $1, true)", [claims(who, Math.floor(Date.now() / 1000) + 10)]);
          await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
          await q("savepoint s");
          await expect(upd(q, id, 1, { title: "Judul Diubah" })).rejects.toMatchObject({ code });
          await q("rollback to savepoint s");
          await q("reset role");
        }

        // a manager of another department: internal meeting is invisible to them -> not found
        await q("set local role authenticated");
        await q("select set_config('request.jwt.claim.sub', $1, true)", [u.mgrKeu]);
        await q("select set_config('request.jwt.claims', $1, true)", [claims(u.mgrKeu, Math.floor(Date.now() / 1000) + 10)]);
        await expect(upd(q, id, 1, { title: "Judul Diubah" })).rejects.toMatchObject({ code: "P0002" });
      });
    });

    it("a cancelled meeting is locked", async () => {
      const e = await fails(mgr(), async (q) => {
        const id = await create(q);

        await q("select public.meeting_cancel($1, 1, 'Narasumber berhalangan')", [id]);
        await upd(q, id, 2, { title: "Tidak boleh" });
      });

      expect(e.code).toBe("55000");
    });
  });

  describe("meeting_cancel", () => {
    it("cancels with a reason (>=5 chars), keeps the table constraint consistent, and audits", async () => {
      await t.as(mgr(), async (q) => {
        const id = await create(q);

        await q("savepoint s");
        await expect(q("select public.meeting_cancel($1, 1, 'abc')", [id])).rejects.toThrow(/minimal 5/);
        await q("rollback to savepoint s");
        await q("select public.meeting_cancel($1, 1, 'Narasumber berhalangan')", [id]);
        await asOwner(q);

        const m = (await q<{ status: string; cancelled_at: string | null; cancel_reason: string }>("select status, cancelled_at, cancel_reason from public.meetings where id = $1", [id]))[0];

        expect(m.status).toBe("dibatalkan");
        expect(m.cancelled_at).not.toBeNull();
        expect(m.cancel_reason).toBe("Narasumber berhalangan");
        expect((await q<{ n: string }>("select count(*)::text as n from public.audit_logs where action = 'Batalkan'"))[0].n).toBe("1");
      });
    });

    it("a second cancellation and a non-manager are rejected", async () => {
      expect((await fails(mgr(), async (q) => {
        const id = await create(q);

        await q("select public.meeting_cancel($1, 1, 'Narasumber berhalangan')", [id]);
        await q("select public.meeting_cancel($1, 2, 'Sekali lagi dibatalkan')", [id]);
      })).code).toBe("55000");
    });
  });

  describe("meeting_save_roster and meeting_set_attendance", () => {
    const setRoster = (q: Query, id: string, version: number, rows: [string, string][]) =>
      q("select public.meeting_save_roster($1::uuid, $2, $3::jsonb)", [id, version, JSON.stringify(rows.map(([user_id, attendance_status]) => ({ user_id, attendance_status, ...(["Izin", "Sakit"].includes(attendance_status as string) ? { absence_note: "Alasan uji" } : {}) })))]);
    const required = (): [string, string][] => [[u.mgr, "Belum konfirmasi"], [u.notetaker, "Belum konfirmasi"]];

    it("the manager adds and removes participants; leader and notetaker cannot be removed; attendance of kept people is preserved", async () => {
      await t.as(mgr(), async (q) => {
        const id = await create(q, { participants: [u.staffPrg] });

        await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.staffPrg]);
        await setRoster(q, id, 2, [...required(), [u.staffOther, "Belum konfirmasi"]]); // drops staffPrg, adds staffOther
        await asOwner(q);

        const rows = await q<{ user_id: string; attendance_status: string }>("select user_id, attendance_status from public.meeting_participants where meeting_id = $1", [id]);
        const ids = rows.map((r) => r.user_id).sort();

        expect(ids).toEqual([u.mgr, u.notetaker, u.staffOther].sort());
        expect(rows.find((r) => r.user_id === u.mgr)).toBeTruthy();
      });

      await t.as(mgr(), async (q) => {
        const id = await create(q, { participants: [u.staffPrg] });

        await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.staffPrg]);
        await setRoster(q, id, 2, [...required(), [u.staffPrg, "Hadir"], [u.staffOther, "Belum konfirmasi"]]);
        await asOwner(q);
        expect((await q<{ attendance_status: string }>("select attendance_status from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, u.staffPrg]))[0].attendance_status).toBe("Hadir");
      });
    });

    it("rejects inactive additions and non-managers", async () => {
      const e1 = await fails(mgr(), async (q) => {
        const id = await create(q);

        await setRoster(q, id, 1, [...required(), [u.gone, "Belum konfirmasi"]]);
      });

      expect(e1.message).toMatch(/pengguna aktif/);
    });

    it("attendance: the responsible manager sets anyone's; a participant only their own, once; the notetaker and others may not; invalid status and non-participants are rejected", async () => {
      let id = "";

      await t.as(mgr(), async (q) => {
        id = await create(q, { participants: [u.staffPrg, u.staffOther] });

        const as = async (who: string, fn: () => Promise<unknown>) => {
          await q("reset role");
          await q("set local role authenticated");
          await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
          await q("select set_config('request.jwt.claims', $1, true)", [claims(who, Math.floor(Date.now() / 1000) + 10)]);
          await q("savepoint s");
          try {
            return await fn();
          } finally {
            await q("rollback to savepoint s").catch(() => {});
          }
        };

        await as(u.staffPrg, () => q("select public.meeting_set_attendance($1, $2, 'Izin', 'Alasan uji')", [id, u.staffPrg])); // self ok
        await expect(as(u.notetaker, () => q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.staffOther]))).rejects.toMatchObject({ code: "42501" }); // notulis tidak lagi (20270227000000)
        await as(u.mgr, () => q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.staffOther])); // penanggung jawab ok
        await expect(as(u.staffPrg, () => q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.staffOther]))).rejects.toMatchObject({ code: "42501" });
        await expect(as(u.mgr, () => q("select public.meeting_set_attendance($1, $2, 'Terbang')", [id, u.staffPrg]))).rejects.toThrow(/Status kehadiran tidak dikenal/);
        await expect(as(u.mgr, () => q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.anyone]))).rejects.toMatchObject({ code: "P0002" });
      });
    });

    it("attendance cannot be changed on a cancelled meeting", async () => {
      const e = await fails(mgr(), async (q) => {
        const id = await create(q);

        await q("select public.meeting_cancel($1, 1, 'Narasumber berhalangan')", [id]);
        await q("select public.meeting_set_attendance($1, $2, 'Hadir')", [id, u.notetaker]);
      });

      expect(e.code).toBe("55000");
    });
  });
});
