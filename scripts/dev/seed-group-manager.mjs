// Menyiapkan satu akun uji di database DEV: Manager yang ditugaskan di node GRUP, untuk menguji rapat tingkat grup (M70). Idempoten (dilewati bila sudah ada).
// Kata sandi dibuat acak dan HANYA ditulis ke .local/TEST_ACCOUNTS.local.md (diabaikan Git); tidak pernah dicetak.
// Memerlukan NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY di .env.local.
//
// Pakai:  node scripts/dev/seed-group-manager.mjs

import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")]),
);
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY wajib ada di .env.local");

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const must = (what, { data, error }) => {
  if (error) throw new Error(`${what}: ${error.message}`);

  return data;
};

const account = { key: "mgr_grup", name: "Manager Grup (uji)", email: "manager.grup@yp-mms.test", position: "Manager" };
const group = must("grup", await db.from("org_nodes").select("id").eq("kind", "grup").single());
const position = must("jabatan", await db.from("positions").select("id").eq("name", account.position).single());
const existing = (await db.from("profiles").select("id").ilike("full_name", account.name).maybeSingle()).data;

if (existing) {
  console.log(`lewati (sudah ada): ${account.key}`);
  process.exit(0);
}

const password = randomBytes(12).toString("base64url") + "!9";
const { data, error } = await db.auth.admin.createUser({ email: account.email, password, email_confirm: true, user_metadata: { full_name: account.name } });

if (error) throw new Error(`buat akun: ${error.message}`);

// Role mengikuti jabatan (migrasi 20270104000000): cukup membuat penugasan di node grup.
must("penugasan", await db.from("user_assignments").insert({ user_id: data.user.id, org_node_id: group.id, position_id: position.id }));

const target = ".local/TEST_ACCOUNTS.local.md";

if (!existsSync(target)) throw new Error(".local/TEST_ACCOUNTS.local.md tidak ditemukan");

appendFileSync(target, `\n## ${account.key}\n- Role: ${account.position} (di node grup)\n- Full name: ${account.name}\n- Login email: ${account.email}\n- Temporary password: ${password}\n- Organisation unit: grup (tingkat grup)\n- Account creation status: created (uji rapat tingkat grup, M70)\n`);
console.log("selesai: 1 akun baru (kata sandi ditulis ke .local/TEST_ACCOUNTS.local.md, tidak dicetak)");
