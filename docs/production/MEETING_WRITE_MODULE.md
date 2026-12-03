# Modul Produksi 1: Jalur Tulis Rapat (buat, ubah, batalkan, peserta, kehadiran)

Tanggal: 2 Desember 2026.

## Status (dibedakan tegas)

| Hal | Status |
|---|---|
| Migrasi `supabase/migrations/20261117000000_meeting_mutations.sql` | **Disiapkan lokal. BELUM diterapkan** ke Supabase mana pun |
| Migrasi 8 (`20261116000000_meeting_core_schema.sql`, prasyarat) | Ada di repositori, **BELUM diterapkan** ke database live (diverifikasi 2 Des 2026: tidak ada tabel rapat, tidak ada `can_view_meeting`) |
| Migrasi 1–7 | Sudah diterapkan manual di live (7 tabel; `admin_log_audit_export` ada). Riwayat migrasi Supabase **kosong**, jadi riwayat belum direkonsiliasi (tidak diperbaiki di sini) |
| Fungsi database dan tes PGlite (34 tes) | Diimplementasikan dan **diuji lokal** pada PostgreSQL 17 dalam memori |
| Server Action dan pembantu (`src/app/(dashboard)/meetings/actions.ts`, `src/lib/meeting-data/write.ts`) | Diimplementasikan dan diuji lokal (9 tes). **Belum dapat berjalan nyata** sebelum migrasi 8 dan 9 diterapkan |
| Migrasi 10 `20261118000000_meeting_directory.sql` (direktori orang) | **Disiapkan lokal, BELUM diterapkan**; 10 tes PGlite |
| Direktori (organisasi, jenis rapat, orang berdasarkan ID), pembaca rapat berbasis database, pemeriksa ketersediaan | Diimplementasikan dan diuji lokal (14 tes dengan klien tiruan); **belum diuji pada PostgREST/Supabase nyata** |
| UI produksi: formulir buat rapat (`production-meeting-form.tsx`) dan kontrol batalkan/kehadiran pada detail rapat | Diimplementasikan; aktif OTOMATIS hanya bila objek database ada (migrasi 8 + 10); sebelum itu perilaku lama tidak berubah. Belum diuji end-to-end pada database nyata. Ubah rapat dan editor peserta di UI belum ada (aksinya ada) |
| Mode Demo | Tidak berubah; tidak mengimpor jalur tulis produksi (dijaga tes) |

## Mengapa modul ini

Jalur baca (migrasi 8) sudah ada tetapi tanpa jalur tulis: tanpa itu rapat tidak dapat dibuat di database. Persyaratan jelas dari PRD (M-02, M-05, M-06, M-08, M-09, M-10, M-11), memakai fondasi yang sudah ada (sesi, `write_audit`, `my_org_scope`, RLS baca), dan memberi pola yang dipakai ulang modul berikutnya (notulen, tindak lanjut): fungsi `SECURITY DEFINER` dengan `search_path` kosong, identitas dari `auth.uid()`, validasi dan audit dalam satu transaksi, `row_version`, `created_request_id`.

## Yang diimplementasikan (migrasi 9)

- Kolom tambahan pada `meetings`: `moderator_id`, `row_version` (naik otomatis tiap UPDATE), `created_request_id` (unik; idempotensi).
- `can_create_meeting_at(node)` dan `can_manage_meeting(rapat)`: sesi valid, peran pengelola (INTERIM), cakupan meliputi node.
- `meeting_create`: satu transaksi untuk rapat, peserta (pimpinan, notulis, moderator otomatis menjadi peserta), agenda berurutan, dan audit; idempoten per `request_id`.
- `meeting_update`: hanya rapat Dijadwalkan; versi lama ditolak (SQLSTATE 40001); alasan wajib bila jadwal/klasifikasi berubah; audit berisi perubahan.
- `meeting_cancel`: alasan ≥ 5 karakter; konsisten dengan constraint tabel.
- `meeting_set_roster`: pengelola; pimpinan, notulis, moderator tidak dapat dikeluarkan; kehadiran peserta yang tetap ada dipertahankan.
- `meeting_set_attendance`: peserta mengisi dirinya sendiri; notulis rapat dan pengelola dapat mengisi siapa pun; status divalidasi `app_settings.attendance_statuses`.
- Audit Rapat Rahasia memakai label netral "Rapat Rahasia" (judul tidak masuk audit log yang dibaca Super Admin).
- Klien tidak memiliki hak tulis langsung pada tabel rapat; `anon` tidak dapat mengeksekusi fungsi.

## Cakupan otorisasi dan RLS (diuji)

Diuji sebagai peran `authenticated` dengan klaim JWT: pengelola dalam cakupan berhasil; staf, notulis, CEO, Super Admin, pengguna tanpa penugasan ditolak (42501); pengelola di luar cakupan atau di node grup ditolak; rapat yang tidak terlihat memberi "tidak ditemukan" (P0002); tulis langsung ke tabel dan eksekusi oleh `anon` ditolak (permission denied); pembuatan atomik (galat agenda tidak meninggalkan baris apa pun); idempotensi; validasi 22023 untuk semua aturan; rapat yang dibatalkan terkunci.

## Keputusan bisnis yang TIDAK diselesaikan

| Hal | Perlakuan di migrasi 9 |
|---|---|
| Format nomor rapat (PRD §20.2 #4) | `meeting_number` tetap NULL |
| Siapa boleh membuat rapat (derived #11) | **INTERIM** direktur_unit, manager, kepala_divisi dalam cakupan (sama dengan demo); mudah diubah di dua fungsi |
| Izin akses pembuat rapat Rahasia (derived #16) | Tidak dibuat otomatis; pembuat wajib terlibat, bila tidak ditolak (fail-closed) |
| Batas unit peserta (PD-10) | Tidak dibatasi; syaratnya hanya pengguna aktif |
| Rapat "Sampai Selesai" (derived #18) | Tidak didukung; `ends_at` wajib |
| Peserta tamu (N1), catatan ketidakhadiran (privasi), lampiran, notifikasi | Di luar modul ini |
| Jendela waktu pengisian kehadiran (N4) | Tidak ada jendela (hanya rapat dibatalkan yang terkunci) |

## Hambatan teknis (tepat)

1. **Migrasi 8 dan 9 belum diterapkan** dan tidak boleh diterapkan tanpa persetujuan. Catatan terdokumentasi sebelumnya: jangan menerapkan migrasi 8 sebelum N1, N10, dan #18 dijawab; migrasi 9 menambah, tidak mengubah, objek migrasi 8.
2. **Verifikasi nyata**: direktori, pembaca, dan formulir sudah ada tetapi baru diuji dengan klien tiruan dan PGlite. Aktivasi otomatis bergantung pada migrasi 8 dan 10 (dan 9 untuk aksi tulis) pada proyek Supabase; lihat `SUPABASE_PREVIEW_MIGRATION_PLAN.md`. Halaman lain (kalender, arsip, dasbor, notulen) masih memakai data dummy untuk notulen/tugas.
3. Konkurensi nyata tidak dapat dibuktikan di PGlite (satu koneksi); perlu PostgreSQL atau staging.
4. Riwayat migrasi Supabase kosong: rekonsiliasi diperlukan sebelum `supabase db push`.

## Langkah berikutnya (urut)

1. Persetujuan penerapan migrasi 8 + 9 ke staging (bukan live) dan jalankan `tests/db` terhadap staging.
2. Daftar orang berbasis ID untuk formulir (`assignable_people`) setelah PD-10 diputuskan.
3. `MeetingQueries` berbasis Supabase (RLS menentukan baris) dan penggantian satu titik pilihan di `getMeetingQueries()` setelah migrasi aktif.
4. Hubungkan formulir produksi ke `createMeetingAction` (dengan `requestId` per pengiriman).
