// Alat backup YP-MMS: fungsi bersama. Tanpa dependensi tambahan (Node bawaan + Docker atau alat Postgres lokal).
// Tidak pernah menulis ke database sumber: hanya membaca (transaksi baca-saja).
import { spawn, spawnSync } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const DB_SCHEMAS = ["public", "auth"];
export const SCRATCH_ROLES = ["anon", "authenticated", "service_role", "authenticator", "supabase_auth_admin", "supabase_admin", "dashboard_user", "supabase_storage_admin", "pgbouncer"];

/** Pengaturan dari lingkungan atau berkas .env.backup di akar repo (berkas .env* tidak masuk Git). */
export function loadConfig(overrides = {}) {
  const file = join(process.cwd(), ".env.backup");
  const fromFile = {};

  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);

      if (m) fromFile[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }

  const get = (k, d) => overrides[k] ?? process.env[k] ?? fromFile[k] ?? d;

  return {
    url: get("BACKUP_DATABASE_URL"),
    passphrase: get("BACKUP_PASSPHRASE"),
    dir: get("BACKUP_DIR", join(homedir(), "yp-mms-backup")),
    image: get("BACKUP_PG_IMAGE", "postgres:17-alpine"),
    network: get("BACKUP_DOCKER_NETWORK"),
    maxAgeHours: Number(get("BACKUP_MAX_AGE_HOURS", "30")),
  };
}

export const paths = (cfg) => ({ karantina: join(cfg.dir, "karantina"), sehat: join(cfg.dir, "arsip-sehat") });

export function ensureDirs(cfg) {
  const p = paths(cfg);

  for (const d of [p.karantina, p.sehat]) mkdirSync(d, { recursive: true });

  return p;
}

export function stamp(date = new Date()) {
  const z = (n) => String(n).padStart(2, "0");

  return `${date.getFullYear()}${z(date.getMonth() + 1)}${z(date.getDate())}-${z(date.getHours())}${z(date.getMinutes())}${z(date.getSeconds())}`;
}

/** Tanggal dari nama berkas yp-mms-YYYYMMDD-HHMMSS. */
export function dateOfName(name) {
  const m = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(name);

  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

/* ------------------------------------------------------------------ menjalankan alat Postgres ------------------------------------------------------------------ */

const imageMajor = (cfg) => Number(/postgres:(\d+)/.exec(cfg.image)?.[1] ?? 17);
const localOk = new Map();

/** Alat lokal dipakai hanya bila versinya cukup baru; selain itu lewat Docker. */
function localTool(tool, cfg) {
  if (!localOk.has(tool)) {
    const r = spawnSync(tool, ["--version"], { encoding: "utf8" });
    const major = Number(/(\d+)(?:\.\d+)?/.exec(r.stdout ?? "")?.[0]?.split(".")[0] ?? 0);

    localOk.set(tool, r.status === 0 && major >= imageMajor(cfg));
  }

  return localOk.get(tool);
}

/** Memecah alamat postgresql://user:sandi@host:port/db?sslmode=… menjadi variabel lingkungan libpq (tidak terlihat di daftar proses). */
export function connectionEnv(url) {
  const u = new URL(url);
  const env = { PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username), PGDATABASE: decodeURIComponent(u.pathname.slice(1)) || "postgres" };

  if (u.password) env.PGPASSWORD = decodeURIComponent(u.password);
  if (u.searchParams.get("sslmode")) env.PGSSLMODE = u.searchParams.get("sslmode");

  return env;
}

/**
 * Menjalankan alat Postgres. Alamat database dilewatkan lewat variabel lingkungan (bukan argumen), supaya tidak terlihat
 * di daftar proses. `container`: jalankan di dalam kontainer yang sudah ada (tanpa jaringan).
 */
export function pg(cfg, tool, args, { url, container, input = "pipe" } = {}) {
  const env = { ...process.env };
  let cmd;
  let argv;

  if (container) {
    cmd = "docker";
    argv = ["exec", "-i", container, tool, ...args];
  } else if (localTool(tool, cfg)) {
    if (url) Object.assign(env, connectionEnv(url));
    cmd = tool;
    argv = args;
  } else {
    const conn = url ? connectionEnv(url) : {};

    Object.assign(env, conn);
    cmd = "docker";
    argv = ["run", "--rm", "-i", ...(cfg.network ? ["--network", cfg.network] : []), ...Object.keys(conn).flatMap((k) => ["-e", k]), cfg.image, tool, ...args];
  }

  const child = spawn(cmd, argv, { env, stdio: [input, "pipe", "pipe"], windowsHide: true });
  let err = "";

  child.stderr.on("data", (d) => (err += d));

  const done = new Promise((resolve) => child.on("close", (code) => resolve({ code, stderr: err })));

  return { child, done };
}

/** Menjalankan satu perintah SQL dan mengembalikan keluarannya sebagai teks. */
export async function psql(cfg, query, opts = {}) {
  const { child, done } = pg(cfg, "psql", ["-At", "-q", "-v", "ON_ERROR_STOP=1", ...(opts.container ? ["-U", "postgres", "-d", opts.db ?? "postgres"] : []), "-c", query], opts);
  let out = "";

  child.stdout.on("data", (d) => (out += d));

  const { code, stderr } = await done;

  if (code !== 0) throw new Error(`psql gagal: ${stderr.trim().split("\n").pop()}`);

  return out.trim();
}

/** Sesi psql berumur panjang: dipakai untuk memegang snapshot yang sama dengan pg_dump (hitungan baris dan isi dump sewaktu yang sama). */
export class PsqlSession {
  constructor(cfg, opts) {
    const { child, done } = pg(cfg, "psql", ["-At", "-q", "-v", "ON_ERROR_STOP=1"], opts);

    this.child = child;
    this.done = done;
    this.buffer = "";
    this.waiters = [];
    child.stdout.on("data", (d) => {
      this.buffer += d;
      this.flush();
    });
  }

  flush() {
    for (const w of [...this.waiters]) {
      const at = this.buffer.indexOf(w.marker);

      if (at >= 0) {
        const text = this.buffer.slice(0, at);

        this.buffer = this.buffer.slice(at + w.marker.length).replace(/^\r?\n/, "");
        this.waiters.splice(this.waiters.indexOf(w), 1);
        w.resolve(text.trim());
      }
    }
  }

  query(sql) {
    const marker = `<<AKHIR-${randomBytes(6).toString("hex")}>>`;

    return new Promise((resolve, reject) => {
      this.waiters.push({ marker, resolve });
      this.done.then((r) => r.code !== 0 && reject(new Error(`sesi psql berhenti: ${r.stderr.trim().split("\n").pop()}`)));
      this.child.stdin.write(`${sql};\nselect '${marker}';\n`);
    });
  }

  async close() {
    this.child.stdin.end();

    return this.done;
  }
}

/* ------------------------------------------------------------------ enkripsi berkas ------------------------------------------------------------------ */

// Format: "YPBK1\n" | garam(16) | bingkai*. Bingkai: bendera(1: 0 lanjut / 1 terakhir) | panjang(4) | iv(12) | isi | tag(16).
// Setiap bingkai AES-256-GCM dengan AAD = nomor bingkai + bendera, sehingga bingkai tidak dapat disusun ulang, dibuang, atau dipotong tanpa terdeteksi.
const MAGIC = Buffer.from("YPBK1\n");
const CHUNK = 1024 * 1024;

const keyOf = (pass, salt) => scryptSync(pass, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
const aad = (index, last) => {
  const b = Buffer.alloc(9);

  b.writeBigUInt64BE(BigInt(index), 0);
  b[8] = last ? 1 : 0;

  return b;
};

/** Mengenkripsi aliran. `meta` diisi sha256 dan ukuran isi asli. */
export async function* encryptStream(source, passphrase, meta = {}) {
  const salt = randomBytes(16);
  const key = keyOf(passphrase, salt);
  const hash = createHash("sha256");
  let pending = Buffer.alloc(0);
  let index = 0;
  let size = 0;

  const frame = (data, last) => {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);

    c.setAAD(aad(index++, last));

    const body = Buffer.concat([c.update(data), c.final()]);
    const head = Buffer.alloc(5);

    head[0] = last ? 1 : 0;
    head.writeUInt32BE(body.length, 1);

    return Buffer.concat([head, iv, body, c.getAuthTag()]);
  };

  yield Buffer.concat([MAGIC, salt]);

  for await (const piece of source) {
    hash.update(piece);
    size += piece.length;
    pending = Buffer.concat([pending, piece]);

    while (pending.length > CHUNK) {
      yield frame(pending.subarray(0, CHUNK), false);
      pending = pending.subarray(CHUNK);
    }
  }

  yield frame(pending, true);
  meta.sha256 = hash.digest("hex");
  meta.bytes = size;
}

class Reader {
  constructor(source) {
    this.it = source[Symbol.asyncIterator]();
    this.buf = Buffer.alloc(0);
  }

  async take(n) {
    while (this.buf.length < n) {
      const { value, done } = await this.it.next();

      if (done) throw new Error("berkas terpotong atau rusak");
      this.buf = Buffer.concat([this.buf, value]);
    }

    const out = this.buf.subarray(0, n);

    this.buf = this.buf.subarray(n);

    return out;
  }
}

/** Mendekripsi aliran. Berhenti dengan galat bila kata sandi salah, ada bingkai diubah, disusun ulang, atau dipotong. */
export async function* decryptStream(source, passphrase, meta = {}) {
  const r = new Reader(source);

  if (!(await r.take(MAGIC.length)).equals(MAGIC)) throw new Error("bukan berkas backup YP-MMS");

  const key = keyOf(passphrase, await r.take(16));
  const hash = createHash("sha256");
  let index = 0;
  let size = 0;

  for (;;) {
    const head = await r.take(5);
    const last = head[0] === 1;
    const iv = await r.take(12);
    const body = await r.take(head.readUInt32BE(1));
    const tag = await r.take(16);
    const d = createDecipheriv("aes-256-gcm", key, iv);

    d.setAAD(aad(index++, last));
    d.setAuthTag(tag);

    let plain;

    try {
      plain = Buffer.concat([d.update(body), d.final()]);
    } catch {
      throw new Error("kata sandi salah, atau isi berkas diubah");
    }

    hash.update(plain);
    size += plain.length;
    yield plain;

    if (last) break;
  }

  meta.sha256 = hash.digest("hex");
  meta.bytes = size;
}

/* ------------------------------------------------------------------ tabel dan hitungan baris ------------------------------------------------------------------ */

const quote = (s) => `"${s.replace(/"/g, '""')}"`;

/** Jumlah baris tiap tabel di skema yang dicadangkan, lewat `run(sql)` (sesi snapshot atau sambungan biasa). */
export async function tableCounts(run) {
  const list = await run(`select format('%I.%I', schemaname, tablename) from pg_tables where schemaname in (${DB_SCHEMAS.map((s) => `'${s}'`).join(",")}) order by 1`);
  const counts = {};

  for (const t of list.split(/\r?\n/).filter(Boolean)) {
    const [schema, table] = t.split(".");
    const n = await run(`select count(*) from ${quote(schema.replace(/"/g, ""))}.${quote(table.replace(/"/g, ""))}`);

    counts[t.replace(/"/g, "")] = Number(n);
  }

  return counts;
}

/**
 * Keganjilan dibanding backup sehat terakhir. Hasil kosong = tidak ada. Satu temuan saja membuat salinan baru masuk karantina.
 * Audit Log hanya bertambah, jadi pengurangan hampir pasti tanda masalah.
 */
export function anomalies(previous, now) {
  if (!previous) return [];

  const out = [];
  const before = previous.counts ?? {};

  for (const [table, n] of Object.entries(before)) {
    if (!(table in now)) out.push(`tabel ${table} hilang dari database`);
    else if (table === "public.audit_logs" && now[table] < n) out.push(`Audit Log berkurang: ${n} menjadi ${now[table]}`);
    else if (n >= 20 && now[table] < n * 0.8) out.push(`${table} turun lebih dari 20%: ${n} menjadi ${now[table]}`);
  }

  return out;
}

export const sha256File = (buf) => createHash("sha256").update(buf).digest("hex");

/** Aturan simpan: semua dalam 7 hari terakhir tersisa satu per hari; satu per minggu untuk 4 minggu; satu per bulan untuk 12 bulan. */
export function retention(names, now = new Date()) {
  const dated = names.map((n) => ({ n, d: dateOfName(n) })).filter((x) => x.d).sort((a, b) => b.d - a.d);
  const keep = new Set();
  const seen = new Set();
  const day = 86400000;
  const take = (key, n) => {
    if (!seen.has(key)) {
      seen.add(key);
      keep.add(n);
    }
  };
  const week = (d) => `${d.getFullYear()}-w${Math.floor((d - new Date(d.getFullYear(), 0, 1)) / (7 * day))}`;

  for (const { n, d } of dated) {
    const age = (now - d) / day;
    const dayKey = `d${d.toDateString()}`;
    const weekKey = `w${week(d)}`;
    const monthKey = `m${d.getFullYear()}-${d.getMonth()}`;

    if (age <= 7) take(dayKey, n);
    if (age <= 28) take(weekKey, n);
    if (age <= 366) take(monthKey, n);
  }

  // Salinan terbaru selalu disimpan.
  if (dated[0]) keep.add(dated[0].n);

  return { keep: [...keep], remove: dated.map((x) => x.n).filter((n) => !keep.has(n)) };
}
