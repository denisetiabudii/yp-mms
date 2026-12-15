#!/usr/bin/env node
/**
 * CLI basis data berbasis fungsi.
 *   node scripts/db/modules.mjs assemble [--check]   salin migrasi modul -> supabase/migrations (rata, untuk Supabase CLI)
 *   node scripts/db/modules.mjs sync [--check]       sinkronkan preamble verify.sql + hasilkan verify-all.sql
 *   node scripts/db/modules.mjs plan                  cetak urutan migrasi lengkap (lintas modul)
 *   node scripts/db/modules.mjs apply --url <postgres-url> [--with-platform-shim] [--baseline-through <versi>] [--dry-run]
 *        menjalankan urutan migrasi lengkap pada PostgreSQL mana pun lewat `psql` (harus terpasang). Melacak yang sudah
 *        diterapkan di yp_meta.migrations (bukan riwayat Supabase), sehingga aman untuk instalasi baru dan pembaruan.
 */
import { spawnSync } from "node:child_process";

import { META_SQL, assemble, listMigrations, migrate, syncIndex, syncPreamble, syncVerifyAll } from "./lib.mjs";

const [cmd, ...args] = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);

function report(problems, ok) {
  if (problems.length) {
    console.error(problems.map((p) => `- ${p}`).join("\n"));
    process.exit(1);
  }

  console.log(ok);
}

function psqlExecutor(url) {
  const run = (sql, extra = []) => {
    // Berkas migrasi UTF-8; tanpa ini psql di Windows membacanya dengan kode halaman lokal.
    const r = spawnSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-X", "-q", ...extra], { input: sql, encoding: "utf8", env: { ...process.env, PGCLIENTENCODING: "UTF8" } });

    if (r.error) throw new Error(`psql tidak dapat dijalankan: ${r.error.message}`);
    if (r.status !== 0) throw new Error(`psql gagal: ${r.stderr}`);

    return r.stdout;
  };

  return {
    exec: async (sql) => void run(sql),
    query: async (sql) => {
      const out = run(sql, ["-A", "-t", "-F", "|"]).trim();

      return out ? out.split(/\r?\n/).map((l) => { const [version, checksum] = l.split("|"); return { version, checksum }; }) : [];
    },
  };
}

switch (cmd) {
  case "assemble":
    report(assemble({ check: flag("--check") }), flag("--check") ? "migrasi rata sinkron dengan sumber modul" : "migrasi rata dihasilkan");
    break;
  case "sync": {
    const check = flag("--check");

    report([...syncPreamble({ check }), ...syncVerifyAll({ check }), ...syncIndex({ check })], check ? "verify.sql, verify-all.sql, dan indeks migrasi sinkron" : "preamble, verify-all.sql, dan indeks migrasi dihasilkan");
    break;
  }
  case "plan":
    for (const m of listMigrations()) console.log(`${m.version}  ${m.module.padEnd(22)} ${m.name}`);
    break;
  case "apply": {
    const url = opt("--url");

    if (!url) {
      console.error("--url <postgres-url> wajib");
      process.exit(2);
    }

    const result = await migrate(psqlExecutor(url), { baselineThrough: opt("--baseline-through"), dryRun: flag("--dry-run"), platformShim: flag("--with-platform-shim") });

    console.log(JSON.stringify(result, null, 2));
    break;
  }
  case "meta-sql":
    console.log(META_SQL);
    break;
  default:
    console.error("Perintah: assemble | sync | plan | apply | meta-sql");
    process.exit(2);
}
