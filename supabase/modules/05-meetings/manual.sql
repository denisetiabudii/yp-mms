-- =====================================================================
-- 05-meetings — manual.sql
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

-- [DIAGNOSTIC] Rapat per status/klasifikasi dan peserta per rapat.
select status, classification, count(*) from public.meetings where deleted_at is null group by 1, 2 order by 1, 2;
select m.title, m.status, m.starts_at, count(p.*) as peserta from public.meetings m left join public.meeting_participants p on p.meeting_id = m.id group by m.id order by m.starts_at desc limit 50;
-- Rapat tanpa pimpinan aktif (seharusnya kosong).
select m.id, m.title from public.meetings m join public.profiles p on p.id = m.leader_id where not p.is_active and m.status = 'dijadwalkan';
-- Izin akses eksplisit (rapat Rahasia).
select a.meeting_id, a.user_id, a.created_at from public.meeting_access a order by a.created_at desc limit 50;

-- [ADMIN] Jenis rapat: nonaktifkan, jangan hapus.
--   update public.meeting_types set is_active = false where code = '<kode>';   -- [MODIFIES DATA]

-- [MAINTENANCE] Penghapusan lunak (soft delete) sebuah rapat; baris tetap ada, hilang dari RLS.
--   update public.meetings set deleted_at = now() where id = '<id-rapat>';   -- [MODIFIES DATA]
-- [MAINTENANCE][DESTRUCTIVE] Hapus permanen: TIDAK disediakan (PRD: hapus permanen hanya admin berwenang dan tercatat; kebijakan PD-8 belum diputuskan).

-- [RECOVERY] Memulihkan rapat yang dihapus lunak.
--   update public.meetings set deleted_at = null where id = '<id-rapat>';   -- [MODIFIES DATA]
