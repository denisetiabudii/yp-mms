/**
 * Pustaka sumber basis data berbasis FUNGSI (modul). Sumber kanonik: supabase/modules/<modul>/migrations/*.sql.
 * `supabase/migrations/` (rata, dibutuhkan Supabase CLI) DIHASILKAN dari sumber itu secara deterministik: salinan byte-identik,
 * tidak pernah disunting tangan. Tanpa dependensi npm; hanya modul bawaan Node.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "..", "..");
export const MODULES_DIR = join(ROOT, "supabase", "modules");
export const FLAT_DIR = join(ROOT, "supabase", "migrations");
export const PLATFORM_SHIM_FILE = join(MODULES_DIR, "00-platform", "shim.sql");
export const PREAMBLE_FILE = join(MODULES_DIR, "_verify_preamble.sql");
export const VERIFY_ALL_FILE = join(MODULES_DIR, "verify-all.sql");
export const CATALOG_FILE = join(MODULES_DIR, "migration-catalog.json");
export const INDEX_FILE = join(MODULES_DIR, "MIGRATION_INDEX.md");

export const sha = (text) => createHash("sha256").update(text).digest("hex");
const MIGRATION_NAME = /^(\d{14})_([a-z0-9_]+)\.sql$/;

export function loadModules() {
  const { modules } = JSON.parse(readFileSync(join(MODULES_DIR, "modules.json"), "utf8"));
  const ids = new Set(modules.map((m) => m.id));

  for (const m of modules) for (const d of m.dependsOn) if (!ids.has(d)) throw new Error(`Modul ${m.id} bergantung pada modul tak dikenal ${d}`);

  // Urutan topologis stabil (urutan berkas modules.json untuk yang tidak bergantung).
  const done = new Set();
  const order = [];

  while (order.length < modules.length) {
    const next = modules.find((m) => !done.has(m.id) && m.dependsOn.every((d) => done.has(d)));

    if (!next) throw new Error("Ketergantungan antarmodul melingkar");
    done.add(next.id);
    order.push(next);
  }

  return order;
}

/** Daftar migrasi dari semua modul, urut menurut versi (satu urutan global yang tegas). */
export function listMigrations() {
  const out = [];

  for (const m of loadModules()) {
    const dir = join(MODULES_DIR, m.id, "migrations");

    if (!existsSync(dir)) continue;

    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
      const match = MIGRATION_NAME.exec(file);

      if (!match) throw new Error(`Nama migrasi tidak sah (harus <14 digit>_nama.sql): ${m.id}/${file}`);

      const sql = readFileSync(join(dir, file), "utf8");

      out.push({ version: match[1], name: match[2], file, module: m.id, path: join(dir, file), sql, checksum: sha(sql) });
    }
  }

  out.sort((a, b) => a.version.localeCompare(b.version));

  for (let i = 1; i < out.length; i++) if (out[i].version === out[i - 1].version) throw new Error(`Versi migrasi ganda ${out[i].version}`);

  return out;
}

/** Salin migrasi ke direktori rata. Mode `check`: hanya melaporkan selisih. */
export function assemble({ check = false } = {}) {
  const wanted = new Map(listMigrations().map((m) => [m.file, m.sql]));
  const present = existsSync(FLAT_DIR) ? readdirSync(FLAT_DIR).filter((f) => f.endsWith(".sql")) : [];
  const problems = [];

  for (const [file, sql] of wanted) {
    const p = join(FLAT_DIR, file);

    if (!existsSync(p)) problems.push(`hilang: ${file}`);
    else if (readFileSync(p, "utf8") !== sql) problems.push(`berbeda dari sumber kanonik: ${file}`);
  }

  for (const f of present) if (!wanted.has(f)) problems.push(`berkas liar (tidak ada di modul): ${f}`);

  if (check) return problems;

  mkdirSync(FLAT_DIR, { recursive: true });
  for (const f of present) if (!wanted.has(f)) rmSync(join(FLAT_DIR, f));
  for (const [file, sql] of wanted) writeFileSync(join(FLAT_DIR, file), sql);

  return [];
}

const PREAMBLE_BEGIN = "-- >>> PREAMBLE (dihasilkan oleh scripts/db/modules.mjs dari _verify_preamble.sql; jangan disunting)";
const PREAMBLE_END = "-- <<< PREAMBLE";

export const readPreamble = () => readFileSync(PREAMBLE_FILE, "utf8").trim();

/** Sisipkan preamble kanonik ke setiap verify.sql. Mode `check`: laporkan selisih. */
export function syncPreamble({ check = false } = {}) {
  const block = `${PREAMBLE_BEGIN}\n${readPreamble()}\n${PREAMBLE_END}`;
  const problems = [];

  for (const m of loadModules()) {
    const p = join(MODULES_DIR, m.id, "verify.sql");

    if (!existsSync(p)) {
      problems.push(`verify.sql hilang: ${m.id}`);
      continue;
    }

    const text = readFileSync(p, "utf8");
    const a = text.indexOf(PREAMBLE_BEGIN);
    const b = text.indexOf(PREAMBLE_END);

    if (a < 0 || b < 0) {
      problems.push(`penanda preamble hilang: ${m.id}`);
      continue;
    }

    const next = text.slice(0, a) + block + text.slice(b + PREAMBLE_END.length);

    if (next !== text) {
      if (check) problems.push(`preamble tidak sinkron: ${m.id}`);
      else writeFileSync(p, next);
    }
  }

  return problems;
}

const REPORT_BEGIN = "-- @module-report-begin";
const REPORT_END = "-- @module-report-end";

/** Verifikasi global: satu berkas hasil gabungan verify.sql modul menurut urutan ketergantungan + ringkasan. */
export function buildVerifyAll() {
  const parts = [`-- DIHASILKAN oleh scripts/db/modules.mjs (verify-all). Jangan disunting; sunting verify.sql tiap modul lalu jalankan \`npm run db:sync\`.\n-- Urutan: ${loadModules().map((m) => m.id).join(" -> ")}\n`];
  let first = true;

  for (const m of loadModules()) {
    let text = readFileSync(join(MODULES_DIR, m.id, "verify.sql"), "utf8");
    const a = text.indexOf(PREAMBLE_BEGIN);
    const b = text.indexOf(PREAMBLE_END);

    if (!first && a >= 0 && b >= 0) text = text.slice(0, a) + text.slice(b + PREAMBLE_END.length); // preamble cukup sekali
    first = false;

    const r1 = text.indexOf(REPORT_BEGIN);
    const r2 = text.indexOf(REPORT_END);

    if (r1 >= 0 && r2 >= 0) text = text.slice(0, r1) + text.slice(r2 + REPORT_END.length);

    parts.push(`\n-- ===== ${m.id} =====\n${text.trim()}\n`);
  }

  parts.push(`
-- ===== RINGKASAN GLOBAL =====
-- Status modul: PASS (semua lolos), FAIL (ada yang gagal), PARTIAL (lolos tetapi ada NOT VERIFIED), NOT VERIFIED (tidak ada pemeriksaan yang dapat dijalankan).
select module,
       count(*) filter (where status = 'PASS')         as pass,
       count(*) filter (where status = 'FAIL')         as fail,
       count(*) filter (where status = 'NOT VERIFIED') as not_verified,
       case when count(*) filter (where status = 'FAIL') > 0 then 'FAIL'
            when count(*) filter (where status = 'PASS') = 0 then 'NOT VERIFIED'
            when count(*) filter (where status = 'NOT VERIFIED') > 0 then 'PARTIAL'
            else 'PASS' end as module_status,
       count(*) filter (where kind = 'structure') as structural_checks,
       count(*) filter (where kind = 'behavior')  as behavioral_checks
  from verify_results group by module order by min(n);
`);

  return parts.join("");
}

export function syncVerifyAll({ check = false } = {}) {
  const next = buildVerifyAll();
  const have = existsSync(VERIFY_ALL_FILE) ? readFileSync(VERIFY_ALL_FILE, "utf8") : "";

  if (check) return next === have ? [] : ["verify-all.sql tidak sinkron dengan verify.sql modul"];

  writeFileSync(VERIFY_ALL_FILE, next);

  return [];
}

/* ------------------------------ Indeks migrasi ------------------------------ */

export const loadCatalog = () => JSON.parse(readFileSync(CATALOG_FILE, "utf8"));

/** Prasyarat sebuah migrasi beserta prasyaratnya, urut versi, termasuk dirinya. */
export function closureOf(version) {
  const { migrations } = loadCatalog();
  const seen = new Set();
  const walk = (v) => {
    if (seen.has(v)) return;
    if (!migrations[v]) throw new Error(`Versi tidak ada di katalog: ${v}`);
    seen.add(v);
    for (const need of migrations[v].needs) walk(need);
  };

  walk(version);

  return [...seen].sort();
}

/** Katalog harus mencakup setiap migrasi tepat sekali, tahapnya berurutan menurut versi, dan prasyarat selalu lebih awal. */
export function catalogProblems() {
  const all = listMigrations();
  const { stages, migrations } = loadCatalog();
  const problems = [];
  const staged = stages.flatMap((s) => s.versions);
  const versions = all.map((m) => m.version);

  if (JSON.stringify(staged) !== JSON.stringify(versions)) problems.push("tahap katalog tidak sama dengan urutan migrasi");
  if (Object.keys(migrations).length !== versions.length || !versions.every((v) => migrations[v])) problems.push("daftar migrasi katalog tidak lengkap");
  for (const [v, m] of Object.entries(migrations)) for (const need of m.needs) if (!(need < v) || !migrations[need]) problems.push(`prasyarat tidak sah: ${v} -> ${need}`);

  return problems;
}

export function buildIndex() {
  const byVersion = new Map(listMigrations().map((m) => [m.version, m]));
  const { stages, migrations } = loadCatalog();
  const parts = [
    "# Migration index",
    "",
    "Generated by `npm run db:sync` from `migration-catalog.json` and the module folders. Do not edit by hand.",
    "Install guide: [INSTALL.md](INSTALL.md). Run the migrations in the order below (the version number).",
  ];
  let order = 0;

  for (const stage of stages) {
    parts.push("", `## Stage ${stage.id}: ${stage.title}`, "", stage.why, "", "| Order | Migration file | Group (folder) | Purpose | Needs |", "|---|---|---|---|---|");

    for (const version of stage.versions) {
      const m = byVersion.get(version);

      if (!m) continue;
      order += 1;
      parts.push(`| ${order} | [${m.file}](${m.module}/migrations/${m.file}) | ${m.module} | ${migrations[version]?.purpose ?? ""} | ${(migrations[version]?.needs ?? []).join(", ") || "platform only"} |`);
    }
  }

  return parts.join("\n") + "\n";
}

export function syncIndex({ check = false } = {}) {
  const problems = catalogProblems();

  if (problems.length) return problems;

  const next = buildIndex();
  const have = existsSync(INDEX_FILE) ? readFileSync(INDEX_FILE, "utf8").replace(/\r\n/g, "\n") : "";

  if (check) return next === have ? [] : ["MIGRATION_INDEX.md tidak sinkron"];

  writeFileSync(INDEX_FILE, next);

  return [];
}

/* ------------------------------ Pelaksana migrasi ------------------------------ */

/**
 * Rencana migrasi untuk keadaan terapan `applied` ([{version, checksum}]): yang tertunda, dan masalah (berkas yang sudah
 * diterapkan tetapi isinya berubah, atau versi terapan yang tidak ada di repositori). Murni, dapat diuji.
 */
export function planMigrations(applied) {
  const all = listMigrations();
  const byVersion = new Map(all.map((m) => [m.version, m]));
  const problems = [];

  for (const a of applied) {
    const m = byVersion.get(a.version);

    if (!m) problems.push(`versi terapan tidak ada di repositori: ${a.version}`);
    else if (a.checksum && a.checksum !== m.checksum) problems.push(`isi berubah setelah diterapkan: ${m.file}`);
  }

  const done = new Set(applied.map((a) => a.version));
  const pending = all.filter((m) => !done.has(m.version));
  const lastApplied = [...done].sort().at(-1);

  // Migrasi tertunda yang versinya LEBIH LAMA dari yang terakhir diterapkan = urutan tidak konsisten.
  for (const m of pending) if (lastApplied && m.version < lastApplied) problems.push(`migrasi tertunda lebih lama dari yang terakhir diterapkan: ${m.file}`);

  return { pending, problems };
}

export const META_SQL = `
create schema if not exists yp_meta;
create table if not exists yp_meta.migrations (
  version    text primary key,
  name       text not null,
  module     text not null,
  checksum   text not null,
  applied_at timestamptz not null default now()
);
revoke all on schema yp_meta from public;
`;

/**
 * Jalankan migrasi tertunda lewat pelaksana `exec(sql)` / `query(sql)` (PGlite pada tes, psql pada lingkungan nyata).
 * `baselineThrough`: tandai versi <= nilai ini sebagai SUDAH terapan tanpa menjalankannya (untuk database yang sudah
 * dibangun manual, mis. pratinjau Supabase). Hanya dicatat; tidak ada SQL migrasi yang dijalankan.
 */
/**
 * @param {{ exec: (sql: string) => Promise<void>, query: (sql: string) => Promise<{ version: string, checksum: string }[]> }} executor
 * @param {{ baselineThrough?: string, dryRun?: boolean, platformShim?: boolean }} [options]
 */
export async function migrate(executor, { baselineThrough, dryRun = false, platformShim = false } = {}) {
  // Kontrak platform (peran, skema auth) untuk PostgreSQL biasa. Di Supabase JANGAN dipakai: penyedia sudah menyediakannya.
  if (platformShim && !dryRun) await executor.exec(readFileSync(PLATFORM_SHIM_FILE, "utf8"));

  await executor.exec(META_SQL);

  const rows = await executor.query("select version, checksum from yp_meta.migrations order by version");
  let plan = planMigrations(rows);

  if (plan.problems.length) throw new Error(`Rencana migrasi bermasalah:\n- ${plan.problems.join("\n- ")}`);

  const applied = [];
  const baselined = [];

  for (const m of plan.pending) {
    if (dryRun) continue;

    const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
    const record = `insert into yp_meta.migrations (version, name, module, checksum) values (${q(m.version)}, ${q(m.name)}, ${q(m.module)}, ${q(m.checksum)});`;

    if (baselineThrough && m.version <= baselineThrough) {
      await executor.exec(record);
      baselined.push(m.file);
    } else {
      await executor.exec(m.sql);
      await executor.exec(record);
      applied.push(m.file);
    }
  }

  plan = planMigrations(await executor.query("select version, checksum from yp_meta.migrations order by version"));

  return { applied, baselined, pending: plan.pending.map((m) => m.file) };
}
