-- =====================================================================
-- 00-platform — manual.sql
-- Operasi SQL MANUAL untuk fungsi ini. BUKAN sumber kebenaran skema (skema hanya dari migrations/) dan bukan pengganti migrasi.
-- JANGAN dijalankan sekaligus. Jalankan satu blok per kali dan baca kelasnya:
--   [SETUP]       persiapan awal (sebagian besar sudah dilakukan migrasi; di sini hanya pemeriksaan/penyiapan data awal)
--   [ADMIN]       operasi administratif rutin
--   [MAINTENANCE] perbaikan/pemeliharaan data (MENGUBAH DATA; baca WHERE dengan teliti)
--   [DIAGNOSTIC]  kueri baca saja
--   [RECOVERY]    prosedur pemulihan
-- Pernyataan yang MENGUBAH atau MENGHAPUS data diberi label [DESTRUCTIVE] dan dikomentari. Buka komentar hanya bila memang diperlukan.
-- Editor SQL berjalan sebagai pemilik (melewati RLS) dan auth.uid() kosong.
-- =====================================================================

-- [SETUP] Penyedia selain Supabase: terapkan kontrak platform SEBELUM migrasi (sekali per database).
--   node scripts/db/modules.mjs apply --url "$DATABASE_URL" --with-platform-shim
-- Di Supabase JANGAN menerapkan shim: penyedia sudah menyediakan peran dan skema auth.

-- [DIAGNOSTIC] Kontrak platform tersedia?
select rolname from pg_roles where rolname in ('anon', 'authenticated', 'service_role') order by 1;
select to_regclass('auth.users') as auth_users, to_regprocedure('auth.uid()') as auth_uid, to_regprocedure('auth.jwt()') as auth_jwt;
