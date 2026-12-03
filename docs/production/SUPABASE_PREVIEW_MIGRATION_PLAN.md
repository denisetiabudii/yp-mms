# Rencana Eksekusi Migrasi 8, 9, 10 pada Proyek Supabase (lingkungan pratinjau sementara)

Tanggal: 2 Desember 2026. **STATUS: RENCANA. TIDAK ADA YANG DITERAPKAN. Menunggu persetujuan eksplisit.**

Strategi: Supabase hanyalah lingkungan PostgreSQL nyata sementara untuk pengembangan, pratinjau, dan uji integrasi; bukan basis data akhir. Basis data akhir mengikuti infrastruktur hosting yang dipilih (belum ditentukan). Lihat `PORTABILITY_AND_SUPABASE_DEPENDENCIES.md`.

## 1. Identitas proyek (diverifikasi hanya-baca, 2 Des 2026)

| Pemeriksaan | Hasil |
|---|---|
| URL proyek yang tersambung ke alat | `https://lilwtmuciqsaftoysama.supabase.co` (ref `lilwtmuciqsaftoysama`) |
| Cocok dengan catatan serah terima (`docs/SESSION_HANDOFF.md`) | Ya, ref sama |
| Mesin | PostgreSQL 17.11 |
| Apakah ini proyek "staging" terpisah? | **TIDAK terbukti.** Berisi 2 profil, 23 baris audit, 14 node organisasi (data nyata awal). Ini kemungkinan satu-satunya proyek. Pemilik proyek menyatakannya dipakai sebagai lingkungan pratinjau; **perlu konfirmasi eksplisit** bahwa penerapan ke proyek ini diterima dan bahwa tidak ada pengguna produksi sungguhan di dalamnya |

Gerbang 0 (sebelum apa pun): pemilik proyek mengonfirmasi tertulis ref `lilwtmuciqsaftoysama` sebagai target yang diizinkan. Jangan berasumsi proyek terisolasi.

## 2. Baseline basis data (diverifikasi hanya-baca)

- 7 tabel `public`, semua RLS aktif: `profiles`(2), `login_attempts`(2), `org_nodes`(14), `positions`(6), `user_assignments`(2), `app_settings`(5), `audit_logs`(23). Tipe: `app_role`, `org_kind`.
- Tidak ada tabel rapat, tidak ada `can_view_meeting`; tidak ada satu pun objek yang akan dibuat migrasi 8–10 (**uji tabrakan nama: 0 baris** untuk 22 nama fungsi baru).
- Fungsi prasyarat ada dan bersignature sama dengan yang dipakai migrasi: `write_audit(text,text,text,text,jsonb)`, `my_org_scope() setof uuid`, `my_role() app_role`, `is_session_valid()`, `is_active_user()`, `is_super_admin()`, `set_updated_at()`.
- `app_settings.attendance_statuses` = 7 status (dipakai trigger peserta). Trigger profil: `profiles_end_sessions`, `profiles_keep_super_admin`, `profiles_set_updated_at`.
- Migrasi 1–7 sudah diterapkan manual (fungsi migrasi 7 `admin_log_audit_export` ada). **Skema `supabase_migrations` tidak ada**: riwayat Supabase kosong karena tidak ada yang pernah memakai CLI/`apply_migration`, bukan karena basis data kosong.

## 3. Rekonsiliasi riwayat migrasi

Masalah: (a) riwayat kosong; (b) nama berkas 1–6 tidak sesuai format CLI (`(1)…`, `(2)login_attemps.sql`, `(4)20261112000000 org structure.sql`); (c) migrasi 7 belum ada di Git.

| Opsi | Isi | Risiko | Rekomendasi |
|---|---|---|---|
| A. Terapkan 8, 9, 10 manual (SQL Editor/`execute_sql`), TANPA `db push` | Tiap berkas sudah dibungkus `begin; … commit;`, jadi gagal = batal seluruhnya | Riwayat tetap kosong; harus dicatat manual | **Ya, untuk tahap pratinjau** |
| B. `supabase db push` | CLI membuat riwayat dan mencoba menerapkan SEMUA berkas lokal | **Berbahaya:** akan mencoba menerapkan ulang migrasi 1–7 yang sudah ada (galat atau perubahan tak diinginkan) | Jangan |
| C. Ganti nama berkas ke `<timestamp>_nama.sql` lalu `migration repair --status applied` untuk 1–7, lalu `db push` hanya 8–10 | Riwayat rapi | Mengubah nama berkas pemilik (perubahan repositori) dan perlu akses DB/CLI | Tahap lanjut, setelah A berhasil dan nama basis data akhir ditentukan |

Aturan: tidak ada reset, tidak ada `DROP`, tidak ada `migration repair` tanpa persetujuan.

## 4. Urutan eksekusi dan ketergantungan

1. `20261116000000_meeting_core_schema.sql` (membuat tipe, tabel, fungsi hak, RLS baca; butuh `org_nodes`, `profiles`, `app_settings`, `audit_logs`, `write_audit`, `is_session_valid`, `my_org_scope`, `my_role`, `set_updated_at`).
2. `20261117000000_meeting_mutations.sql` (butuh langkah 1: kolom tambahan pada `meetings`, `can_view_meeting`, `meeting_participants_guard`).
3. `20261118000000_meeting_directory.sql` (butuh langkah 1 dan 2: `can_view_meeting`, `meetings.moderator_id`).
Setiap berkas dijalankan SENDIRI dalam satu transaksi; hentikan bila ada galat; verifikasi setelah masing-masing.

Pemeriksaan keamanan SQL (dipindai 2 Des 2026): **tidak ada** `DROP`, `TRUNCATE`, atau `ALTER` pada objek yang sudah ada. Satu-satunya `DELETE` adalah di dalam `meeting_set_roster` (saat dijalankan pengguna, hanya pada baris peserta rapat). `INSERT` hanya data awal 5 jenis rapat ke tabel baru. `CREATE OR REPLACE FUNCTION` hanya pada nama baru; **gerbang pra-eksekusi**: kueri tabrakan nama harus 0 baris tepat sebelum menerapkan (karena `CREATE OR REPLACE` diam-diam akan menimpa fungsi bernama sama).

## 5. Risiko

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Proyek ternyata dipakai pengguna nyata | Fitur rapat mendadak aktif; halaman produksi berganti dari dummy ke database (`getMeetingQueries` mendeteksi objek) | Gerbang 0; terapkan di luar jam kerja; siapkan rollback |
| Halaman lain masih memakai data dummy (kalender, arsip, dasbor, notulen) dan kunci rapat berupa slug | Setelah modul aktif, rapat database tidak punya notulen/tugas di modul itu (kosong, tidak crash) | Dicatat sebagai keterbatasan; modul berikutnya |
| `profiles` hanya terbaca pemilik | Nama peserta hanya lewat `visible_people()` (migrasi 10) | Tanpa migrasi 10, `detectMeetingModule` mengembalikan "belum diaktifkan" dan perilaku lama dipertahankan |
| RLS/fungsi tidak teruji pada PostgREST sungguhan | Perbedaan dibanding PGlite | Pengujian integrasi nyata (§7) sebelum dianggap siap |
| Konkurensi | Tidak terbukti di PGlite | Uji paralel (§7) |
| Perilaku interim (MW-1, MW-2, MW-3, MW-5) tertanam | Aturan belum disetujui manajemen | Dicatat di daftar keputusan |
| Kebocoran daftar pengguna lewat `assignable_people()` | Pengelola rapat melihat nama dan jabatan semua pengguna aktif | Hanya id/nama/jabatan; keputusan MW-5 |

## 6. Cadangan dan pemulihan (sebelum eksekusi)

Data kecil (2 profil, 23 audit, 14 node). Wajib sebelum langkah 1:
1. Ekspor skema dan data `public` + `auth.users` ringkas: `supabase db dump` (butuh CLI + kata sandi basis data dari pemilik) atau, bila tidak tersedia, ekspor tiap tabel `public` sebagai JSON lewat kueri hanya-baca dan simpan di luar repositori (data pribadi).
2. Catat rencana/paket Supabase (PITR/cadangan otomatis **tidak diketahui** untuk proyek ini; verifikasi di dasbor).
3. Simpan baseline hitungan baris (bagian 2) untuk perbandingan.

Pemulihan: migrasi bersifat aditif, sehingga rollback adalah skrip bagian bawah berkas (urutan terbalik 10 → 9 → 8). Rollback migrasi 8 menghapus tabel rapat (hanya data rapat yang dibuat sesudah penerapan hilang). Tidak ada rollback yang menyentuh 7 tabel lama.

## 7. Daftar periksa staging/pratinjau (BELUM DIJALANKAN)

**Pra-eksekusi**
- [ ] Persetujuan eksplisit tertulis atas rencana ini dan konfirmasi ref proyek.
- [ ] Verifikasi ulang identitas: `get_project_url` = `lilwtmuciqsaftoysama`; versi PostgreSQL; baseline hitungan baris identik dengan §2.
- [ ] Cadangan §6 selesai dan tersimpan di luar repositori.
- [ ] Kueri tabrakan nama = 0 baris; tabel `meetings` dst. tidak ada.
- [ ] Variabel lingkungan aplikasi pratinjau: `NEXT_PUBLIC_SUPABASE_URL` dan kunci publik menunjuk proyek yang sama; kunci layanan hanya di server; `NEXT_PUBLIC_DEMO_MODE_ENABLED` sesuai tujuan.

**Eksekusi** (satu berkas per langkah, hentikan bila galat): migrasi 8 → `supabase/modules/05-meetings/verify.sql` bagian 1–7; migrasi 9 → bagian 3, 8; migrasi 10 → bagian 3, 4.

**Pasca-eksekusi**
- [ ] `supabase/modules/verify-all.sql` tanpa FAIL (05-meetings PASS); 7 tabel lama dan hitungan barisnya tidak berubah.
- [ ] Uji peran sebagai `authenticated` dengan klaim JWT dalam transaksi yang di-rollback (cerminan `tests/db`): pengelola dalam cakupan berhasil membuat; staf, notulis, CEO, Super Admin ditolak; rapat Rahasia tidak terlihat oleh yang tidak terlibat; `anon` ditolak.
- [ ] Uji melalui aplikasi dengan akun nyata: buat rapat, lihat di daftar, batalkan, isi kehadiran sendiri.
- [ ] Uji PostgREST: `rpc/meeting_create` dengan token pengguna biasa ditolak; tabel rapat tidak dapat ditulis langsung.
- [ ] Konkurensi (butuh dua koneksi): (a) dua `meeting_create` paralel dengan `request_id` sama → satu rapat; (b) dua `meeting_update` paralel dengan `row_version` sama → satu menang, satu 40001; (c) `meeting_cancel` dan `meeting_update` bersamaan; (d) `meeting_set_roster` bersamaan dengan `meeting_set_attendance`.
- [ ] Audit: setiap aksi menghasilkan tepat satu baris audit; label Rapat Rahasia netral.

**Rollback/pemulihan:** skrip di kaki berkas, urutan 10 → 9 → 8; bila perlu, pulihkan dari cadangan §6. Jangan reset basis data.

## 8. Yang harus Anda setujui
1. Ref `lilwtmuciqsaftoysama` sebagai target (dan bahwa isinya tidak berisi pengguna produksi sungguhan).
2. Opsi A (manual, tanpa `db push`) untuk tahap pratinjau, dan rekonsiliasi riwayat (opsi C) ditunda.
3. Siapa menjalankan (saya lewat alat, atau Anda lewat SQL Editor) dan kapan.

## 9. Catatan eksekusi (2 Desember 2026): DIHENTIKAN pada langkah 1, tidak ada yang diterapkan

Persetujuan target `lilwtmuciqsaftoysama` diterima. Gerbang keamanan yang dijalankan:
- Ref proyek terverifikasi (`get_project_url`); baseline identik dengan §2 (2 profil, 23 audit, 14 node, 7 tabel, 0 tabrakan nama).
- **Cadangan dibuat dan diverifikasi:** `C:\Users\denib\yp-mms-backups\2026-12-02-pre-migration\` berisi `backup-data.json` (7 tabel + referensi `auth.users` tanpa hash kata sandi; jumlah baris dan sidik jari audit/profil/organisasi/jabatan/penugasan cocok dengan database), `baseline-fingerprints.txt` (sidik jari 30 fungsi, 18 kebijakan, 12 trigger, 17 indeks, 44 kolom, 7 bendera RLS), dan salinan `repo-migrations/` serta `repo-verify/`. Cadangan tingkat platform (PITR) tidak diketahui. `login_attempts` hanya nama kolom (data sementara).
- **Nama berkas:** perintah menyebut `20261115000000_meeting_read_foundation.sql`; berkas itu TIDAK ada. `20261115000000_audit_org_export.sql` adalah migrasi 7 (sudah diterapkan; tidak boleh diterapkan ulang). Migrasi 8 yang dimaksud adalah `20261116000000_meeting_core_schema.sql`.

Percobaan menjalankan migrasi 8 lewat alat Supabase gagal dengan `25006: cannot execute CREATE TYPE in a read-only transaction`: **koneksi alat bersifat hanya-baca** dan tidak ada alat `apply_migration`. Transaksi dibatalkan seluruhnya; diverifikasi sesudahnya bahwa tetap 7 tabel (tidak ada perubahan). Tidak ada jalan pintas yang dipakai (tidak membaca `.env.local`/`.mcp.json`, tidak memakai kunci layanan, tidak `db push`).

Untuk melanjutkan, salah satu: (a) Anda menjalankan ketiga berkas berurutan di SQL Editor Supabase (masing-masing sudah berupa satu transaksi); atau (b) Anda mengaktifkan akses tulis pada alat Supabase (mematikan mode hanya-baca) lalu saya menjalankannya; setelah itu saya menjalankan verifikasi hanya-baca (`stage3_meetings_check.sql` dan perbandingan sidik jari baseline).

## 10. Mekanisme tulis yang diotorisasi: hasil penyelidikan (2 Desember 2026)

Alat Supabase yang tersambung hanya: `execute_sql`, `list_tables`, `list_migrations`, `list_extensions`, `get_advisors`, `get_issues`, `query_logs`, `search_docs`, `generate_typescript_types`, `get_project_url`, `get_publishable_keys`. Tidak ada `apply_migration`, cabang basis data, atau integrasi tulis lain; tidak ada server MCP lain yang menyentuh basis data. Dokumentasi resmi Supabase MCP (diperiksa via `search_docs`): parameter URL `read_only=true` membuat semua kueri berjalan sebagai pengguna Postgres hanya-baca. Itu cocok dengan galat `25006` yang diterima.

Perubahan konfigurasi minimum: pada entri server MCP Supabase (di konfigurasi MCP Anda; **tidak saya baca**), **hapus parameter `read_only=true`** dari URL server (atau bendera hanya-baca yang setara), pertahankan `project_ref=lilwtmuciqsaftoysama`, lalu sambungkan ulang server MCP. Dengan itu `apply_migration` dan `execute_sql` dapat menulis, dibatasi pada proyek tersebut.

Setelah itu, urutan tanpa tindakan manual: konfirmasi ref → verifikasi cadangan → migrasi 8 → verifikasi → 9 → verifikasi → 10 → bandingkan sidik jari baseline → `supabase/modules/05-meetings/verify.sql` → `supabase/modules/verify-all.sql` (uji perilaku 27 pemeriksaan dalam transaksi yang di-rollback; sudah diuji pada PGlite, tidak menyimpan data).

## 11. Perubahan tata letak (2 Desember 2026): sumber basis data kini berbasis fungsi

Migrasi 1-10 dipindahkan ke `supabase/modules/<modul>/migrations/` dengan isi IDENTIK (checksum diverifikasi; salinan awal di folder cadangan). Nama berkas 8-10 tidak berubah: `20261116000000_meeting_core_schema.sql`, `20261117000000_meeting_mutations.sql`, `20261118000000_meeting_directory.sql` (modul `05-meetings`). `supabase/migrations/` kini DIHASILKAN (`npm run db:assemble`). Verifikasi: `supabase/modules/05-meetings/verify.sql` dan `supabase/modules/verify-all.sql`. Lihat `supabase/modules/README.md`. **Tidak ada yang diterapkan ke Supabase** (penulisan masih ditolak oleh lapisan izin alat).

## 12. Migrasi 11 (2 Desember 2026): perbaikan kerahasiaan audit izin akses. DISIAPKAN LOKAL, BELUM DITERAPKAN

Migrasi 8-10 sudah diterapkan dan diverifikasi pada pratinjau. Pengujian peran pada basis data nyata menemukan satu cacat: `meeting_access_audit()` (migrasi 8) menulis judul asli rapat Rahasia ke `audit_logs.object_label`, padahal audit log dibaca Super Admin (PRD 5.1). Cacat ini belum terpicu (0 rapat, 0 baris akses, 0 baris audit "Akses Rapat" saat diperiksa; tidak ada jalur tulis klien ke `meeting_access`).

- **Berkas:** `supabase/modules/05-meetings/migrations/20261119000000_meeting_access_audit_neutral_label.sql` (maju-saja; hanya `CREATE OR REPLACE FUNCTION` + penegasan `REVOKE`; migrasi 8-10 tidak diubah; riwayat audit tidak ditulis ulang karena `audit_logs` immutable dan tidak ada baris yang terdampak).
- **Perilaku baru:** label = `meeting_label(klasifikasi, judul)` ("Rapat Rahasia" untuk Rahasia; judul untuk Umum/Internal seperti sebelumnya); label "Rapat" bila rapat tidak ada; metadata `klasifikasi` ditambahkan pada `changes`.
- **Verifikasi lokal (PGlite):** `tests/db/meeting-access-audit.test.ts` dan 5 pemeriksaan perilaku + 1 pemeriksaan struktur baru di `05-meetings/verify.sql`; bukti bahwa selain isi fungsi ini tidak ada objek yang berubah (fungsi lain, semua ACL, kebijakan, RLS, trigger, kolom).
- **Cara menerapkan (setelah persetujuan eksplisit):** satu panggilan `execute_sql` berisi isi berkas apa adanya (transaksi `begin; ... commit;`), lalu jalankan `05-meetings/verify.sql` penuh dan bandingkan sidik jari baseline seperti pada migrasi 8-10. Riwayat migrasi Supabase tetap tidak disentuh.
- **Risiko sisa:** teks bebas alasan ubah/batal rapat (migrasi 9) belum disaring; baris audit yang dibuat saat rapat masih Internal tetap memuat judul (riwayat tidak ditulis ulang).
