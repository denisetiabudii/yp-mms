-- =====================================================================
-- 04-audit-security — manual.sql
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

-- [DIAGNOSTIC] Aktivitas audit terbaru dan ringkasan per jenis objek.
select at, actor_name, action, object_type, object_label, summary from public.audit_logs order by id desc limit 50;
select object_type, action, count(*) from public.audit_logs group by 1, 2 order by 3 desc;
-- Keutuhan: nomor id tidak boleh berlubang kecuali karena transaksi dibatalkan (identitas tidak dikembalikan saat rollback).
select min(id), max(id), count(*) from public.audit_logs;
-- Trigger tahan-ubah aktif?
select tgname, tgenabled from pg_trigger where tgrelid = 'public.audit_logs'::regclass and not tgisinternal;

-- [RECOVERY] Trigger tahan-ubah DIMATIKAN oleh pemilik tabel adalah indikasi manipulasi: selidiki, bandingkan dengan salinan di luar basis data.
-- [MAINTENANCE][DESTRUCTIVE] Audit sengaja TIDAK dapat diubah/dihapus. Tidak ada pernyataan perbaikan di sini. Kebijakan retensi: modul 09-archive-retention (belum ada).
