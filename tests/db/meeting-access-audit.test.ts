import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { listMigrations } from "../../scripts/db/lib.mjs";
import { createTestDb, type TestDb } from "./harness";

/**
 * Migration 20261119000000 (forward-only): meeting_access_audit() must never put the title of a confidential (Rahasia)
 * meeting, or anything else about its content, into audit_logs (readable by Super Admin, PRD 5.1). Migration 8 wrote the raw
 * title; migrations 8-10 are NOT edited, the function is replaced by a later migration.
 * Everything below runs on in-memory PostgreSQL (PGlite) against the real migration files; no Supabase connection exists here.
 */
const SECRET_TITLE = "Akuisisi Rahasia Direksi Kuartal Satu";
const SECRET_TOPIC = "Rencana Pemutusan Hubungan Kerja Divisi Keuangan";
const UMUM_TITLE = "Rapat Umum Bulanan Unit";
const INTERNAL_TITLE = "Rapat Internal Program Beasiswa";

describe("meeting_access_audit: confidential titles never reach the audit log", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  const meetings: Record<string, string> = {};

  const seedMeeting = async (title: string, cls: string, topic = "Pembukaan") => {
    const [row] = await t.admin<{ id: string }>(
      // Rapat Rahasia wajib punya penanggung jawab: pimpinannya (Manager di cakupan).
      `with created as (
         insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, created_by)
         select $1, mt.id, $2, $3::public.meeting_classification, '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', $4, $4
           from public.meeting_types mt where mt.code = 'koordinasi' returning id, classification, leader_id
       ), owned as (
         insert into public.meeting_managers (meeting_id, user_id) select id, leader_id from created
       )
       select id from created`,
      [title, org.PRG, cls, u.mgr],
    );

    await t.admin("insert into public.meeting_agendas (meeting_id, position, topic) values ($1, 1, $2)", [row.id, topic]);

    return row.id;
  };

  const grant = (meeting: string, user: string) => t.admin("insert into public.meeting_access (meeting_id, user_id, granted_by) values ($1, $2, $3)", [meeting, user, u.mgr]);
  const revoke = (meeting: string, user: string) => t.admin("delete from public.meeting_access where meeting_id = $1 and user_id = $2", [meeting, user]);
  const lastAudit = async () =>
    (await t.admin<{ action: string; object_type: string; object_label: string; summary: string; changes: unknown; actor_name: string }>(
      "select action, object_type, object_label, summary, changes, actor_name from public.audit_logs where object_type = 'Akses Rapat' order by id desc limit 1",
    ))[0];
  const accessAuditCount = async () => Number((await t.admin<{ n: string }>("select count(*) n from public.audit_logs where object_type = 'Akses Rapat'"))[0].n);
  /** Everything a Super Admin can read in the audit log, as one string (label, summary, changes, action...). */
  const adminReadsAll = async () =>
    t.as({ id: u.admin }, async (q) => (await q<{ x: string }>("select string_agg(concat_ws(' | ', action, object_type, object_label, summary, changes::text), E'\\n') x from public.audit_logs"))[0].x ?? "");

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin", name: "Admin Sistem" },
      { key: "mgr", role: "manager", name: "Manajer Program", assignments: [[org.PRG, "Manager"]] },
      { key: "staff", role: "staff", name: "Staf Program", assignments: [[org.PRG, "Staff"]] },
      { key: "grantee1", role: "staff", name: "Penerima Satu", assignments: [[org.WKF, "Staff"]] },
      { key: "grantee2", role: "staff", name: "Penerima Dua", assignments: [[org.WKF, "Staff"]] },
      { key: "grantee3", role: "staff", name: "Penerima Tiga", assignments: [[org.WKF, "Staff"]] },
    ]);
    meetings.rahasia = await seedMeeting(SECRET_TITLE, "rahasia", SECRET_TOPIC);
    meetings.umum = await seedMeeting(UMUM_TITLE, "umum");
    meetings.internal = await seedMeeting(INTERNAL_TITLE, "internal");
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  describe("confidential (Rahasia) meetings", () => {
    it("granting access is audited with the neutral label, never the title", async () => {
      const before = await accessAuditCount();

      await grant(meetings.rahasia, u.grantee1);

      expect((await accessAuditCount()) - before).toBe(1); // exactly one audit row per action
      const row = await lastAudit();

      expect(row.object_label).toBe("Rapat Rahasia");
      expect(row.action).toBe("Beri akses rapat");
      expect(row.object_type).toBe("Akses Rapat");
      expect(JSON.stringify(row)).not.toContain(SECRET_TITLE);
      expect(JSON.stringify(row)).not.toContain(SECRET_TOPIC);
    });

    it("revoking access is audited with the neutral label too", async () => {
      const before = await accessAuditCount();

      await revoke(meetings.rahasia, u.grantee1);

      expect((await accessAuditCount()) - before).toBe(1);
      const row = await lastAudit();

      expect(row.object_label).toBe("Rapat Rahasia");
      expect(row.action).toBe("Cabut akses rapat");
      expect(JSON.stringify(row)).not.toContain(SECRET_TITLE);
    });

    it("keeps useful audit information: who received/lost access (summary + changes) and the classification as safe metadata", async () => {
      await grant(meetings.rahasia, u.grantee2);
      const row = await lastAudit();
      const changes = row.changes as { field: string; before: unknown; after: unknown }[];

      expect(row.summary).toContain("Penerima Dua");
      expect(changes).toContainEqual({ field: "pengguna", before: null, after: "Penerima Dua" }); // existing field/shape unchanged
      expect(changes).toContainEqual({ field: "klasifikasi", before: null, after: "rahasia" }); // new safe metadata
      expect(typeof row.actor_name).toBe("string");
      await revoke(meetings.rahasia, u.grantee2);
    });

    it("a Super Admin reading the whole audit log (through RLS) sees neither the secret title nor the secret agenda topic anywhere", async () => {
      await grant(meetings.rahasia, u.grantee3);
      await revoke(meetings.rahasia, u.grantee3);

      const everything = await adminReadsAll();

      expect(everything).toContain("Rapat Rahasia");
      expect(everything).not.toContain(SECRET_TITLE);
      expect(everything).not.toContain(SECRET_TOPIC);
      expect(everything).not.toMatch(/Akuisisi|Pemutusan Hubungan Kerja/);
    });

    it("uses the CURRENT classification: a meeting reclassified to Rahasia is neutral from then on; earlier audit rows are not rewritten", async () => {
      const id = await seedMeeting("Rapat Akan Dirahasiakan Nanti", "internal");

      await grant(id, u.grantee1);
      const early = await lastAudit();

      expect(early.object_label).toBe("Rapat Akan Dirahasiakan Nanti"); // was Internal: label unchanged from the intended old behaviour

      await t.admin("update public.meetings set classification = 'rahasia' where id = $1", [id]);
      await grant(id, u.grantee2);
      expect((await lastAudit()).object_label).toBe("Rapat Rahasia");

      // history is immutable and untouched (audit_logs rejects UPDATE/DELETE even for the owner)
      await expect(t.admin("update public.audit_logs set object_label = 'x' where id = (select max(id) from public.audit_logs)")).rejects.toThrow(/tidak dapat diubah/i);
      expect(Number((await t.admin<{ n: string | number }>("select count(*) n from public.audit_logs where object_label = 'Rapat Akan Dirahasiakan Nanti' and object_type = 'Akses Rapat'"))[0].n)).toBe(1);
    });

    it("when the meeting row no longer exists (access rows removed with their meeting) the label is neutral, never the title", async () => {
      const id = await seedMeeting("Rapat Dihapus Permanen Rahasia", "rahasia");

      await grant(id, u.grantee3);
      await t.admin("delete from public.meetings where id = $1", [id]); // owner-only hard delete cascades to meeting_access
      const row = await lastAudit();

      expect(row.action).toBe("Cabut akses rapat");
      expect(row.object_label).toBe("Rapat");
      expect(JSON.stringify(row)).not.toContain("Dihapus Permanen");
    });
  });

  describe("non-confidential meetings keep their intended behaviour", () => {
    it.each([
      ["Umum", () => meetings.umum, UMUM_TITLE],
      ["Internal", () => meetings.internal, INTERNAL_TITLE],
    ])("%s: the audit label stays the meeting title", async (_name, id, title) => {
      await grant(id(), u.grantee1);
      const given = await lastAudit();

      expect(given.object_label).toBe(title);
      expect(given.action).toBe("Beri akses rapat");
      expect(given.summary).toContain("Penerima Satu");
      expect((given.changes as { field: string }[]).map((c) => c.field)).toEqual(["pengguna", "klasifikasi"]);

      await revoke(id(), u.grantee1);
      expect((await lastAudit()).object_label).toBe(title);
      expect((await lastAudit()).action).toBe("Cabut akses rapat");
    });
  });

  describe("authorization and grants are not weakened", () => {
    it("the trigger function is not executable by clients and keeps SECURITY DEFINER with an empty search_path", async () => {
      const [f] = await t.admin<{ secdef: boolean; cfg: string[] | null; anon: boolean; auth: boolean }>(
        `select p.prosecdef secdef, p.proconfig cfg, has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') auth
           from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'meeting_access_audit'`,
      );

      expect(f.secdef).toBe(true);
      expect(f.cfg).toEqual(['search_path=""']);
      expect(f.anon).toBe(false);
      expect(f.auth).toBe(false);
      const err = await t.asExpectError({ id: u.staff }, "select public.meeting_access_audit()");

      expect(err.message).toMatch(/permission denied/i);
    });

    it("clients still cannot write to meeting_access, and see grants only as grantee or leader (RLS unchanged)", async () => {
      const err = await t.asExpectError({ id: u.mgr }, "insert into public.meeting_access (meeting_id, user_id) values ($1, $2)", [meetings.umum, u.staff]);

      expect(err.message).toMatch(/permission denied/i);
      await grant(meetings.rahasia, u.grantee1);
      const seen = async (who: string) => t.as({ id: u[who] }, async (q) => (await q("select * from public.meeting_access where meeting_id = $1", [meetings.rahasia])).length);

      expect(await seen("grantee1")).toBe(1);
      expect(await seen("mgr")).toBe(1); // the leader
      expect(await seen("staff")).toBe(0);
      await revoke(meetings.rahasia, u.grantee1);
    });

    it("Super Admin gets no access to the confidential meeting through this change", async () => {
      const n = await t.as({ id: u.admin }, async (q) => (await q("select * from public.meetings where id = $1", [meetings.rahasia])).length);

      expect(n).toBe(0);
    });
  });
});

describe("migration 20261119000000 changes ONLY the body of meeting_access_audit()", () => {
  const MIGRATIONS = listMigrations() as { version: string; name: string; sql: string; file: string }[];
  const NEW_VERSION = "20261119000000";
  const fingerprint = async (db: PGlite) =>
    (
      await db.query<Record<string, string | null>>(`
        select
          (select md5(string_agg(p.proname || pg_get_functiondef(p.oid), '|' order by p.proname)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname <> 'meeting_access_audit') other_function_definitions,
          (select md5(string_agg(p.proname || coalesce(p.proacl::text, ''), '|' order by p.proname)) from pg_proc p where p.pronamespace = 'public'::regnamespace) all_function_acls,
          (select p.prosecdef::text || coalesce(array_to_string(p.proconfig, ','), '') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'meeting_access_audit') audit_function_flags,
          (select md5(string_agg(tablename || policyname || cmd || roles::text || coalesce(qual, '') || coalesce(with_check, ''), '|' order by tablename, policyname)) from pg_policies where schemaname = 'public') policies,
          (select md5(string_agg(c.relname || ':' || coalesce(c.relacl::text, '') || ':' || c.relrowsecurity::text, '|' order by c.relname)) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r') table_acls_and_rls,
          (select md5(string_agg(c.relname || g.tgname || pg_get_triggerdef(g.oid), '|' order by c.relname, g.tgname)) from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relnamespace = 'public'::regnamespace and not g.tgisinternal) triggers,
          (select md5(string_agg(table_name || column_name || data_type || is_nullable, '|' order by table_name, ordinal_position)) from information_schema.columns where table_schema = 'public') columns,
          (select md5(prosrc) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'meeting_access_audit') audit_function_body
      `)
    ).rows[0];

  it("everything except the function body is byte-for-byte unchanged (other functions, every ACL, policies, RLS, triggers, columns); the body changes; re-running is idempotent", async () => {
    const db = new PGlite();

    await db.exec(readFileSync(join(process.cwd(), "supabase", "modules", "00-platform", "shim.sql"), "utf8"));
    for (const m of MIGRATIONS.filter((x) => x.version < NEW_VERSION)) await db.exec(m.sql);

    const before = await fingerprint(db);
    const migration = MIGRATIONS.find((x) => x.version === NEW_VERSION)!;

    await db.exec(migration.sql);
    const after = await fingerprint(db);

    const { audit_function_body: bodyBefore, ...restBefore } = before;
    const { audit_function_body: bodyAfter, ...restAfter } = after;

    expect(restAfter).toEqual(restBefore);
    expect(bodyAfter).not.toEqual(bodyBefore);

    await db.exec(migration.sql); // idempotent: CREATE OR REPLACE
    expect(await fingerprint(db)).toEqual(after);
    await db.close();
  }, 120_000);

  it("is forward-only: no DROP/TRUNCATE/ALTER TABLE/DELETE/UPDATE/INSERT outside comments, and it wraps itself in one transaction", () => {
    const sql = MIGRATIONS.find((x) => x.version === NEW_VERSION)!.sql;
    const code = sql.split(/\r?\n/).filter((l) => !l.trim().startsWith("--")).join("\n");

    expect(code).not.toMatch(/\b(drop|truncate|alter\s+table|delete\s+from|update\s+public|insert\s+into)\b/i);
    expect(code).toMatch(/^\s*begin;/im);
    expect(code).toMatch(/^\s*commit;/im);
    expect(code).toContain("public.meeting_label(");
  });

  it("migrations 8, 9 and 10 are untouched (checksums recorded when they were applied to Supabase)", () => {
    const md5 = (file: string) => createHash("md5").update(readFileSync(join(process.cwd(), "supabase", "modules", "05-meetings", "migrations", file))).digest("hex");

    expect(md5("20261116000000_meeting_core_schema.sql")).toBe("e51b3125b3f159e5e68086947b4eeca3");
    expect(md5("20261117000000_meeting_mutations.sql")).toBe("6ce756d823ba8b6fdf2f78f35c40275c");
    expect(md5("20261118000000_meeting_directory.sql")).toBe("dc18dd7c4ad14bf8c8f455f1cdca02a6");
  });
});
