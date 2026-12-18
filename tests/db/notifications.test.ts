import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261124000000: in-app notifications written by the meeting functions in the same transaction.
 * Recipients and wording follow Demo Mode. In-memory PostgreSQL through the `authenticated` role.
 */
describe("notifications", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  const WHEN = ["2026-12-10T09:00:00+07:00", "2026-12-10T11:00:00+07:00"];

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "notetaker", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "other", role: "staff", assignments: [[org.PRG, "Staff"]] },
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
  const codeOf = async (q: Query, fn: () => Promise<unknown>) => {
    await q("savepoint s");
    try {
      await fn();
      await q("release savepoint s");
      return "ok";
    } catch (error) {
      await q("rollback to savepoint s");
      return (error as { code?: string }).code ?? "?";
    }
  };
  const inTx = (fn: (q: Query) => Promise<void>) => t.as({ id: u.mgr }, fn);

  const create = (q: Query, o: { cls?: string; title?: string; participants?: string[] } = {}) =>
    q<{ id: string }>(
      "select public.meeting_create(null, $1, 'Tujuan', 'koordinasi', $2, $3::public.meeting_classification, 'luring', 'Ruang A', null, $4, $5, $6, null, null, $7::uuid[], '[{\"topic\":\"Pembukaan\"}]') as id",
      [o.title ?? "Rapat Uji", org.PRG, o.cls ?? "internal", ...WHEN, u.leader, `{${(o.participants ?? [u.staff, u.mgr]).join(",")}}`],
    ).then((r) => r[0].id);

  const save = (q: Query, id: string, version: number, o: { title?: string; location?: string; participants: string[]; reason?: string | null }) =>
    q<{ v: number }>(
      "select public.meeting_save($1, $2, $3, $4, 'Tujuan', 'koordinasi', $5, 'internal', 'luring', $6, null, $7, $8, $9, null, null, $10::uuid[], '[{\"topic\":\"Pembukaan\"}]') as v",
      [id, version, o.reason ?? null, o.title ?? "Rapat Uji", org.PRG, o.location ?? "Ruang A", ...WHEN, u.leader, `{${o.participants.join(",")}}`],
    ).then((r) => r[0].v);

  /** Everything stored, read as the database owner. */
  const all = async (q: Query) => {
    await q("reset role");
    return q<{ recipient_id: string; kind: string; message: string; meeting_id: string }>("select recipient_id, kind, message, meeting_id from public.notifications order by created_at, recipient_id");
  };
  const recipients = (rows: { recipient_id: string }[]) => rows.map((r) => r.recipient_id).sort();
  const clear = async (q: Query) => {
    await q("reset role");
    await q("delete from public.notifications");
  };

  it("creating a meeting invites every participant except the person who created it", async () => {
    await inTx(async (q) => {
      const id = await create(q);
      const rows = await all(q);

      expect(recipients(rows)).toEqual([u.leader, u.staff].sort());
      expect(rows.every((r) => r.kind === "undangan" && r.meeting_id === id && r.message === 'Anda diundang ke rapat "Rapat Uji" pada 2026-12-10.')).toBe(true);
    });
  });

  it("a replayed create request notifies once", async () => {
    await inTx(async (q) => {
      const request = "99999999-9999-4999-8999-999999999999";
      const call = () => q("select public.meeting_create($1, 'Rapat Uji', null, 'koordinasi', $2, 'internal', 'luring', 'R', null, $3, $4, $5, null, null, $6::uuid[], '[{\"topic\":\"Satu\"}]')", [request, org.PRG, ...WHEN, u.leader, `{${u.staff}}`]);

      await call();
      await call();
      expect((await all(q)).length).toBe(2);
    });
  });

  it("editing: a schedule or place change tells all participants; otherwise only newly added people are invited", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await clear(q);
      await become(q, u.mgr);
      const v = await save(q, id, 1, { title: "Judul Baru", participants: [u.leader, u.staff, u.mgr, u.other] });
      let rows = await all(q);

      expect(rows.map((r) => [r.recipient_id, r.kind])).toEqual([[u.other, "undangan"]]);

      await clear(q);
      await become(q, u.mgr);
      await save(q, id, v, { title: "Judul Baru", location: "Ruang B", reason: "Pindah ruang", participants: [u.leader, u.staff, u.mgr, u.other] });
      rows = await all(q);

      expect(recipients(rows)).toEqual([u.leader, u.staff, u.other].sort());
      expect(rows.every((r) => r.kind === "pengingat" && r.message === 'Jadwal rapat "Judul Baru" berubah menjadi 2026-12-10 09:00.')).toBe(true);
    });
  });

  it("roster additions invite only the added person; attendance changes notify nobody", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await clear(q);
      await become(q, u.mgr);
      const rows = (attendance: string, extra: string[] = []) => JSON.stringify([u.leader, u.staff, u.mgr, ...extra].map((user_id) => ({ user_id, attendance_status: attendance })));
      const v = (await q<{ v: number }>("select public.meeting_save_roster($1, 1, $2) as v", [id, rows("Hadir")]))[0].v;

      expect(await all(q)).toEqual([]);
      await become(q, u.mgr);
      await q("select public.meeting_save_roster($1, $2, $3)", [id, v, rows("Hadir", [u.other])]);
      expect((await all(q)).map((r) => [r.recipient_id, r.message])).toEqual([[u.other, 'Anda diundang ke rapat "Rapat Uji".']]);
    });
  });

  it("assigning the notulis tells that person; cancelling tells all participants with the reason", async () => {
    await inTx(async (q) => {
      const id = await create(q, { cls: "umum" });

      await clear(q);
      await become(q, u.mgr);
      const v = (await q<{ v: number }>("select public.meeting_set_notetaker($1, 1, $2) as v", [id, u.notetaker]))[0].v;

      expect((await all(q)).map((r) => [r.recipient_id, r.message])).toEqual([[u.notetaker, 'Anda ditetapkan sebagai notulis rapat "Rapat Uji".']]);

      await clear(q);
      await become(q, u.mgr);
      await q("select public.meeting_cancel($1, $2, 'Narasumber berhalangan')", [id, v]);
      const rows = await all(q);

      expect(recipients(rows)).toEqual([u.leader, u.notetaker, u.staff].sort());
      expect(rows.every((r) => r.kind === "dibatalkan" && r.message === 'Rapat "Rapat Uji" dibatalkan. Alasan: Narasumber berhalangan')).toBe(true);
    });
  });

  it("a refused or failed change creates no notification", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await clear(q);
      await become(q, u.mgr);
      expect(await codeOf(q, () => save(q, id, 7, { location: "Ruang B", reason: "Pindah", participants: [u.leader] }))).toBe("YP001");
      await q("reset role");
      await q("create function public.test_break_audit() returns trigger language plpgsql as 'begin raise exception ''audit rusak (uji)''; end'");
      await q("create trigger test_break_audit before insert on public.audit_logs for each row execute function public.test_break_audit()");
      await become(q, u.mgr);
      expect(await codeOf(q, () => q("select public.meeting_cancel($1, 1, 'Narasumber berhalangan')", [id]))).toBe("P0001");
      expect(await all(q)).toEqual([]);
    });
  });

  it("only the recipient reads a notification, and only while the meeting is still visible to them", async () => {
    await inTx(async (q) => {
      const id = await create(q, { cls: "rahasia", title: "JUDUL-RAHASIA" });
      const mine = async (who: string) => {
        await become(q, who);
        return (await q<{ n: number }>("select count(*)::int as n from public.notifications"))[0].n;
      };

      expect(await mine(u.staff)).toBe(1);
      for (const who of [u.admin, u.other]) expect(await mine(who)).toBe(0);

      await become(q, u.leader);
      expect(await q("select recipient_id from public.notifications")).toEqual([{ recipient_id: u.leader }]);

      // Removed from the meeting: the old invitation is no longer readable.
      await q("reset role");
      await q("delete from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, u.staff]);
      expect(await mine(u.staff)).toBe(0);
    });
  });

  it("clients cannot write notifications or call the internal helper; anonymous reads nothing", async () => {
    await inTx(async (q) => {
      const id = await create(q);

      await become(q, u.staff);
      expect(await codeOf(q, () => q("insert into public.notifications (recipient_id, kind, meeting_id, message) values ($1, 'undangan', $2, 'palsu')", [u.staff, id]))).toBe("42501");
      expect(await codeOf(q, () => q("update public.notifications set read_at = now()"))).toBe("42501");
      expect(await codeOf(q, () => q("delete from public.notifications"))).toBe("42501");
      expect(await codeOf(q, () => q("select public.notify_meeting($1, $2::uuid[], 'undangan', 'palsu')", [id, `{${u.leader}}`]))).toBe("42501");
      await q("reset role");
      await q("set local role anon");
      expect(await codeOf(q, () => q("select * from public.notifications"))).toBe("42501");
      expect(await codeOf(q, () => q("select public.notifications_set_read('{}', true)"))).toBe("42501");
    });
  });

  it("read state: only own notifications change, unread works too, and nothing is audited", async () => {
    await inTx(async (q) => {
      await create(q);
      await q("reset role");
      const rows = await q<{ id: string; recipient_id: string }>("select id, recipient_id from public.notifications");
      const mine = rows.find((r) => r.recipient_id === u.staff)!.id;
      const theirs = rows.find((r) => r.recipient_id === u.leader)!.id;
      const audits = (await q<{ n: number }>("select count(*)::int as n from public.audit_logs"))[0].n;
      const set = async (keys: string[], read: boolean) => (await q<{ n: number }>("select public.notifications_set_read($1::text[], $2) as n", [`{${keys.join(",")}}`, read]))[0].n;

      await become(q, u.staff);
      expect(await set([mine, theirs, "bukan-kunci"], true)).toBe(1);
      expect(await set([mine], true)).toBe(0); // already read: reported as no change
      expect((await q<{ read: boolean }>("select read_at is not null as read from public.notifications"))[0].read).toBe(true);
      expect(await set([mine], false)).toBe(1);

      await q("reset role");
      expect((await q<{ n: number }>("select count(*)::int as n from public.notifications where recipient_id = $1 and read_at is not null", [u.leader]))[0].n).toBe(0);
      expect((await q<{ n: number }>("select count(*)::int as n from public.audit_logs"))[0].n).toBe(audits);
    });
  });

  it("access-kind notifications (no meeting or action behind them) can be marked read and unread by their recipient only (M74)", async () => {
    await inTx(async (q) => {
      await q("reset role");
      await q("select public.notify_request(array[$1::uuid], 'Ada permintaan persetujuan yang menunggu keputusan Anda: uji')", [u.staff]);

      const id = (await q<{ id: string }>("select id from public.notifications where recipient_id = $1 and entity_type = 'akses'", [u.staff]))[0].id;
      const set = async (read: boolean) => (await q<{ n: number }>("select public.notifications_set_read($1::text[], $2) as n", [`{${id}}`, read]))[0].n;

      await become(q, u.other);
      expect(await set(true), "somebody else's notification").toBe(0);
      await become(q, u.staff);
      expect(await set(true)).toBe(1);
      expect(await set(true), "already read").toBe(0);
      expect(await set(false)).toBe(1);
    });
  });

  it("derived reminder read state is stored per user, only for a visible meeting", async () => {
    await inTx(async (q) => {
      const id = await create(q);
      const set = async (read: boolean) => (await q<{ n: number }>("select public.notifications_set_read($1::text[], $2) as n", [`{pengingat:${id}}`, read]))[0].n;

      await become(q, u.admin);
      expect(await set(true)).toBe(0);
      await become(q, u.staff);
      expect(await set(true)).toBe(1);
      expect(await q("select key from public.notification_reads")).toEqual([{ key: `pengingat:${id}` }]);
      await become(q, u.leader);
      expect(await q("select key from public.notification_reads")).toEqual([]);
      await become(q, u.staff);
      expect(await set(false)).toBe(1);
    });
  });

  it("the meeting functions differ from their earlier definitions only by the notification calls", () => {
    const read = (file: string) => readFileSync(join(process.cwd(), "supabase", "migrations", file), "utf8").replace(/\r\n/g, "\n");
    const definition = (sql: string, name: string) => {
      const start = sql.search(new RegExp(`create (or replace )?function public\\.${name}\\(`));

      return sql.slice(start, sql.indexOf("$$;", sql.indexOf("as $$", start) + 5)).replace(/^create function/, "create or replace function");
    };
    const next = read("20261124000000_notifications.sql");

    for (const [file, name] of [
      ["20261117000000_meeting_mutations.sql", "meeting_create"], ["20261121000000_meeting_conflict_code.sql", "meeting_save"], ["20261121000000_meeting_conflict_code.sql", "meeting_cancel"],
      ["20261122000000_meeting_lifecycle.sql", "meeting_save_roster"], ["20261123000000_meeting_notetaker.sql", "meeting_set_notetaker"],
    ]) {
      const before = definition(read(file), name).split("\n");
      const after = definition(next, name).split("\n");
      let at = 0;

      for (const line of after) if (line === before[at]) at += 1;
      expect(at, `${name}: every earlier line is kept in order`).toBe(before.length);
      expect(definition(next, name), name).toContain("public.notify_meeting(");
    }
  });
});
