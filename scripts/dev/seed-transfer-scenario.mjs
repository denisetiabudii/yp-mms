// Menyiapkan data uji skenario mutasi personel antar unit (Tahap H) di database DEV: dua unit uji, Super Admin Unit A dan B, Direktur A dan B,
// tiga Manager di Unit A, dan staf di Unit B tanpa Manager. Idempoten (yang sudah ada dilewati). Kata sandi dibuat acak dan HANYA ditulis ke
// .local/TEST_ACCOUNTS.local.md (diabaikan Git); tidak pernah dicetak. Memerlukan NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY di .env.local.
//
// Pakai:  node scripts/dev/seed-transfer-scenario.mjs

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

const UNITS = [
  { name: "[UJI-H] Unit A", code: "UHA" },
  { name: "[UJI-H] Unit B", code: "UHB" },
];
const DEPTS = [{ name: "[UJI-H] Departemen A1", code: "UHAD", unit: "UHA" }];

// Akun: kunci, nama, e-mail, node (kode), jabatan, Super Admin Unit (node cakupan) atau tidak.
const ACCOUNTS = [
  { key: "sa_unit_a", name: "Admin Unit A (uji)", email: "admin.unit.a@yp-mms.test", admin: "UHA" },
  { key: "sa_unit_b", name: "Admin Unit B (uji)", email: "admin.unit.b@yp-mms.test", admin: "UHB" },
  { key: "dir_unit_a", name: "Direktur Unit A (uji)", email: "direktur.unit.a@yp-mms.test", node: "UHA", position: "Direktur" },
  { key: "dir_unit_b", name: "Direktur Unit B (uji)", email: "direktur.unit.b@yp-mms.test", node: "UHB", position: "Direktur" },
  { key: "mgr_a1", name: "Manager A1 (uji)", email: "manager.a1@yp-mms.test", node: "UHAD", position: "Manager" },
  { key: "mgr_a2", name: "Manager A2 (uji)", email: "manager.a2@yp-mms.test", node: "UHAD", position: "Manager" },
  { key: "mgr_a3", name: "Manager A3 (uji)", email: "manager.a3@yp-mms.test", node: "UHAD", position: "Manager" },
  { key: "staff_b", name: "Staf Unit B (uji)", email: "staf.unit.b@yp-mms.test", node: "UHB", position: "Staff" },
];

const group = must("grup", await db.from("org_nodes").select("id").eq("kind", "grup").single());
const positions = Object.fromEntries(must("jabatan", await db.from("positions").select("id, name")).map((p) => [p.name, p.id]));
const nodeId = {};

for (const u of UNITS) {
  const found = (await db.from("org_nodes").select("id").eq("code", u.code).maybeSingle()).data;

  nodeId[u.code] = found?.id ?? must(`unit ${u.code}`, await db.from("org_nodes").insert({ parent_id: group.id, kind: "unit", name: u.name, code: u.code }).select("id").single()).id;
}

for (const d of DEPTS) {
  const found = (await db.from("org_nodes").select("id").eq("code", d.code).maybeSingle()).data;

  nodeId[d.code] = found?.id ?? must(`departemen ${d.code}`, await db.from("org_nodes").insert({ parent_id: nodeId[d.unit], kind: "departemen", name: d.name, code: d.code }).select("id").single()).id;
}

const created = [];

for (const a of ACCOUNTS) {
  const existing = (await db.from("profiles").select("id").ilike("full_name", a.name).maybeSingle()).data;

  if (existing) {
    console.log(`lewati (sudah ada): ${a.key}`);
    continue;
  }

  const password = randomBytes(12).toString("base64url") + "!9";
  const { data, error } = await db.auth.admin.createUser({ email: a.email, password, email_confirm: true, user_metadata: { full_name: a.name } });

  if (error) throw new Error(`buat akun ${a.key}: ${error.message}`);

  const id = data.user.id;

  if (a.admin) {
    must("peran SA", await db.from("profiles").update({ role: "super_admin" }).eq("id", id));
    must("cakupan SA", await db.from("admin_scopes").insert({ user_id: id, org_node_id: nodeId[a.admin] }));
  } else {
    // Role mengikuti jabatan (migrasi 20270104000000): cukup membuat penugasannya.
    must("penugasan", await db.from("user_assignments").insert({ user_id: id, org_node_id: nodeId[a.node], position_id: positions[a.position] }));
  }

  created.push({ ...a, password });
}

if (created.length > 0) {
  const target = ".local/TEST_ACCOUNTS.local.md";
  const blocks = created.map((a) => `\n## ${a.key}\n- Role: ${a.admin ? "super_admin (Super Admin Unit)" : a.position}\n- Full name: ${a.name}\n- Login email: ${a.email}\n- Temporary password: ${a.password}\n- Organisation unit: ${a.admin ? `[UJI-H] cakupan ${a.admin}` : a.node}\n- Account creation status: created (skenario mutasi, Tahap H)\n`);

  if (!existsSync(target)) throw new Error(".local/TEST_ACCOUNTS.local.md tidak ditemukan");
  appendFileSync(target, blocks.join(""));
}

console.log(`selesai: ${created.length} akun baru (kata sandi ditulis ke .local/TEST_ACCOUNTS.local.md, tidak dicetak); unit: ${Object.keys(nodeId).join(", ")}`);
