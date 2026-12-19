// Membuat akun uji (hanya akun login di Supabase Auth) untuk struktur PRD di database DEV. Penugasan unit/jabatan dibuat oleh skrip SQL pembersihan
// (supabase/data-fixes/20261219_struktur_prd.sql) yang disetujui pemilik. Idempoten: akun yang e-mailnya sudah ada dilewati.
// Kata sandi acak HANYA ditulis ke .local/TEST_ACCOUNTS.local.md (diabaikan Git); tidak pernah dicetak.
// Memerlukan NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY di .env.local.
//
// Pakai:  node scripts/dev/seed-prd-accounts.mjs

import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { PRD_ACCOUNTS } from "./prd-accounts.mjs";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")]),
);
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY wajib ada di .env.local");

const target = ".local/TEST_ACCOUNTS.local.md";

if (!existsSync(target)) throw new Error(".local/TEST_ACCOUNTS.local.md tidak ditemukan");

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const known = new Set();

for (let page = 1; ; page += 1) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });

  if (error) throw new Error(`daftar akun: ${error.message}`);

  data.users.forEach((u) => known.add((u.email ?? "").toLowerCase()));

  if (data.users.length < 200) break;
}

let made = 0;

for (const a of PRD_ACCOUNTS) {
  if (known.has(a.email)) {
    console.log(`lewati (sudah ada): ${a.email}`);
    continue;
  }

  const password = randomBytes(12).toString("base64url") + "!9";
  const { error } = await db.auth.admin.createUser({ email: a.email, password, email_confirm: true, user_metadata: { full_name: a.name } });

  if (error) throw new Error(`buat akun ${a.email}: ${error.message}`);

  appendFileSync(
    target,
    `\n## prd_${a.email.split("@")[0].replace(".", "_")}\n- Role: mengikuti jabatan ${a.position}\n- Full name: ${a.name}\n- Login email: ${a.email}\n- Temporary password: ${password}\n- Organisation unit: ${a.parent ? `${a.node} (di ${a.parent})` : a.node}\n- Position: ${a.position}\n- Account creation status: created (2026-12-19, struktur PRD)\n`,
  );
  made += 1;
  console.log(`dibuat: ${a.email}`);
}

console.log(`selesai: ${made} akun baru (kata sandi ditulis ke ${target}, tidak dicetak)`);
