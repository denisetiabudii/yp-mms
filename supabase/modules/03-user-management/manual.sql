-- =====================================================================
-- 03-user-management — manual.sql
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

-- [DIAGNOSTIC] Distribusi peran dan status.
select role, is_active, count(*) from public.profiles group by 1, 2 order by 1, 2;
-- Super Admin aktif (harus selalu >= 1; trigger profiles_keep_super_admin menjaganya).
select id, full_name, employee_no from public.profiles where role = 'super_admin' and is_active;
-- Akun auth tanpa profil (seharusnya kosong).
select u.id, u.email from auth.users u left join public.profiles p on p.id = u.id where p.id is null;

-- [ADMIN] Mengubah peran/status lewat FUNGSI (mencatat audit, mengakhiri sesi) membutuhkan sesi Super Admin; di Editor SQL tiru sesi:
--   select set_config('request.jwt.claim.sub', '<id-super-admin>', true);
--   select set_config('request.jwt.claims', json_build_object('sub', '<id-super-admin>', 'role', 'authenticated', 'iat', extract(epoch from now())::bigint,
--     'session_id', gen_random_uuid(), 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, true);
--   select public.admin_set_user_role('<id-pengguna>', 'manager');   -- [MODIFIES DATA] (jalankan di dalam begin; ... commit;)
-- Perubahan langsung pada tabel (bagian 2 di 01-auth-session/manual.sql) TIDAK menulis audit; pakai fungsi bila jejak dibutuhkan.

-- [MAINTENANCE][DESTRUCTIVE] Hapus akun sepenuhnya (tidak dapat dibatalkan; ditolak bila ada riwayat rapat). Lebih aman: nonaktifkan.
--   select public.admin_delete_user('<id-pengguna>');

-- [RECOVERY] Super Admin terkunci keluar (semua tidak aktif): aktifkan satu akun sebagai pemilik.
--   update public.profiles set is_active = true where id = '<id-super-admin>';   -- [MODIFIES DATA]
