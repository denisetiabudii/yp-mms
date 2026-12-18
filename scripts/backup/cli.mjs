#!/usr/bin/env node
// Alat backup YP-MMS. Perintah:
//   backup                      ambil salinan, uji pulih otomatis, masuk arsip sehat atau karantina
//   latihan [berkas]            uji pulih salinan (bawaan: terbaru di arsip sehat) ke database sementara
//   pulihkan <berkas> --ke <alamat>   pulihkan ke database KOSONG (menolak bila public sudah berisi)
//   status                      daftar salinan dan umurnya
//   demo                        peragaan lengkap di database tiruan (butuh Docker)
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { anomalies, connectionEnv, dateOfName, DB_SCHEMAS, decryptStream, encryptStream, ensureDirs, loadConfig, paths, PsqlSession, pg, psql, retention, SCRATCH_ROLES, stamp, tableCounts } from "./lib.mjs";

const ok = (m) => console.log(`  ✓ ${m}`);
const bad = (m) => console.log(`  ✗ ${m}`);
const info = (m) => console.log(`  · ${m}`);
const head = (m) => console.log(`\n${m}`);

const manifestOf = (file) => file.replace(/\.dump\.enc$/, ".manifest.json");
const readJson = (f) => JSON.parse(readFileSync(f, "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function listBackups(dir) {
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".dump.enc")).sort() : [];
}

function latestHealthy(cfg) {
  const dir = paths(cfg).sehat;
  const last = listBackups(dir).at(-1);

  return last ? readJson(manifestOf(join(dir, last))) : null;
}

function need(cfg, ...keys) {
  const names = { url: "BACKUP_DATABASE_URL", passphrase: "BACKUP_PASSPHRASE" };
  const missing = keys.filter((k) => !cfg[k]);

  if (missing.length) {
    console.error(`Pengaturan belum diisi: ${missing.map((k) => names[k]).join(", ")}. Isi di berkas .env.backup (lihat docs/PANDUAN_ALAT_BACKUP.md).`);
    process.exit(1);
  }
}

/* ------------------------------------------------------------------ memeriksa hasil pemulihan ------------------------------------------------------------------ */

/** `run(sql)` mengembalikan keluaran teks dari database yang baru dipulihkan. */
async function verifyRestored(run, manifest, restoreErrors) {
  const checks = [];
  const add = (name, pass, detail = "") => checks.push({ name, pass, detail });

  add("pemulihan tanpa galat", restoreErrors.length === 0, restoreErrors.slice(0, 3).join(" | "));

  const invalid = Number(await run("select count(*) from pg_constraint where contype = 'f' and not convalidated"));

  add("semua relasi (kunci asing) sah", invalid === 0, invalid ? `${invalid} relasi belum sah` : "");

  const now = await tableCounts(run);
  const diff = [];

  for (const [t, n] of Object.entries(manifest.counts)) {
    if (!(t in now)) diff.push(`${t}: hilang`);
    else if (now[t] !== n) diff.push(`${t}: ${n} menjadi ${now[t]}`);
  }

  add(`jumlah baris ${Object.keys(manifest.counts).length} tabel sama dengan sumber`, diff.length === 0, diff.slice(0, 5).join(" | "));

  return checks;
}

/* ------------------------------------------------------------------ database sementara (latihan pulih) ------------------------------------------------------------------ */

async function waitReady(cfg, container) {
  for (let i = 0; i < 60; i++) {
    try {
      await psql(cfg, "select 1", { container });
      await sleep(800);
      await psql(cfg, "select 1", { container });

      return;
    } catch {
      await sleep(1000);
    }
  }

  throw new Error("database sementara tidak kunjung siap");
}

async function restoreInto(cfg, run, file, passphrase) {
  const meta = {};
  const { child, done } = run;

  child.stdin.on("error", () => {});
  await pipeline(Readable.from(decryptStream(createReadStream(file), passphrase, meta)), child.stdin).catch((e) => {
    if (!/EPIPE|premature/i.test(String(e?.message))) throw e;
  });

  const { stderr } = await done;
  // Skema public sudah ada di database baru; itu bukan masalah.
  const errors = stderr.split(/\r?\n/).filter((l) => /error:/i.test(l) && !/schema "public" already exists/i.test(l)).map((l) => l.replace(/^pg_restore: (error: )?/i, "").trim());

  return { meta, errors };
}

/** Menyiapkan database sementara: peran Supabase dan ekstensi persis seperti di sumber (dicatat di manifest). Mengembalikan ekstensi yang dilewati. */
async function prepareScratch(cfg, container, db, manifest) {
  const c = { container, db };
  const skipped = [];

  for (const r of SCRATCH_ROLES) await psql(cfg, `create role ${r} nologin`, { container });

  const available = new Set((await psql(cfg, "select name from pg_available_extensions", { container })).split(/\r?\n/));

  for (const [name, schema] of manifest.extensions ?? []) {
    if (!available.has(name)) {
      skipped.push(name);
      continue;
    }

    if (schema !== "public") await psql(cfg, `create schema if not exists "${schema}"`, c);
    await psql(cfg, `create extension if not exists "${name}" schema "${schema}"`, c);
  }

  return skipped;
}

/** Memulihkan salinan ke database sementara dan memeriksanya. Database sementara selalu dihapus. */
export async function drill(cfg, file, manifest, passphrase = cfg.passphrase) {
  const name = `ypbk-drill-${randomBytes(4).toString("hex")}`;
  const started = Date.now();

  spawnSync("docker", ["run", "-d", "--rm", "--name", name, "-e", "POSTGRES_HOST_AUTH_METHOD=trust", cfg.image], { encoding: "utf8" });

  try {
    await waitReady(cfg, name);

    const c = { container: name };

    await psql(cfg, "create database drill", c);
    await prepareScratch(cfg, name, "drill", manifest);

    const { meta, errors } = await restoreInto(cfg, pg(cfg, "pg_restore", ["-U", "postgres", "-d", "drill", "--no-owner"], c), file, passphrase);
    const checks = await verifyRestored((q) => psql(cfg, q, { ...c, db: "drill" }), manifest, errors);

    checks.unshift({ name: "isi berkas utuh dan sidik jarinya cocok", pass: meta.sha256 === manifest.sha256Plain, detail: "" });

    return { pass: checks.every((x) => x.pass), checks, seconds: Math.round((Date.now() - started) / 1000) };
  } catch (e) {
    return { pass: false, checks: [{ name: "latihan pulih berjalan", pass: false, detail: e.message }], seconds: Math.round((Date.now() - started) / 1000) };
  } finally {
    spawnSync("docker", ["rm", "-f", name], { encoding: "utf8" });
  }
}

function printChecks(checks) {
  for (const c of checks) (c.pass ? ok : bad)(`${c.name}${c.detail ? ` (${c.detail})` : ""}`);
}

/* ------------------------------------------------------------------ backup ------------------------------------------------------------------ */

export async function backup(cfg) {
  need(cfg, "url", "passphrase");

  const dirs = ensureDirs(cfg);
  const previous = latestHealthy(cfg);
  const name = `yp-mms-${stamp()}`;
  const partial = join(dirs.karantina, `${name}.dump.enc.partial`);
  const file = join(dirs.karantina, `${name}.dump.enc`);

  head("1. Mengambil salinan (satu snapshot, hanya membaca)");

  const session = new PsqlSession(cfg, { url: cfg.url });

  await session.query("begin isolation level repeatable read read only");

  const snapshot = await session.query("select pg_export_snapshot()");
  const counts = await tableCounts((q) => session.query(q));
  const version = (await session.query("show server_version")).split(" ")[0];
  const extensions = (await session.query("select extname || '|' || nspname from pg_extension join pg_namespace n on n.oid = extnamespace where extname <> 'plpgsql' order by 1")).split(/\r?\n/).filter(Boolean).map((l) => l.split("|"));

  ok(`snapshot diambil, ${Object.keys(counts).length} tabel dihitung (${Object.values(counts).reduce((a, b) => a + b, 0)} baris)`);

  const dump = pg(cfg, "pg_dump", ["--format=custom", "--compress=6", "--no-owner", ...DB_SCHEMAS.map((s) => `--schema=${s}`), `--snapshot=${snapshot}`], { url: cfg.url });
  const meta = {};

  await pipeline(Readable.from(encryptStream(dump.child.stdout, cfg.passphrase, meta)), createWriteStream(partial));

  const dumped = await dump.done;

  await session.query("commit");
  await session.close();

  if (dumped.code !== 0) {
    rmSync(partial, { force: true });
    bad(`pg_dump gagal: ${dumped.stderr.trim().split("\n").pop()}`);
    process.exitCode = 1;

    return;
  }

  renameSync(partial, file);

  const manifest = { versi: 1, nama: name, dibuat: new Date().toISOString(), serverVersion: version, ukuranAsli: meta.bytes, ukuranTerenkripsi: statSync(file).size, sha256Plain: meta.sha256, extensions, counts, status: "karantina", temuan: [] };

  ok(`terenkripsi ke karantina: ${name}.dump.enc (${(manifest.ukuranTerenkripsi / 1024).toFixed(0)} kB)`);

  head("2. Memeriksa keganjilan dibanding salinan sehat terakhir");

  manifest.temuan = anomalies(previous, counts);
  if (!previous) info("belum ada salinan sehat sebagai pembanding (ini yang pertama)");
  else if (manifest.temuan.length) manifest.temuan.forEach(bad);
  else ok(`tidak ada keganjilan (pembanding: ${previous.nama})`);

  head("3. Latihan pulih ke database sementara");

  const result = await drill(cfg, file, manifest);

  printChecks(result.checks);
  info(`selesai dalam ${result.seconds} detik`);

  const healthy = manifest.temuan.length === 0 && result.pass;

  manifest.status = healthy ? "sehat" : "karantina";
  manifest.hasilLatihan = result.checks;
  writeFileSync(manifestOf(file), JSON.stringify(manifest, null, 2));

  head("4. Keputusan");

  if (healthy) {
    renameSync(file, join(dirs.sehat, `${name}.dump.enc`));
    renameSync(manifestOf(file), join(dirs.sehat, `${name}.manifest.json`));
    ok(`LOLOS: dipindah ke arsip sehat`);

    const { remove } = retention(listBackups(dirs.sehat));

    for (const n of remove) {
      rmSync(join(dirs.sehat, n), { force: true });
      rmSync(manifestOf(join(dirs.sehat, n)), { force: true });
    }

    info(remove.length ? `dirapikan: ${remove.length} salinan lama dibuang sesuai aturan simpan` : "belum ada salinan lama yang perlu dibuang");
  } else {
    bad(`DITAHAN di karantina: ${join(dirs.karantina, `${name}.dump.enc`)}`);
    info("arsip sehat TIDAK disentuh. Periksa temuan di atas, lalu putuskan: buang, atau terima setelah dicek.");
    process.exitCode = 2;
  }
}

/* ------------------------------------------------------------------ latihan, pulihkan, status ------------------------------------------------------------------ */

async function cmdLatihan(cfg, argFile) {
  need(cfg, "passphrase");

  const dir = paths(cfg).sehat;
  const file = argFile ?? (listBackups(dir).at(-1) ? join(dir, listBackups(dir).at(-1)) : null);

  if (!file) return bad("belum ada salinan sehat untuk dilatih");

  head(`Latihan pulih: ${file}`);

  const result = await drill(cfg, file, readJson(manifestOf(file)));

  printChecks(result.checks);
  if (result.pass) ok(`LULUS dalam ${result.seconds} detik`);
  else {
    bad("GAGAL");
    process.exitCode = 2;
  }
}

async function cmdPulihkan(cfg, file, target) {
  need(cfg, "passphrase");

  if (!file || !target) return console.error("pemakaian: pulihkan <berkas> --ke <alamat database tujuan>");

  head(`Memulihkan ${file}`);

  const tables = Number(await psql(cfg, "select count(*) from information_schema.tables where table_schema = 'public'", { url: target }));

  if (tables > 0) {
    bad(`DITOLAK: database tujuan tidak kosong (${tables} tabel di skema public). Pulihkan ke database baru, bukan menimpa.`);
    process.exitCode = 1;

    return;
  }

  ok("database tujuan kosong");

  const manifest = readJson(manifestOf(file));
  const { meta, errors } = await restoreInto(cfg, pg(cfg, "pg_restore", ["--no-owner", "-d", connectionEnv(target).PGDATABASE], { url: target }), file, cfg.passphrase);
  const checks = await verifyRestored((q) => psql(cfg, q, { url: target }), manifest, errors);

  checks.unshift({ name: "isi berkas utuh dan sidik jarinya cocok", pass: meta.sha256 === manifest.sha256Plain, detail: "" });
  printChecks(checks);
  if (checks.every((c) => c.pass)) ok("PEMULIHAN LOLOS. Lanjutkan ke langkah 'pindahkan aplikasi' di rencana tanggap insiden.");
  else {
    bad("PEMULIHAN BERMASALAH. Jangan arahkan aplikasi ke database ini.");
    process.exitCode = 2;
  }
}

function cmdStatus(cfg) {
  const p = paths(cfg);

  head(`Folder backup: ${cfg.dir}`);

  for (const [label, dir] of [["arsip sehat", p.sehat], ["karantina", p.karantina]]) {
    const files = listBackups(dir);

    console.log(`\n  ${label}: ${files.length} salinan`);
    for (const f of files) {
      const age = (Date.now() - dateOfName(f)) / 3600000;

      console.log(`    ${f}  (${age < 48 ? `${age.toFixed(1)} jam` : `${(age / 24).toFixed(1)} hari`} lalu, ${(statSync(join(dir, f)).size / 1024).toFixed(0)} kB)`);
    }
  }

  const last = listBackups(p.sehat).at(-1);
  const age = last ? (Date.now() - dateOfName(last)) / 3600000 : Infinity;

  console.log("");
  if (age > cfg.maxAgeHours) bad(`PERINGATAN: salinan sehat terakhir ${Number.isFinite(age) ? `${age.toFixed(1)} jam` : "belum ada"} (batas ${cfg.maxAgeHours} jam)`);
  else ok(`salinan sehat terakhir ${age.toFixed(1)} jam lalu`);
  if (listBackups(p.karantina).length) bad(`${listBackups(p.karantina).length} salinan menunggu keputusan di karantina`);
}

/* ------------------------------------------------------------------ peragaan ------------------------------------------------------------------ */

const docker = (...a) => spawnSync("docker", a, { encoding: "utf8" });

async function cmdDemo() {
  const root = process.cwd();
  const dir = join(process.env.TEMP ?? "/tmp", `ypbk-demo-${randomBytes(3).toString("hex")}`);
  const net = "ypbk-net";
  const src = "ypbk-demo-source";
  const cfg = loadConfig({ BACKUP_DIR: dir, BACKUP_PASSPHRASE: "kata-sandi-peragaan-bukan-rahasia", BACKUP_DATABASE_URL: `postgresql://postgres@${src}:5432/postgres`, BACKUP_DOCKER_NETWORK: net });
  const run = (sql) => psql(cfg, sql, { container: src });

  console.log("PERAGAAN: database tiruan, tidak menyentuh database Supabase sungguhan.");
  head("Menyiapkan database tiruan (Postgres di Docker + semua migrasi aplikasi)…");
  docker("network", "create", net);
  docker("rm", "-f", src);
  docker("run", "-d", "--rm", "--name", src, "--network", net, "-e", "POSTGRES_HOST_AUTH_METHOD=trust", cfg.image);

  try {
    await waitReady(cfg, src);

    const apply = (file) => {
      const r = spawnSync("docker", ["exec", "-i", src, "psql", "-U", "postgres", "-q", "-v", "ON_ERROR_STOP=1", "-f", "-"], { input: readFileSync(file, "utf8"), encoding: "utf8" });

      if (r.status !== 0) throw new Error(`${file}: ${r.stderr.trim().split("\n").pop()}`);
    };

    apply(join(root, "supabase", "modules", "00-platform", "shim.sql"));

    const files = readdirSync(join(root, "supabase", "migrations")).filter((f) => f.endsWith(".sql")).sort();

    for (const f of files) apply(join(root, "supabase", "migrations", f));
    ok(`${files.length} migrasi diterapkan`);

    for (let i = 1; i <= 40; i++) await run(`insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'peragaan${i}@contoh.test', '{"full_name":"Pengguna Peragaan ${i}"}')`);

    ok(`data contoh dimasukkan: ${await run("select count(*) from auth.users")} akun`);

    head("═══ LANGKAH 1: backup pertama ═══");
    await backup(cfg);

    head("═══ LANGKAH 2: backup kedua, tidak ada yang berubah ═══");
    await sleep(1100);
    await backup(cfg);

    head("═══ LANGKAH 3: SERANGAN. Penyerang menghapus 60% akun lewat jalur belakang ═══");
    await run("delete from auth.users where email in (select email from auth.users order by email limit 24)");
    ok(`akun sekarang: ${await run("select count(*) from auth.users")} (tadinya 40)`);

    head("═══ LANGKAH 4: backup berikutnya (jadwal berjalan seperti biasa, belum ada yang sadar) ═══");
    await sleep(1100);
    await backup(cfg);
    cmdStatus(cfg);

    head("═══ LANGKAH 5: dipulihkan dari salinan sehat TERAKHIR ke database baru yang kosong ═══");
    process.exitCode = 0;

    const target = "ypbk-demo-target";

    docker("rm", "-f", target);
    docker("run", "-d", "--rm", "--name", target, "--network", net, "-e", "POSTGRES_HOST_AUTH_METHOD=trust", cfg.image);
    await waitReady(cfg, target);

    const healthy = listBackups(paths(cfg).sehat).at(-1);

    await prepareScratch(cfg, target, "postgres", readJson(manifestOf(join(paths(cfg).sehat, healthy))));
    const targetUrl = `postgresql://postgres@${target}:5432/postgres`;

    await cmdPulihkan({ ...cfg, url: targetUrl }, join(paths(cfg).sehat, healthy), targetUrl);
    info(`akun di database pulihan: ${await psql(cfg, "select count(*) from auth.users", { container: target })} (kembali utuh)`);

    head("═══ LANGKAH 6: coba memulihkan ke database yang sudah berisi ═══");
    await cmdPulihkan(cfg, join(paths(cfg).sehat, healthy), targetUrl);
    process.exitCode = 0;
    docker("rm", "-f", target);

    head("═══ LANGKAH 7: salinan dirusak satu byte, lalu dilatih ═══");

    const evil = join(paths(cfg).sehat, healthy);
    const buf = readFileSync(evil);

    buf[Math.floor(buf.length / 2)] ^= 1;
    writeFileSync(evil, buf);
    await cmdLatihan(cfg, evil);
    process.exitCode = 0;
  } finally {
    docker("rm", "-f", src);
    docker("network", "rm", net);
    rmSync(dir, { recursive: true, force: true });
    console.log("\nPeragaan selesai. Database tiruan dan folder sementara sudah dihapus.");
  }
}

/* ------------------------------------------------------------------ pintu masuk ------------------------------------------------------------------ */

const [cmd, ...rest] = process.argv.slice(2);

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const cfg = loadConfig();
  const flag = (n) => (rest.includes(n) ? rest[rest.indexOf(n) + 1] : undefined);

  try {
    if (cmd === "backup") await backup(cfg);
    else if (cmd === "latihan") await cmdLatihan(cfg, rest[0]);
    else if (cmd === "pulihkan") await cmdPulihkan(cfg, rest[0], flag("--ke"));
    else if (cmd === "status") cmdStatus(cfg);
    else if (cmd === "demo") await cmdDemo();
    else console.log("Perintah: backup | latihan [berkas] | pulihkan <berkas> --ke <alamat> | status | demo");
  } catch (e) {
    console.error(`\nGagal: ${e.message}`);
    process.exitCode = 1;
  }
}
