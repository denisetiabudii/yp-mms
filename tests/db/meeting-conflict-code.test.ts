import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { mapMeetingDbError } from "@/lib/meeting-data/write";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261121000000: a stale save is refused AT THE DATABASE FUNCTION with SQLSTATE YP001, not 40001
 * (PostgREST re-runs 40001 by itself until the gateway times out). No application pre-check is involved here.
 * PGlite has one connection, so the race is the order that matters: both people load the same version, one commits,
 * then the other one's call reaches the function. Two truly overlapping connections cannot be tested in this harness.
 */
describe("meetings: non-retried conflict code", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  const WHEN = ["2026-12-10T09:00:00+07:00", "2026-12-10T11:00:00+07:00"];
  const CONFLICT = "YP001";

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "first", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "second", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
    ]);
  });

  afterAll(async () => {
    await t.db.close();
  });

  /** One committed request, as PostgREST would run it. */
  async function committed<T>(who: string, fn: (q: Query) => Promise<T>): Promise<T> {
    const q: Query = async (sql, params = []) => (await t.db.query(sql, params)).rows as never;

    await t.db.exec("begin");
    try {
      await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
      await q("select set_config('request.jwt.claims', $1, true)", [claims(who, Math.floor(Date.now() / 1000) + 10)]);
      await q("set local role authenticated");
      const result = await fn(q);
      await t.db.exec("commit");
      return result;
    } catch (error) {
      await t.db.exec("rollback");
      throw error;
    }
  }

  // Orang kedua adalah penanggung jawab kedua rapat itu.
  const create = () =>
    committed(u.first, async (q) => {
      const id = (await q<{ id: string }>(
        "select public.meeting_create(null, 'Rapat Bersama', 'Tujuan', 'koordinasi', $1, 'internal', 'luring', 'Ruang A', null, $2, $3, $4, null, null, $5::uuid[], '[{\"topic\":\"Pembukaan\"}]') as id",
        [org.PRG, ...WHEN, u.first, `{${u.staff}}`],
      ))[0].id;

      await q("select public.meeting_add_manager($1, $2)", [id, u.second]);

      return id;
    });

  const save = (q: Query, id: string, version: number, title: string) =>
    q(
      "select public.meeting_save($1, $2, null, $3, 'Tujuan', 'koordinasi', $4, 'internal', 'luring', 'Ruang A', null, $5, $6, $7, null, null, $8::uuid[], '[{\"topic\":\"Agenda milik penyimpan\"}]')",
      [id, version, title, org.PRG, ...WHEN, u.first, `{${u.first},${u.staff}}`],
    );
  const roster = (q: Query, id: string, version: number, attendance: string) =>
    q("select public.meeting_save_roster($1, $2, $3::jsonb)", [id, version, JSON.stringify([{ user_id: u.first, attendance_status: attendance }, { user_id: u.staff, attendance_status: attendance }])]);
  const cancel = (q: Query, id: string, version: number) => q("select public.meeting_cancel($1, $2, 'Narasumber berhalangan')", [id, version]);

  const state = async (id: string) => ({
    meeting: await t.admin("select title, status, row_version from public.meetings where id = $1", [id]),
    participants: await t.admin("select user_id, attendance_status from public.meeting_participants where meeting_id = $1 order by user_id", [id]),
    agendas: await t.admin("select position, topic from public.meeting_agendas where meeting_id = $1 order by position", [id]),
    history: await t.admin("select reason from public.meeting_change_history where meeting_id = $1", [id]),
    audit: await t.admin("select count(*)::int as n from public.audit_logs"),
  });

  it.each([
    ["meeting_save", (q: Query, id: string) => save(q, id, 1, "Judul dari orang kedua")],
    ["meeting_save_roster", (q: Query, id: string) => roster(q, id, 1, "Hadir")],
    ["meeting_cancel", (q: Query, id: string) => cancel(q, id, 1)],
  ])("%s: the later of two saves from the same version is refused with YP001 and changes nothing", async (_name, late) => {
    const id = await create(); // both people have version 1 on screen

    await committed(u.first, (q) => save(q, id, 1, "Judul dari orang pertama"));
    const winner = await state(id);

    // Pembatalan hanya oleh penanggung jawab utama (20261229000000), dan perubahan penanggung jawab biasa menunggu persetujuan (20270301000000, kode YP003
    // sebelum pemeriksaan versi), jadi permintaan usang untuk ketiganya berasal dari penanggung jawab utama.
    const error = await committed(u.first, (q) => late(q, id)).then(
      () => null,
      (e: { code?: string; message: string }) => e,
    );

    expect(error?.code).toBe(CONFLICT);
    expect(mapMeetingDbError(error)).toBe("Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.");
    expect(await state(id)).toEqual(winner);
    expect(winner.meeting).toEqual([{ title: "Judul dari orang pertama", status: "dijadwalkan", row_version: 2 }]);
  });

  it("authorization is still decided before the version: an outsider never learns that the version is old", async () => {
    const id = await create();

    for (const call of [(q: Query) => save(q, id, 99, "Tidak boleh"), (q: Query) => cancel(q, id, 99)]) {
      await expect(committed(u.staff, call)).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("no function a signed-in client can call raises a code that PostgREST re-runs", async () => {
    const retried = await t.admin(
      `select p.proname from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.prosrc ~ '40001|40P01'
          and has_function_privilege('authenticated', p.oid, 'execute')`,
    );

    expect(retried).toEqual([]);
  });

  it("the functions stay SECURITY DEFINER with an empty search_path, callable by signed-in users only", async () => {
    const rows = await t.admin(
      `select proname, prosecdef, proconfig, has_function_privilege('authenticated', oid, 'execute') as auth, has_function_privilege('anon', oid, 'execute') as anon
         from pg_proc where pronamespace = 'public'::regnamespace and proname in ('meeting_cancel', 'meeting_save', 'meeting_save_roster') order by proname`,
    );

    expect(rows).toEqual(["meeting_cancel", "meeting_save", "meeting_save_roster"].map((proname) => ({ proname, prosecdef: true, proconfig: ['search_path=""'], auth: true, anon: false })));
  });

  it("the migration replaces each function body with the earlier one, differing only in the error code", () => {
    const read = (file: string) => readFileSync(join(process.cwd(), "supabase", "migrations", file), "utf8").replace(/\r\n/g, "\n");
    const definition = (sql: string, name: string) => {
      const start = sql.indexOf(`create or replace function public.${name}(`);

      return sql.slice(start, sql.indexOf("$$;", sql.indexOf("as $$", start) + 5));
    };
    const next = read("20261121000000_meeting_conflict_code.sql");

    for (const [file, name] of [["20261117000000_meeting_mutations.sql", "meeting_cancel"], ["20261120000000_meeting_edit_roster.sql", "meeting_save"], ["20261120000000_meeting_edit_roster.sql", "meeting_save_roster"]]) {
      expect(definition(next, name), name).toBe(definition(read(file), name).replace("errcode = '40001'", "errcode = 'YP001'"));
    }
    expect(next.match(/create or replace function/g)).toHaveLength(3);
  });
});
