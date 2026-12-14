import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";

const ROOT = process.cwd();
const MIGRATIONS_DIR = join(ROOT, "supabase", "migrations");

/**
 * Migrations are applied in plain lexical order. The legacy files are prefixed "(1)".."(6)",
 * which sorts before the timestamped files because "(" < "2".
 */
export function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;

export type Identity = { id: string; iat?: number };

/**
 * Klaim JWT berbentuk seperti token Supabase: session_id (UUID, tetap per pengguna) dan amr. Sejak migrasi
 * 20261128000000 sesi tanpa keduanya ditolak.
 */
export function claims(sub: string, iat = Math.floor(Date.now() / 1000) + 10) {
  return JSON.stringify({ sub, role: "authenticated", iat, session_id: `5e551004-${sub.slice(9)}`, amr: [{ method: "password", timestamp: iat }] });
}
export type Query = <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>;

/** `before`: hanya migrasi yang namanya lebih kecil (untuk menguji peningkatan database yang sudah berisi data). */
/**
 * `approvals`: bila true, persetujuan administrasi (M62) ditegakkan seperti di produksi. Bawaannya TIDAK: uji lain memeriksa aturan fungsi administrasi
 * itu sendiri, jadi require_admin_approval() diganti no-op setelah migrasi. Penegakannya diuji di admin-approvals.test.ts.
 */
export async function createTestDb(options: { before?: string; approvals?: boolean; quorum?: boolean; scope?: boolean } = {}) {
  const db = new PGlite();

  await db.exec(readFileSync(join(ROOT, "supabase", "modules", "00-platform", "shim.sql"), "utf8"));

  for (const file of migrationFiles().filter((f) => !options.before || f < options.before)) {
    try {
      await db.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
    }
  }

  if (!options.approvals) {
    await db.exec(`do $$ begin
      if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'require_admin_approval' and pronargs = 2 and proargtypes::text <> '') then
        if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'require_admin_approval' and pg_get_function_identity_arguments(oid) = 'p_action text, p_args jsonb') then
          create or replace function public.require_admin_approval(p_action text, p_args jsonb) returns void language sql as 'select 1';
        end if;
      end if;
    end $$`);
  }

  // Kewajiban tiga pengguna dari induk (M67) hanya diuji di parent-quorum.test.ts; fixture lain membuat rapat tanpa pengguna induk.
  if (!options.quorum) {
    await db.exec(`do $$ begin
      if exists (select 1 from pg_trigger where tgname = 'meetings_parent_quorum') then
        alter table public.meetings disable trigger meetings_parent_quorum;
        alter table public.meeting_participants disable trigger meeting_participants_parent_quorum;
      end if;
    end $$`);
  }

  // Lingkup peserta (M87) diuji di participant-scope.test.ts; fixture lain sengaja mencampur orang dari beberapa unit.
  if (!options.scope) {
    await db.exec(`do $$ begin
      if exists (select 1 from pg_trigger where tgname = 'meeting_participants_scope') then
        alter table public.meeting_participants disable trigger meeting_participants_scope;
      end if;
    end $$`);
  }

  let counter = 0;
  const uuid = () => {
    counter += 1;
    return `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`;
  };

  /** Runs as the database owner (RLS bypassed). Use only for seeding and for reading ground truth. */
  async function admin<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    return (await db.query<T>(sql, params)).rows;
  }

  /**
   * Runs `fn` as the `authenticated` (or `anon` when `who` is null) database role with the JWT
   * claims set exactly like PostgREST does. The transaction is always rolled back, so tests
   * cannot affect one another.
   */
  async function as<T>(who: Identity | null, fn: (q: Query) => Promise<T>): Promise<T> {
    await db.exec("begin");
    try {
      await db.exec(`set local role ${who ? "authenticated" : "anon"}`);

      if (who) {
        const iat = who.iat ?? Math.floor(Date.now() / 1000) + 10;
        await db.query("select set_config('request.jwt.claim.sub', $1, true)", [who.id]);
        await db.query("select set_config('request.jwt.claims', $1, true)", [
          claims(who.id, iat),
        ]);
      }

      const q: Query = async (sql, params = []) => (await db.query(sql, params)).rows as never;

      return await fn(q);
    } finally {
      await db.exec("rollback");
    }
  }

  /** Like `as`, but expects the statement to be rejected and returns the Postgres error. */
  async function asExpectError(
    who: Identity | null,
    sql: string,
    params: unknown[] = [],
  ): Promise<{ message: string; code?: string }> {
    try {
      await as(who, (q) => q(sql, params));
    } catch (error) {
      const e = error as { message: string; code?: string };
      return { message: e.message, code: e.code };
    }
    throw new Error(`Expected the statement to fail but it succeeded: ${sql}`);
  }

  type SeedUser = {
    key: string;
    role?: string;
    active?: boolean;
    name?: string;
    /** [org node id, position name] pairs. */
    assignments?: [string, string][];
  };

  /** Creates auth users + profiles + assignments as the owner. Returns key → user id. */
  async function seedUsers(users: SeedUser[]) {
    const ids: Record<string, string> = {};

    // The "end sessions on profile change" trigger would stamp session_revoked_at on every
    // seeded profile. Its own behaviour is covered by dedicated tests.
    await db.exec("alter table public.profiles disable trigger profiles_end_sessions");
    // Fixtures place accounts in free combinations (legacy-style data); the position rules of 20270103000000 have their own tests.
    await db.exec("do $$ begin if exists (select 1 from pg_trigger where tgname = 'user_assignments_position_guard') then alter table public.user_assignments disable trigger user_assignments_position_guard; end if; end $$");
    await db.exec("do $$ begin if exists (select 1 from pg_trigger where tgname = 'user_assignments_sync_role') then alter table public.user_assignments disable trigger user_assignments_sync_role; end if; end $$");

    for (const u of users) {
      const id = uuid();
      ids[u.key] = id;
      await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [
        id,
        `${u.key}@contoh.test`,
        JSON.stringify({ full_name: u.name ?? u.key }),
      ]);
      await db.query("update public.profiles set role = $2, is_active = $3 where id = $1", [
        id,
        u.role ?? "staff",
        u.active ?? true,
      ]);

      for (const [nodeId, position] of u.assignments ?? []) {
        await db.query(
          `insert into public.user_assignments (user_id, org_node_id, position_id)
           select $1, $2, p.id from public.positions p where p.name = $3`,
          [id, nodeId, position],
        );
      }
    }

    await db.exec("alter table public.profiles enable trigger profiles_end_sessions");
    await db.exec("do $$ begin if exists (select 1 from pg_trigger where tgname = 'user_assignments_position_guard') then alter table public.user_assignments enable trigger user_assignments_position_guard; end if; end $$");
    await db.exec("do $$ begin if exists (select 1 from pg_trigger where tgname = 'user_assignments_sync_role') then alter table public.user_assignments enable trigger user_assignments_sync_role; end if; end $$");
    return ids;
  }

  /** Org node ids keyed by code (units/departments), "GRUP" for the root. */
  async function orgNodes() {
    const rows = await admin<{ id: string; kind: string; code: string | null; name: string }>(
      "select id, kind, code, name from public.org_nodes",
    );
    const by: Record<string, string> = {};
    for (const r of rows) by[r.kind === "grup" ? "GRUP" : (r.code ?? r.name)] = r.id;
    return by;
  }

  return { db, admin, as, asExpectError, seedUsers, orgNodes, uuid };
}

/**
 * Pasang persetujuan yang sudah disetujui (30 menit) untuk sebuah tindakan administrasi atas nama pemohon, sebagai pemilik basis data.
 * Uji tindakan administrasi memakainya karena semua perubahan hak akses oleh Super Admin wajib persetujuan (M62); alur persetujuannya sendiri
 * diuji di admin-approvals.test.ts.
 */
export async function preapprove(q: Query, requester: string, action: string, args: Record<string, unknown>) {
  await q("reset role");
  await q(
    `insert into public.admin_approvals (action, target_user, requested_by, reason, status, decided_at, expires_at, args, scope_nodes, ceo_only, summary)
     select $1, d.target_user, $2, 'Persetujuan uji', 'disetujui', now(), now() + interval '30 minutes', d.args, d.scope_nodes, d.ceo_only, d.summary
       from public.approval_descriptor($1, $3::jsonb) d`,
    [action, requester, JSON.stringify(args)],
  );
}
