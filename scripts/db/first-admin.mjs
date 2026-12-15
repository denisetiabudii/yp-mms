#!/usr/bin/env node
/**
 * Membuat Super Admin pertama pada database yang masih kosong. CEO diangkat sesudahnya lewat halaman wajib di aplikasi.
 *
 *   npm run db:first-admin -- <berkas-env>
 *
 * Berkas env berisi NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY milik proyek TUJUAN. Email, nama, dan kata sandi ditanyakan
 * di terminal (tidak disimpan ke berkas). Ditolak bila database sudah punya akun apa pun.
 */
import { createInterface } from "node:readline";

import { createClient } from "@supabase/supabase-js";

import { validatePassword } from "../../src/lib/auth/password.ts";

// Berkas env WAJIB disebut, supaya proyek yang sedang dipakai tidak terpilih tanpa sengaja.
if (!process.argv[2]) {
  console.error("Sebutkan berkas env proyek tujuan: npm run db:first-admin -- .env.baru.local");
  process.exit(1);
}
process.loadEnvFile(process.argv[2]);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

const stop = (message) => {
  console.error(message);
  process.exit(1);
};

if (!url || !key) stop("NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY wajib ada di berkas env.");

const terminal = !!process.stdin.isTTY;
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal });
const lines = rl[Symbol.asyncIterator]();
let hidden = false;

// Kata sandi tidak ditampilkan saat diketik.
if (terminal) rl._writeToOutput = (text) => void (hidden ? null : process.stdout.write(text));

async function ask(question, { secret = false } = {}) {
  process.stdout.write(question);
  hidden = secret;
  const { value, done } = await lines.next();
  hidden = false;
  if (secret) process.stdout.write("\n");
  if (done) stop("Masukan terputus.");

  return value.trim();
}

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const existing = await supabase.from("profiles").select("id").limit(1);

if (existing.error) stop(`Database belum siap (migrasi sudah dipasang?): ${existing.error.message}`);
if (existing.data.length > 0) stop("Database sudah punya akun. Tambahkan pengguna lewat aplikasi, bukan skrip ini.");

console.log(`Proyek tujuan: ${url}`);
if ((await ask('Ketik "ya" bila proyek itu benar: ')) !== "ya") stop("Dibatalkan.");

const email = (await ask("Email admin: ")).toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) stop("Email tidak sah.");

const fullName = await ask("Nama lengkap: ");
if (!fullName) stop("Nama wajib diisi.");

const password = await ask("Kata sandi (minimal 10 karakter, huruf dan angka): ", { secret: true });
const problem = validatePassword(password);
if (problem) stop(problem);
if (password !== (await ask("Ulangi kata sandi: ", { secret: true }))) stop("Kata sandi tidak sama.");

const created = await supabase.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });

if (created.error) stop(`Akun gagal dibuat: ${created.error.message}`);

const promoted = await supabase.from("profiles").update({ role: "super_admin", full_name: fullName }).eq("id", created.data.user.id).select("id");

if (promoted.error || promoted.data.length !== 1) stop(`Akun dibuat tetapi belum menjadi Super Admin: ${promoted.error?.message ?? "profil tidak ditemukan"}. Ubah role-nya lewat SQL Editor.`);

console.log(`Selesai: ${email} sekarang Super Admin.`);
console.log("Masuk ke aplikasi dengan akun ini; aplikasi akan meminta Anda mengangkat CEO.");
rl.close();
