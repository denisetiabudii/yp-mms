# Keputusan pemilik 2026-12-07 dan cara kerjanya

Ditulis untuk pemilik proyek dan pengembang berikutnya. Mencatat apa yang diputuskan, bagaimana diterapkan, dan hal yang masih menunggu.

## A. Perbaikan yang disetujui

| # | Perbaikan | Hasil |
|---|---|---|
| A1 | Visibilitas tugas & notifikasi skalabel | M44 `20261222000000_scalable_action_visibility`: kebijakan RLS memakai konteks yang dihitung sekali per pernyataan. Aturan akses tidak berubah (uji kesetaraan `tests/db/action-visibility-equivalence.test.ts`). |
| A2 | Daftar berpaginasi di server | Rapat, Notulen, Keputusan, Kalender, Persetujuan, Dasbor memuat jendela 12 bulan terakhir + semua rapat mendatang, maks. 1.000 baris, disaring dan dibatasi di basis data (`src/lib/meeting-data/window.ts`). Rapat lebih lama: Arsip (paginasi server, indeks). Tugas terbuka dari rapat lama tetap membawa rapatnya. Keterangan jendela tampil di tiap halaman. |
| A3 | Zod & React Hook Form | Zod kini menjadi aturan tunggal untuk masukan rapat (`meetingWriteSchema`) dan semua aksi tindak lanjut, selain aksi baru. RHF dipakai di formulir baru (batas lampiran, template, tim). Formulir besar lama (rapat, undangan pengguna) tetap memakai validasi per kolom yang sama di klien dan server; memindahkannya ke RHF berisiko regresi tanpa menambah keamanan (server sudah memvalidasi dengan Zod/aturan yang sama). |
| A4 | Uji RLS semua tabel | `tests/db/rls-all-tables.test.ts` menemukan tabel dari katalog (otomatis mencakup tabel baru): RLS aktif di 41/41 tabel, anon tanpa hak apa pun, hak tulis langsung hanya di 5 tabel administrasi (pengguna non-admin tidak mengubah apa pun), dan tanpa sesi sah tidak ada baris yang terbaca. Uji ini menemukan satu celah: katalog `roles/permissions/role_permissions` terbaca tanpa sesi sah — diperketat di M46. |
| A5 | Aksesibilitas keyboard | Skrip CDP menekan Tab/Shift+Tab di 19 halaman (manajer & Super Admin): setiap fokus terlihat, bernama, punya indikator fokus, tanpa jebakan; Enter/Escape pada menu profil dan sidebar seluler, fokus kembali ke pemicu. Diperbaiki: grafik Dasbor kini bernama; tombol profil tidak lagi mengklaim `aria-haspopup="menu"` (polanya disclosure). axe-core: 0 pelanggaran. **Pembaca layar manual (NVDA/JAWS/VoiceOver) tidak dapat diuji dari lingkungan otomatis ini**; disarankan satu sesi uji oleh manusia sebelum rilis. |

## B. Keputusan bisnis

### B6 — §20.2 (selain domain/hosting, yang menunggu klien)

| §20.2 | Keputusan (sesuai PRD) | Cara kerja di aplikasi |
|---|---|---|
| 1 Akses CEO | CEO melihat rapat Umum dan Internal di seluruh unit dalam cakupan grupnya; **Rahasia hanya bila terlibat atau diberi izin**. *Diganti keputusan pemilik 2026-12-15 (lihat PRD_ADDENDUM_v1.1, migrasi 20270209000000): CEO melihat semua rapat, termasuk Rahasia.* | `can_view_meeting_ctx` (RLS). |
| 2 Alur persetujuan | Satu tahap: notulis mengajukan → pimpinan rapat menyetujui / minta revisi / menolak (revisi & tolak wajib komentar). | `minute_submit`, `minute_review`. |
| 3 Klasifikasi | Tiga tingkat: Umum, Internal, Rahasia. | Enum `meeting_classification`. |
| 4 Nomor rapat | Otomatis saat dibuat: `YP/<kode unit>/<kode departemen atau UMUM>/<urut 3 digit>/<bulan Romawi>/<tahun>`, urutan per unit per tahun, aman dari tabrakan. | `meeting_numbering`. |
| 5 Status kehadiran | Tujuh status: Belum konfirmasi, Hadir, Online, Terlambat, Izin, Sakit, Tidak hadir; catatan ketidakhadiran. | `attendance_rules`. |
| 6 Verifikator tugas | Dipilih saat tugas dibuat; tidak boleh sama dengan PIC. | `action_create`. |
| 7 Retensi | Tidak ada penghapusan otomatis; hapus lunak saja; jejak audit tidak dapat diubah. | `deleted_at`, `audit_logs` immutable. |
| 8 Saluran notifikasi | Dalam aplikasi (real-time + terjadwal) sebagai utama; e-mail opsional. | Lihat bagian Integrasi. |

### B7 — PRD §10 r6 ditegakkan

Notulen **tidak dapat disetujui** selama ada keputusan bertanda "memerlukan tindak lanjut" yang belum punya satu pun tindak lanjut aktif (yang dibatalkan tidak dihitung). Tindak lanjut dapat dibuat dari keputusan selama notulen ditinjau (menu Keputusan → "Buat tindak lanjut"). Bila keputusan sebenarnya tidak memerlukan aksi, pimpinan meminta revisi agar penandanya diperbaiki. Ditegakkan oleh pemicu basis data (M45) sehingga tidak ada jalur yang terlewat; Demo mengikuti aturan yang sama. Notulen yang sudah disetujui sebelum aturan ini tidak diubah; pemantauan terjadwal "tindak lanjut kosong" tetap memperingatkan untuk data lama.

### B8 — Tim/komite dan auditor

- **Auditor**: penugasan khusus (bukan role baru) yang diberikan Super Admin di **Pengguna & Hak Akses → Penugasan Auditor**. Auditor dapat membaca dan mengekspor Audit Log (ekspor juga dicatat); role kerjanya tidak berubah. Pemberian/pencabutan diaudit.
- **Tim/komite**: kelompok orang lintas unit, dikelola Super Admin di **Organisasi → Tim dan Komite**. Dipakai di form rapat ("Tambah dari tim/komite") untuk mengundang anggota sekaligus. **Tim tidak memberi hak melihat rapat apa pun** — sengaja, karena menjadikannya tingkat hierarki akan memperluas cakupan rapat Internal tanpa dasar PRD.

### B10 — Super Admin (PRD §5)

Super Admin tetap bukan pelaku alur kerja (tidak bisa jadi peserta, pimpinan, notulis, PIC, dan tidak bisa menulis di alur kerja). Sesuai §5 "akses isi rapat mengikuti kebijakan dan penugasan khusus", **pengelola rapat dapat membagikan satu rapat kepada Super Admin untuk dibaca** (daftar "Beri akses" kini memuat Super Admin dengan label "hanya baca"). Super Admin melihatnya di menu **Rapat Dibagikan** (info, peserta, notulen; hanya baca). Super Admin tidak dapat membagikan kepada dirinya sendiri. Pemberian dan pencabutan diaudit.

### B9 — Editor role (penjelasan)

Halaman `/users/roles` saat ini **kamus hanya-baca**: tabel `roles`, `permissions`, `role_permissions` (M40) menampilkan hak tiap role sesuai PRD §13. Hak sebenarnya ditegakkan oleh fungsi dan RLS basis data, bukan oleh tabel itu. Editor yang dapat mengubah hak role **sengaja tidak dibuat**: mengubah tabel tanpa mengubah fungsi basis data akan membuat tampilan berbohong, dan memindahkan seluruh penegakan ke tabel izin adalah perubahan arsitektur besar dengan risiko keamanan. Rekomendasi: role tetap tetap (8 role PRD); kebutuhan khusus dipenuhi penugasan (Auditor, izin akses rapat, akses sementara).

### B11 — Batas lampiran dan retensi (penjelasan)

Bawaan 10 MB per berkas; jenis: pdf, doc/docx, xls/xlsx, ppt/pptx, jpg/jpeg/png, txt, csv. Jenis berbahaya (exe, html, svg, js, dll.) selalu ditolak. Super Admin mengubah batas di **Organisasi → Lampiran** (1–50 MB). Berkas disimpan di bucket privat; unduhan lewat tautan bertanda tangan berumur pendek bagi yang boleh melihat rapat/tugasnya. Penghapusan = hapus lunak (baris tetap untuk audit); berkas fisik tidak dihapus otomatis. Retensi mengikuti keputusan #7 (tanpa hapus otomatis); bila klien kelak menetapkan masa simpan, tambahkan tugas pembersihan terjadwal.

## C. Hal yang perlu diketahui

### C12 — Database klien mungkin MySQL

Arsitektur saat ini bergantung pada fitur PostgreSQL/Supabase: RLS (semua aturan akses ada di basis data), fungsi `SECURITY DEFINER` (±150 fungsi), pemicu, pg_cron, Realtime, Storage, dan Supabase Auth. **MySQL tidak memiliki RLS**, jadi pindah ke MySQL berarti memindahkan seluruh otorisasi ke lapisan aplikasi (API server) dan menulis ulang semua fungsi — praktis membangun ulang backend, dengan risiko keamanan baru dan uji ulang penuh. Pilihan yang disarankan, dari paling murah: (1) Supabase dikelola (paket berbayar milik klien), (2) PostgreSQL yang di-hosting klien + Supabase self-host, (3) PostgreSQL biasa + layanan Auth/Storage pengganti (adaptasi sedang). Rincian: `docs/production/PORTABILITY_AND_SUPABASE_DEPENDENCIES.md`.

### C13 — Jadwal backup dari kode sumber

Bisa, tanpa menyimpan kredensial di kode: GitHub Actions terjadwal (mis. harian 02.00 WIB) menjalankan `pg_dump` ke koneksi yang disimpan sebagai **GitHub Secret** (`DATABASE_URL` khusus baca), mengenkripsi hasil, dan menyimpannya ke penyimpanan milik klien (mis. bucket S3/GCS lewat secret lain), dengan retensi (mis. 30 harian + 12 bulanan). Pada paket Supabase berbayar, backup harian dan Point-in-Time Recovery tersedia bawaan dan lebih andal. Yang wajib di kedua cara: **uji pemulihan berkala** ke database kosong (Fase 6). Alur kerja itu belum dibuat karena memerlukan secret dan tujuan penyimpanan milik klien.

### Fase 6 — Uji coba harian dan peluncuran (penjelasan)

1. Pemilik menyatakan siap uji harian → klien menyediakan domain dan hosting.
2. Lingkungan produksi baru (database terpisah dari preview), migrasi diterapkan dari repositori (`supabase/migrations`, 46 berkas), variabel lingkungan diisi, `/organization/health` hijau.
3. Data awal: struktur organisasi, jabatan, akun nyata (undangan), jenis rapat & template.
4. Backup terjadwal + satu uji pemulihan.
5. Uji penerimaan pengguna (UAT) 2–4 minggu dengan rapat nyata; catat masalah; uji pembaca layar oleh manusia.
6. Pelatihan singkat per role; panduan pengguna.
7. Go-live; pemantauan (log, kesehatan, audit) pada minggu pertama.

## Integrasi (item 17)

Kalender (.ics, Google Calendar) dan berbagi WhatsApp bekerja **tanpa kredensial**. E-mail undangan, WhatsApp Cloud API, dan asisten AI hanya aktif bila variabel lingkungan diisi. Draf uji: `docs/production/INTEGRATIONS_TEST_DRAFT.md`.

## Pembaruan 2026-12-09 — Mode Demo mengikuti tiga fitur baru

Demo (acuan bisnis) kini sama dengan Produksi untuk ketiga keputusan di atas:

- **Rapat Dibagikan (B10):** pengelola rapat di Demo dapat memilih "Demo Super Admin (Super Admin, hanya baca)" saat memberi akses; Super Admin melihatnya di menu **Rapat Dibagikan** (daftar dan rincian hanya baca). Aturan domain `canReadSharedMeeting` sengaja terpisah dari `canViewMeeting` sehingga Super Admin tetap tanpa akses alur kerja. Uji kesesuaian Demo–basis data mencakup kasus ini.
- **Auditor (B8):** panel Penugasan Auditor di Pengguna Demo; Auditor melihat menu Audit Log dan dapat membuka/mengekspornya (`canReadAuditLog`).
- **Tim/komite (B8):** panel Tim dan Komite di Organisasi Demo; form rapat Demo menampilkan "Tambah dari tim/komite" (hanya anggota yang dapat dipilih pada unit itu yang ditambahkan).
- Tampilan rincian "Rapat Dibagikan" kini satu komponen bersama untuk Produksi dan Demo (`src/components/meetings/shared-meeting-view.tsx`).

**Data uji preview (item 11): tidak dihapus** atas keputusan pemilik — database dan Vercel saat ini adalah lingkungan pengembangan; uji harian akan memakai hosting, domain, dan database klien yang baru.
