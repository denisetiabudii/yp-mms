# Portabilitas Basis Data dan Ketergantungan pada Supabase

Tanggal: 2 Desember 2026. Dasar: pemindaian kode (`src/`) dan migrasi (`supabase/migrations/`).

## Strategi
Supabase adalah lingkungan PostgreSQL nyata **sementara** untuk pengembangan dan pratinjau. Basis data akhir mengikuti infrastruktur hosting yang dipilih nanti (belum ditentukan; jangan berasumsi hosting otomatis menyediakan basis data). Logika SQL ditulis agar dapat dipakai ulang di PostgreSQL biasa; bagian khusus Supabase diidentifikasi di bawah. Tidak ada fungsi Supabase yang berfungsi dihapus.

## Pemisahan lapisan (keadaan saat ini)

| Lapisan | Lokasi | Ketergantungan Supabase | Catatan portabilitas |
|---|---|---|---|
| Logika bisnis aturan rapat (validasi bentuk, pemetaan galat) | `src/lib/meeting-data/write.ts` | Tidak ada | Murni; dapat dipakai di mana pun |
| Direktori, pembaca, pemeriksa ketersediaan | `directory.ts`, `database.ts`, `availability.ts` | Tidak mengimpor Supabase; hanya antarmuka kecil (`from().select()`, `rpc()`) yang diisi pemanggil | Ganti dengan adaptor repositori (SQL langsung/ORM) tanpa mengubah pemetaan dan tes |
| Pembuat klien | `src/lib/supabase/*`, `meeting-data/server.ts`, server actions | `@supabase/ssr`, `@supabase/supabase-js` | Satu titik; ganti dengan koneksi pg + penyedia sesi |
| Autentikasi dan sesi | `src/lib/auth/*`, `src/proxy.ts`, `src/lib/supabase/proxy.ts` | Supabase Auth (JWT, cookie, `auth.users`) | Lihat tabel bawah |
| Otorisasi tingkat data | RLS dan fungsi `can_*` di SQL | `auth.uid()`, `auth.jwt()`, peran `authenticated`/`anon` | Lihat tabel bawah |
| Mode Demo | `src/domain`, `src/data/demo`, `src/components/demo` | **Tidak ada** (dijaga tes) | Tidak terpengaruh migrasi |

## Ketergantungan Supabase dan penggantinya

| Ketergantungan | Fungsi sekarang | Pengganti/adaptasi di hosting akhir |
|---|---|---|
| `auth.uid()` (di SQL: fungsi `can_*`, `write_audit`, `meeting_*`, RLS) | Identitas pemanggil dari klaim JWT `sub` | Bungkus dalam satu fungsi `app.current_user_id()` yang membaca setelan sesi (`current_setting('app.user_id')`) yang diisi lapisan aplikasi per transaksi (`set_config(..., true)`). Cukup mengganti isi satu fungsi; semua fungsi lain memanggilnya. *Belum dilakukan* (menghindari penulisan ulang dini); disarankan sebelum migrasi basis data |
| `auth.jwt() ->> 'iat'` (`is_session_valid`, pencabutan sesi) | Menolak token terbit sebelum `session_revoked_at` | Tabel sesi aplikasi atau claim `iat` yang diteruskan sebagai setelan sesi |
| Peran `authenticated` / `anon`, `GRANT ... TO authenticated`, `REVOKE ... FROM anon` | Pemisahan hak antara pengguna masuk dan anonim | Buat peran aplikasi (`app_user`) dengan hak yang sama; koneksi aplikasi memakai `SET ROLE` atau pengguna basis data terpisah |
| Supabase Auth (`auth.users`, kata sandi, undangan, reset, konfirmasi email) | Akun, login, email; `profiles.id` mereferensi `auth.users` | Penyedia identitas pengganti (mis. Auth.js, Keycloak) dengan tabel pengguna sendiri; pertahankan `profiles.id` sebagai UUID stabil. Migrasi pengguna: ekspor email/hash bila penyedia baru mendukung |
| `handle_new_user()` (trigger pada `auth.users`) | Membuat baris `profiles` saat pengguna dibuat | Panggil logika yang sama dari alur pendaftaran/undangan aplikasi |
| RLS (`ENABLE ROW LEVEL SECURITY`, `CREATE POLICY`) | Penegak akses baca | PostgreSQL standar; portabel penuh asalkan `app.current_user_id()` tersedia |
| RPC PostgREST (`supabase.rpc('meeting_create', …)`) | Memanggil fungsi SQL dari server action | Ganti dengan `SELECT meeting_create(...)` lewat driver; nama dan argumen sama (tes `meeting-write.test.ts` memeriksa kesesuaian nama argumen dengan SQL) |
| Nested select PostgREST di `database.ts` (`meeting_types(code), …`) | Mengambil rapat + peserta + agenda dalam satu permintaan | Ganti `MEETING_SELECT` dengan kueri SQL join; pemetaan `mapMeetingRow` tetap |
| Klien `@supabase/ssr` (cookie sesi) | Menyegarkan sesi di `proxy.ts` | Middleware sesi penyedia baru |
| `supabase/migrations` + MCP/dasbor | Penerapan skema | Berkas SQL biasa dapat dijalankan dengan alat migrasi apa pun (mis. `psql`, Flyway); semua berkas sudah murni PostgreSQL kecuali yang menyebut `auth.*` |
| Ekstensi/fitur platform (pgaudit tersedia, log, advisor, penyimpanan berkas, penyimpanan lampiran) | Pemantauan dan lampiran belum dipakai | Ditentukan oleh hosting akhir; dokumen keamanan mencatat kebutuhan |

Objek SQL yang murni PostgreSQL (portabel apa adanya): enum, tabel, constraint, indeks, trigger, `SECURITY DEFINER` dengan `search_path` kosong, `write_audit`, seluruh `meeting_*`, `assignable_people`, `visible_people`.

## Pekerjaan portabilitas yang sudah dilakukan
- Pembaca, direktori, dan pemeriksa ketersediaan tidak mengimpor pustaka Supabase; mereka menerima klien berbentuk antarmuka kecil (tes memverifikasi tidak ada impor Supabase/Mode Demo).
- Pemetaan baris→model UI, validasi, dan pemetaan galat dipisahkan dari klien dan diuji tanpa jaringan.
- Fungsi SQL memakai identitas hanya dari `auth.uid()` di satu pola yang seragam sehingga satu penggantian dapat mencakup semuanya.
- Fungsi `meeting_*` diuji pada PostgreSQL 17 dalam memori (PGlite) dengan cangkang kecil untuk skema `auth` (`tests/db/supabase-shim.sql`), bukti bahwa logikanya tidak membutuhkan layanan Supabase selain `auth.uid()`/`auth.jwt()`.

## Pekerjaan yang masih diperlukan sebelum pindah ke basis data hosting akhir
1. Pilih hosting dan identifikasi layanan basis data yang tersedia (tidak diasumsikan).
2. Perkenalkan `app.current_user_id()`/`app.current_iat()` dan ganti pemakaian `auth.uid()`/`auth.jwt()` pada fungsi (satu migrasi mekanis; uji ulang `tests/db`).
3. Tentukan penyedia identitas pengganti; rencana migrasi akun, kata sandi, undangan, dan email.
4. Tulis adaptor repositori SQL untuk `ReaderClient`, `DirectoryClient`, dan pemanggilan fungsi; ganti pembuat klien di `server.ts` dan server actions.
5. Peran basis data pengganti `authenticated`/`anon` dan penegakan hak yang sama.
6. Rencana migrasi data dan rekonsiliasi riwayat migrasi (lihat `SUPABASE_PREVIEW_MIGRATION_PLAN.md` §3).
7. Rencana pemantauan, cadangan, dan log pada infrastruktur baru (lihat dokumen simulasi keamanan).
