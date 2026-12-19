# YP-MMS: Handoff Claude Code CLI ke Claude Code Chat

**Terakhir diperbarui:** 2026-12-02 17:20 WIB oleh Claude Code CLI.
**Cara pakai:** Chat membaca berkas ini (lihat `docs/CLAUDE_CHAT_HANDOFF.md`). Ini adalah saluran serah-terima, bukan sinkronisasi langsung.
Status: **SELESAI** (ada bukti), **GAGAL**, **BELUM DIVERIFIKASI**, **MENUNGGU PERSETUJUAN**. Tidak ada kata sandi, token, atau kunci di sini.
Peringatan: Lampiran A (handoff lama) memuat ref proyek Supabase (pengenal, bukan rahasia). Tinjau sebelum berkas ini di-commit ke repositori publik.

---

## 1. Ringkasan keadaan saat ini (ditimpa setiap tugas)

| Bidang | Status | Bukti / catatan |
|---|---|---|
| Migrasi 8, 9, 10 di Supabase pratinjau | **SELESAI** (2026-12-02) | diterapkan dan diverifikasi pada sesi sebelumnya (lihat riwayat); tidak diubah oleh tugas ini |
| **Temuan keamanan** (`meeting_access_audit()` menulis judul rapat Rahasia ke audit log) | **TERBUKA di DB nyata** | fungsi hidup masih versi migrasi 8; perbaikan belum diterapkan |
| Migrasi 11 (`20261119000000_meeting_access_audit_neutral_label.sql`), lokal | **SELESAI secara lokal, siap ditinjau** | dirakit ke `supabase/migrations/` (byte-identik), `db:check` bersih |
| Migrasi 11 pada DB nyata | **MENUNGGU PERSETUJUAN** | tidak dijalankan; perilaku "sesudah" di DB nyata **BELUM DIVERIFIKASI** |
| Tes regresi + verify.sql migrasi 11 | **SELESAI**: 14/14 tes baru lulus; verify.sql 47 pemeriksaan | verify.sql GAGAL 5 pada keadaan DB nyata saat ini (migrasi 1-10), LULUS 47/47 dengan migrasi 11 |
| Suite tes penuh (PGlite dalam memori, bukan Supabase) | **SELESAI**: 38 berkas, 531 tes lulus, 0 gagal | `npx vitest run` |
| `tsc`, ESLint, build demo aktif, build demo nonaktif | **SELESAI**: semuanya bersih/berhasil | lihat 2.1 |
| Riwayat migrasi Supabase | Sengaja tidak disentuh | tidak ada operasi basis data pada tugas ini |
| UI produksi terhubung ke DB rapat | **BELUM DIVERIFIKASI** | tidak diuji dengan JWT pengguna nyata; tidak dibahas oleh tugas ini |
| Kesiapan produksi | **Tidak diklaim** | tes lulus bukan bukti kesiapan produksi |
| Pipeline review independen otomatis | **Fase 0 + 0b (probe) SELESAI**: hook/peluncuran terlepas terbukti pada `-p`, TUI interaktif, dan mesin stream-json ekstensi; UI Chat nyata **BELUM DIVERIFIKASI**; implementasi **MENUNGGU PERSETUJUAN** | entri riwayat 2026-12-02 17:20; belum ada berkas pipeline di proyek |

**Langkah berikutnya yang disarankan (tepat):** Chat memverifikasi 2.1 secara independen (perintah di 2.3), lalu pengguna memutuskan:
(a) menyetujui penerapan migrasi 11 ke Supabase pratinjau (satu `execute_sql` berisi isi berkas, lalu `05-meetings/verify.sql` penuh dan perbandingan sidik jari baseline), atau
(b) meminta dry-run yang dibatalkan (rollback) pada DB nyata lebih dulu, atau
(c) menunda. Strategi commit untuk pohon kerja yang besar adalah keputusan terpisah.

**Terpisah:** tinjau hasil Fase 0 dan 0b pipeline review otomatis (dua entri riwayat terbaru; koreksi desain F1-F7 dan batas pengujian Chat) dan putuskan Fase 1; keputusan migrasi 11 di atas tetap menunggu.

### Status Git (snapshot saat berkas ini ditulis)
- Cabang: `main`; HEAD: `51835f1 2026-11-30 16:19 feat: add isolated demo mode for business flow preview`; terhadap `origin/main`: 0 commit di depan, 0 di belakang.
- Pohon kerja: M=58 diubah, D=11 dihapus, R=1 dipindah, ?=60 belum dilacak (jumlah entri `git status --short`; satu entri dapat berupa direktori).
- Ringkasan per lokasi:
  - `.mcp.json`: 1
  - `AGENTS.md`: 1
  - `docs/CLAUDE_CHAT_HANDOFF.md`: 1
  - `docs/SESSION_HANDOFF.md`: 1
  - `docs/audit`: 2
  - `docs/demo-mode`: 6
  - `docs/production`: 1
  - `docs/testing`: 3
  - `package.json`: 1
  - `scripts`: 1
  - `src/app`: 21
  - `src/components`: 6
  - `src/domain`: 12
  - `src/lib`: 14
  - `supabase/manual`: 2
  - `supabase/migrations`: 17
  - `supabase/modules`: 18
  - `supabase/verify`: 3
  - `tests/db`: 7
  - `tests/unit`: 12
- Tidak ada commit, push, atau deploy sejak commit di atas (bukti: HEAD = origin/main pada pemeriksaan ini). Semua pekerjaan lokal BELUM di-commit.

---

## 2. Laporan tugas terbaru

### 2.1 Menyelesaikan implementasi lokal migrasi 11 (2026-12-02 16:01 WIB)
**Lingkup (permintaan pengguna):** rakit migrasi rata; tes regresi untuk `meeting_access_audit()`; perbarui `verify.sql`; perbaiki kegagalan `tests/db/modules.test.ts` tanpa melemahkan; validasi penuh; hanya perubahan lokal; berhenti sebelum operasi basis data nyata.

**Implementasi**
- Migrasi 11 dipertahankan apa adanya (dibuat pada langkah sebelumnya): hanya `CREATE OR REPLACE FUNCTION public.meeting_access_audit()` + `REVOKE`. Label audit = `meeting_label(klasifikasi, judul)` ("Rapat Rahasia" untuk Rahasia; judul untuk Umum/Internal); label "Rapat" bila rapat tidak ada; metadata `klasifikasi` ditambahkan pada `changes`. Migrasi 8, 9, 10 tidak diubah (checksum `e51b3125…`, `6ce756d8…`, `dc18dd7c…` sama dengan yang dicatat saat diterapkan; dijaga oleh tes).
- `npm run db:assemble` lalu `npm run db:check`: bersih; 11 berkas kanonik dan salinan rata **byte-identik** (diperiksa dengan `cmp` satu per satu).
- `supabase/modules/05-meetings/verify.sql`: +1 pemeriksaan struktur, +5 pemeriksaan perilaku (Rahasia: pemberian dan pencabutan memakai label netral; tanpa judul pada label/ringkasan/perubahan; klasifikasi sebagai metadata dan penerima tetap tercatat; Internal tetap memakai judul). Total modul 05: 15 struktur + 32 perilaku = 47. `npm run db:sync` menghasilkan ulang `verify-all.sql`.
- `tests/db/meeting-access-audit.test.ts` (baru, 14 tes, PGlite): Rahasia (beri, cabut, metadata, sapuan seluruh audit yang dibaca Super Admin lewat RLS tanpa judul/topik agenda rahasia, reklasifikasi dengan riwayat tidak ditulis ulang, rapat terhapus = label netral); Umum dan Internal tetap judul; hak eksekusi/`SECURITY DEFINER`/`search_path` kosong/RLS `meeting_access`/Super Admin tetap tanpa akses rapat; **bukti bahwa migrasi 11 hanya mengubah isi fungsi** (sidik jari fungsi lain, semua ACL, kebijakan, RLS, trigger, kolom sebelum = sesudah; idempoten); forward-only (tanpa DROP/TRUNCATE/ALTER TABLE/DELETE/UPDATE/INSERT di luar komentar); checksum migrasi 8-10.
- `tests/db/modules.test.ts`: ekspektasi disesuaikan dengan arsitektur nyata (10 menjadi 11 migrasi di 4 tempat; modul 05 kini 4 migrasi dengan nama `meeting_access_audit_neutral_label`; jalur upgrade 8-11). **Tidak ada pernyataan dihapus atau dilonggarkan**; semua pemeriksaan lain tetap.
- Dokumentasi: `supabase/modules/README.md` (baris modul 05), `supabase/modules/05-meetings/README.md` (status, objek, urutan, jumlah pemeriksaan), `docs/production/SUPABASE_PREVIEW_MIGRATION_PLAN.md` (bagian 12).

**Lima kegagalan yang dilaporkan dan penyelesaiannya**
1. Salinan rata `supabase/migrations/` tertinggal (`db:check`: "hilang: 20261119000000_…"). **Diselesaikan dengan `npm run db:assemble`.** (Saya menjalankan tes modul setelah merakit, sehingga kegagalan ini tidak saya lihat lagi; asal-usulnya disimpulkan dari `db:check` sebelum merakit.)
2-5. Empat kegagalan `modules.test.ts` yang tersisa setelah merakit semuanya ekspektasi keras "10 migrasi" yang benar-benar kedaluwarsa (daftar migrasi 10 menjadi 11; pending pada DB kosong; instalasi segar menerapkan 11 dan mencatat 11; jalur upgrade 8-10 menjadi 8-11). Diperbaiki dengan memperbarui angka/daftar, bukan dengan menghapus tes.
Satu kegagalan tes sementara pada tes baru saya (`expected 1 to be '1'`) adalah kesalahan tipe pada tes itu sendiri (PGlite mengembalikan angka); diperbaiki dengan `Number(...)`.

**Hasil tes dan pemeriksaan (angka sebenarnya)**
- PASS `npx vitest run`: **38 berkas, 531 tes lulus, 0 gagal** (termasuk `tests/db/modules.test.ts` 11/11 dan `tests/db/meeting-access-audit.test.ts` 14/14). Ini semua pada PostgreSQL dalam memori (PGlite) dan unit; **bukan** hasil Supabase nyata.
- PASS `npx tsc --noEmit`: keluar 0, tanpa galat.
- PASS `npx eslint .`: keluar 0, tanpa temuan.
- PASS `npm run db:assemble`, `npm run db:check` (rata sinkron; verify.sql dan verify-all.sql sinkron).
- PASS `next build` dengan `NEXT_PUBLIC_DEMO_MODE_ENABLED=true`; PASS dengan `=false` (keduanya "Compiled successfully").
- PASS bukti deteksi (kontrol negatif): `05-meetings/verify.sql` pada PGlite dengan migrasi 1-10 saja (keadaan DB nyata saat ini): 47 pemeriksaan, 42 lulus, **5 GAGAL**, contoh label bocor yang ditulis ke audit = "Rapat Uji Perilaku"; dengan migrasi 1-11: **47/47 lulus**, label = "Rapat Rahasia".
- NOT VERIFIED: perilaku migrasi 11 pada Supabase nyata (belum diterapkan); konkurensi pada DB nyata; PostgREST dengan JWT pengguna nyata; kegagalan penulisan audit yang dipaksa.

**Contoh sebelum/sesudah (rapat Rahasia berjudul "Akuisisi Rahasia Direksi…")**
- Sebelum (migrasi 8-10): `audit_logs.object_label = "Akuisisi Rahasia Direksi…"`, terbaca Super Admin.
- Sesudah (migrasi 11): `object_label = "Rapat Rahasia"`; ringkasan "Akses ke rapat diberikan kepada <nama>."; `changes = [pengguna, klasifikasi=rahasia]`; judul dan topik agenda tidak muncul di baris audit mana pun.

**Berkas (yang saya ubah pada tugas ini)**
- Dibuat: `tests/db/meeting-access-audit.test.ts`; salinan rata `supabase/migrations/20261119000000_meeting_access_audit_neutral_label.sql` (dihasilkan); berkas kanonik migrasi 11 dibuat pada langkah sebelumnya di tugas yang sama.
- Diubah: `supabase/modules/05-meetings/verify.sql`; `supabase/modules/verify-all.sql` (dihasilkan); `tests/db/modules.test.ts`; `supabase/modules/README.md`; `supabase/modules/05-meetings/README.md`; `docs/production/SUPABASE_PREVIEW_MIGRATION_PLAN.md`; `docs/SESSION_HANDOFF.md`. `npm run db:sync` juga menulis ulang bagian preamble di setiap `verify.sql` (isi tidak saya bandingkan; `sync --check` bersih).
- Dihapus: tidak ada.
- Perlu diketahui: berkas berikut juga berubah pada jendela waktu yang sama tetapi **bukan dari tugas ini** (sesi/pekerjaan lain): `docs/production/STATUS_REPORT_2026-12-02.md`, `tests/db/harness.ts`, `tests/unit/meeting-write.test.ts`. Tidak saya sentuh dan tidak saya periksa isinya.

**Temuan keamanan dan risiko sisa**
- Temuan asli masih ada di DB nyata sampai migrasi 11 diterapkan. Saat ini tidak terpicu (0 rapat, 0 baris akses, tidak ada jalur tulis klien ke `meeting_access`).
- Teks bebas alasan ubah/batal rapat (migrasi 9) masuk ke ringkasan audit dan belum disaring (keputusan terpisah).
- Baris audit yang dibuat saat sebuah rapat masih Internal tetap memuat judulnya jika rapat kemudian dijadikan Rahasia (riwayat sengaja tidak ditulis ulang; `audit_logs` immutable).
- Nama penerima izin tetap tercatat di audit untuk rapat Rahasia (disengaja, agar dapat ditelusuri).
- Penjelasan peran ganda: kepala divisi nyata di proyek pratinjau secara teknis dapat memanggil fungsi rapat dengan token sendiri (kebijakan interim yang belum diputuskan); tidak berubah oleh tugas ini.

**Tidak dilakukan:** menjalankan migrasi 11 atau SQL apa pun ke Supabase (tidak ada panggilan `execute_sql` pada tahap ini); rollback; `apply_migration`; `db push`; reset; rekonsiliasi riwayat migrasi; commit; push; deploy; perubahan `.mcp.json`, berkas lingkungan, atau kredensial (`.mcp.json` dan `.env.local` mtime lebih lama daripada tugas ini).

**Perlu persetujuan pengguna:** (1) menerapkan migrasi 11 ke Supabase pratinjau; (2) opsional dry-run yang dibatalkan pada DB nyata sebelum itu; (3) strategi commit pohon kerja.

**Kesiapan:** migrasi 11 **siap untuk ditinjau dan dimintakan persetujuan eksplisit**. Ini bukan klaim kesiapan produksi.

### 2.2 Verifikasi independen yang disarankan untuk Claude Code Chat (jalankan dari `C:\PROJECT\PAK NURWAN\YP-MMS-CLAUDE`)
Gunakan hanya perintah baca-saja/tes lokal; jangan menerapkan apa pun ke Supabase.
1. `git status --short -- supabase tests docs` dan `git log -1`: pastikan HEAD masih `51835f1` (tidak ada commit baru) dan berkas di 2.1 ada.
2. `npm run db:check`: harapan "migrasi rata sinkron" dan "verify.sql dan verify-all.sql sinkron".
3. `cmp supabase/modules/05-meetings/migrations/20261119000000_meeting_access_audit_neutral_label.sql supabase/migrations/20261119000000_meeting_access_audit_neutral_label.sql`: tanpa keluaran (identik).
4. `md5sum supabase/modules/05-meetings/migrations/2026111[678]*.sql`: harapan `e51b3125b3f159e5e68086947b4eeca3`, `6ce756d823ba8b6fdf2f78f35c40275c`, `dc18dd7c4ad14bf8c8f455f1cdca02a6`.
5. Baca migrasi 11: harus hanya berisi `begin; create or replace function public.meeting_access_audit() ... revoke ... commit;` plus komentar; tidak ada DROP/ALTER TABLE/INSERT/UPDATE/DELETE di luar komentar.
6. `npx vitest run tests/db/meeting-access-audit.test.ts tests/db/modules.test.ts`: harapan 25 tes lulus (14 + 11). Penuh: `npx vitest run`: harapan 38 berkas, 531 tes (jumlah dapat berubah bila berkas tes berubah).
7. `npx tsc --noEmit` dan `npx eslint .`: harapan keluar 0.
8. (Opsional, baca-saja pada Supabase bila tersedia) `select md5(prosrc) from pg_proc where proname = 'meeting_access_audit'` pada DB nyata: harapan masih hash versi migrasi 8 (`03cc3c2491fa34f77b6794096cc6d222`), membuktikan migrasi 11 BELUM diterapkan.
9. Laporkan ke pengguna dalam Bahasa Indonesia: apa yang terbukti, apa yang gagal/tidak cocok, dan keputusan yang menunggu.

### 2.3 (sebelumnya) Penyiapan mekanisme serah-terima CLI dan Chat (2026-12-02 15:44 WIB)
- **Tujuan:** Chat dapat membaca hasil kerja CLI tanpa menyalin percakapan.
- **Selesai:** `docs/CLAUDE_CHAT_HANDOFF.md` dibuat; `docs/SESSION_HANDOFF.md` disusun ulang (ringkasan di atas, riwayat di bawah, handoff lama dipertahankan di Lampiran A); bagian pendek ditambahkan ke `AGENTS.md` di luar blok terkelola Next.js (pembangkit Next.js hanya menimpa teks di antara penanda `nextjs-agent-rules`, sehingga bagian ini tidak ikut terhapus). Tidak ada `CLAUDE.md` di proyek ini, jadi tidak ada berkas lain yang diubah.
- **Berkas:** dibuat `docs/CLAUDE_CHAT_HANDOFF.md`; diubah `docs/SESSION_HANDOFF.md`, `AGENTS.md`. Tidak ada yang dihapus.
- **Basis data / migrasi / tes / build:** tidak ada operasi pada tugas ini.
- **Tidak dilakukan:** commit, push, deploy, perubahan `.mcp.json`/berkas lingkungan/kredensial, layanan eksternal.
- **Keterbatasan:** tidak ada sinkronisasi langsung. Chat hanya mengetahui apa yang tertulis di sini pada saat ia membacanya.

### 2.4 (sebelumnya) Perbaikan kebocoran judul rapat Rahasia: analisis dan berkas migrasi, yang terpotong
Digantikan oleh 2.1. Analisis akar masalah dan desain di entri riwayat 2026-12-02 tetap berlaku.

---

## 3. Riwayat kronologis (hanya ditambah di akhir; urut dari lama ke baru; zona waktu Asia/Jakarta)

### 2026-11-29: Handoff awal ditulis
Lihat Lampiran A.

### 2026-11-30: Audit kompatibilitas PRD dan kesiapan deploy
`docs/audit/PRD_DEMO_COMPATIBILITY_AUDIT.md`, `PRE_DEPLOYMENT_READINESS_AUDIT.md`, `BUSINESS_DECISIONS_FOR_MR_NURWAN.md`. Dokumen PRD asli tidak ada di repositori; rujukan PRD bersumber dari catatan proyek.

### 2026-11-30: Super Admin hanya melihat administrasi
`hasWorkflowAccess` (`src/domain/capabilities.ts`), sidebar/header/layout demo; 343/343 tes saat itu. Cabang `backup/pre-business-flow-preview` dibuat lokal di `b45a09b`.

### 2026-11-30: Commit dan push `51835f1` ke `main`
`feat: add isolated demo mode for business flow preview`, 204 berkas, dipush ke `origin/main` (aturan "harus lewat pull request" dilewati oleh akun pengguna). Dikecualikan dengan sengaja: `.mcp.json`, migrasi Meeting Core dan migrasi audit-ekspor 20261115, dua tes DB yang bergantung padanya, `docs/SESSION_HANDOFF.md`. Validasi pada isi staged: tsc bersih, ESLint bersih, 298/298 tes, build demo aktif dan nonaktif berhasil.

### 2026-12-02 (sebelum 14:11 WIB): Pra-persiapan migrasi (dilakukan di sesi lain; bukti berkas)
Cadangan dibuat 14:10 WIB (`exported_at` 07:10 UTC); struktur `supabase/modules/` (modul 00-10, `verify.sql`, `verify-all.sql`, `modules.json`) dan `docs/production/*` ada di pohon kerja. Berkas migrasi 1-10 identik dengan checksum yang dicatat.

### 2026-12-02: Uji tulis `execute_sql` yang dibatalkan
Satu pernyataan (tabel sementara + insert dalam transaksi yang di-rollback) berhasil dan mengembalikan 1 baris; tidak ada objek persisten. Catatan: tidak dapat dipastikan dari sesi apakah dialog persetujuan interaktif muncul di terminal pengguna.

### 2026-12-02 (jam tidak dicatat per langkah; snapshot advisors 15:35 WIB): Migrasi 8, 9, 10 diterapkan dan diverifikasi di Supabase pratinjau
- Pra-pemeriksaan: proyek terkonfirmasi lewat `get_project_url`; cadangan `C:\Users\denib\yp-mms-backups\2026-12-02-pre-migration\` (data JSON + sidik jari + salinan migrasi); ID semua tabel lama cocok dengan cadangan; 6 sidik jari skema (30 fungsi, 18 kebijakan, 12 trigger, 17 indeks, 44 kolom, 7 bendera RLS) cocok dengan baseline; 0 tabrakan nama.
- Migrasi 8 (`20261116000000_meeting_core_schema.sql`): 3 enum, 5 tabel (+5 baris seed `meeting_types`), 7 fungsi, 4 trigger, 7 kebijakan SELECT; hak sesuai desain; 7 hash isi fungsi sama dengan referensi lokal. **SELESAI.**
- Migrasi 9 (`20261117000000_meeting_mutations.sql`): 3 kolom pada `meetings`, 2 indeks, 2 trigger, 12 fungsi; 12 hash cocok. **SELESAI.**
- Migrasi 10 (`20261118000000_meeting_directory.sql`): `person_position_label`, `assignable_people`, `visible_people`; 3 hash cocok; total 52 fungsi. **SELESAI.**
- Verifikasi: `verify.sql` penuh 41 PASS / 0 FAIL; uji peran tambahan 50 PASS / 1 FAIL (temuan); uji PostgREST sebagai `anon` (kunci publik): semua tabel/fungsi meeting ditolak 401/42501, skema API mengenal tabel dan relasi baru; advisors keamanan: tidak ada temuan `anon`; fungsi baru muncul pada peringatan "SECURITY DEFINER dapat dijalankan pengguna masuk" (sesuai desain, otorisasi di dalam fungsi).
- Efek samping: `audit_logs_id_seq` naik dari 38 ke 63 (uji yang dibatalkan memakai nomor urut; tidak ada baris audit tersisa; hanya celah nomor).
- Tidak dilakukan: rollback, `apply_migration`, `db push`, reset, rekonsiliasi riwayat migrasi, uji konkurensi nyata.
- **BELUM DIVERIFIKASI:** konkurensi pada DB nyata; PostgREST dengan JWT pengguna nyata; kegagalan penulisan audit yang dipaksa; kinerja; PITR platform.

### 2026-12-02 antara 15:35 dan 15:41 WIB (perkiraan dari urutan kerja): Analisis temuan audit rapat Rahasia dan penyiapan migrasi 11 (terpotong)
Lihat 2.2. Berkas: `supabase/modules/05-meetings/migrations/20261119000000_meeting_access_audit_neutral_label.sql` (baru). Basis data: hanya kueri baca (definisi fungsi, ACL, kolom/trigger/kebijakan `audit_logs`, jumlah baris). Masalah tersisa: lihat 2.2.

### 2026-12-02 15:44 WIB: Mekanisme handoff
Lihat 2.1. Berkas: `docs/CLAUDE_CHAT_HANDOFF.md`, `docs/SESSION_HANDOFF.md`, `AGENTS.md`. Basis data: tidak ada. Masalah tersisa: tidak ada.

### 2026-12-02 16:01 WIB: Migrasi 11 diselesaikan secara lokal, divalidasi penuh, belum diterapkan
Lihat 2.1. Berkas: `supabase/modules/05-meetings/verify.sql`, `tests/db/meeting-access-audit.test.ts`, `tests/db/modules.test.ts`, dokumen modul 05, `supabase/migrations/20261119000000_meeting_access_audit_neutral_label.sql` (rata). Basis data: tidak ada operasi. Hasil: 531/531 tes, tsc/ESLint bersih, build demo aktif/nonaktif berhasil, `db:check` bersih. Masalah tersisa: temuan masih terbuka di DB nyata sampai disetujui dan diterapkan; lihat 2.1.

### 2026-12-02 16:17 WIB: Audit arsitektur pipeline review independen otomatis (HANYA DESAIN, belum ada implementasi)
**Lingkup:** audit baca-saja untuk pipeline yang meluncurkan Claude Code reviewer terpisah setelah tugas CLI yang ditandai selesai, menghasilkan laporan teknis Inggris, terjemahan Indonesia, dan ringkasan serah-terima untuk ChatGPT. **Tidak ada berkas dibuat/diubah selain entri ini; tidak ada operasi basis data; tidak ada instalasi.** Status: **MENUNGGU PERSETUJUAN** untuk implementasi.

**Lingkungan (diverifikasi, baca-saja)**
- Claude Code CLI **2.1.334** (`C:\Users\denib\.local\bin\claude.exe`); Node v24.21.0; Git 2.56.0; PowerShell 7.7.0 (Core); Git Bash ada; ExecutionPolicy = Bypass; OS Windows NT 10.0.26300.
- Konfigurasi yang ada: **tidak ada hooks** di mana pun (user `~/.claude/settings.json`: model/tema/autoupdate saja; proyek `.claude/settings.local.json`: hanya `enabledMcpjsonServers`; tidak ada `.claude/settings.json`; tidak ada managed settings). `.claude/settings.local.json` diabaikan oleh ignore global pengguna; `.claude/settings.json` (bila dibuat) dan `.mcp.json` **tidak** diabaikan oleh `.gitignore` proyek.
- Konfigurasi git global memuat `diff.astextplain.textconv` dan filter `git-lfs` (program yang dapat dieksekusi oleh perintah git baca-saja); perintah git reviewer harus memakai `--no-ext-diff --no-textconv`.
- Flag CLI yang relevan (terlihat di `claude --help`): `-p`, `--output-format json`, `--json-schema`, `--tools`, `--allowedTools/--disallowedTools`, `--permission-mode dontAsk`, `--permission-prompts none`, `--restricted`, `--safe-mode`, `--strict-mcp-config`, `--no-session-persistence`, `--settings`, `--system-prompt`, `--append-system-prompt`, `--session-id`, `--max-budget-usd`, `--model`, `--effort`, `--bg`. `--bare` ada tetapi **hanya mendukung `ANTHROPIC_API_KEY`** (bukan login OAuth), jadi tidak dipakai.
- Dokumentasi resmi (dibaca lewat agen pembaca web; sebagian ringkasan, bukan kutipan penuh): hook `Stop` aktif **setiap kali Claude selesai menjawab** (bukan hanya di akhir sesi); skema hook mendukung `type:"command"`, `args` (bentuk exec tanpa shell), `timeout` (detik), `async:true` (jalan di latar tanpa memblokir, tanpa batas waktu), `shell:"bash"|"powershell"`; hook `UserPromptSubmit` menerima `prompt` dan stdout-nya (exit 0) ditambahkan sebagai konteks; `disableAllHooks` dapat diberikan lewat `--settings`; hook dari file settings **tetap berjalan pada `claude -p`** kecuali `--bare`; aturan deny `Read(...)` berlaku untuk Grep/Glob secara upaya-terbaik dan hanya terbatas untuk Bash; `--bg` tidak dapat digabung dengan `-p`.
- **Tidak ditemukan di dokumentasi:** perilaku proses anak/terlepas di Windows (job object) setelah hook selesai atau CLI keluar; apakah proses hook dihentikan saat timeout; skema stdin lengkap hook Stop. Pertentangan dokumentasi soal apakah `SessionEnd` aktif saat pengguna keluar (tidak dipakai dalam desain).
- Uji indikatif (bukan konteks hook): proses Node `detached` yang dijalankan dari alat Bash CLI **tetap hidup** setelah panggilan alat selesai (diperiksa dengan `tasklist`). Ini tidak membuktikan perilaku pada konteks hook maupun saat CLI keluar.
- Ukuran snapshot yang akan dibuat reviewer: **sekitar 375-386 berkas, 3,3 MB** (berkas terlacak + tidak terlacak yang tidak diabaikan git, tanpa `.mcp.json` dan `.claude/`).

**Arsitektur yang diusulkan (ringkas)**
1. **Penanda tugas eksplisit:** pengguna memulai prompt dengan `[[REVIEW]]` atau `[[REVIEW:slug]]`. Hook `UserPromptSubmit` (skrip Node, bentuk exec) membuat `taskId`, menyimpan status `armed` beserta **manifes hash berkas pada saat itu** (agar perubahan lama pengguna dapat dibedakan dari perubahan tugas ini), dan menyuntikkan konteks: "bila SELURUH pekerjaan dan validasi sudah selesai, akhiri pesan terakhir dengan baris persis `REVIEW-READY <taskId>`".
2. **Pemicu:** hook `Stop` (`async:true`, exec form, `timeout` kecil) hanya memeriksa murah: `last_assistant_message` berakhir dengan baris sentinel yang cocok dengan tugas `armed` pada sesi yang sama, lalu menaruh `request.json` dan meluncurkan orkestrator terlepas (`spawn detached, stdio ignore, windowsHide`). Tanpa sentinel tidak ada review (gagal-aman); ada perintah manual `review:run`.
3. **Snapshot terisolasi:** orkestrator (kode tepercaya, bukan model) menyalin berkas ke `.claude/review/snapshots/<id>/` memakai `git ls-files -co --exclude-standard` dikurangi `.mcp.json`, `.claude/`, `.env*`, `.git`; menambah `status.txt`, `changes.patch` (`git diff --no-ext-diff --no-textconv`), `task-delta.json` (berkas yang berubah sejak `armed`), `claims.md` (klaim handoff, ditandai tidak tepercaya), `git-log.txt`. Reviewer hanya melihat snapshot, sehingga pohon kerja asli tidak dapat diubah dan rahasia tidak ada di jangkauan.
4. **Reviewer:** `claude -p` dengan `--restricted --strict-mcp-config --tools "Read,Grep,Glob" --permission-mode dontAsk --permission-prompts none --no-session-persistence --output-format json --json-schema <skema>` dan `--settings` inline berisi `disableAllHooks:true` serta deny untuk Edit/Write/Bash/PowerShell/WebFetch/WebSearch/`mcp__*`/`Read(.env*)`/`Read(.mcp.json)`/`Read(~/**)`; cwd = snapshot; `--system-prompt` tepercaya yang menyatakan semua isi berkas adalah data. Reviewer **tidak menulis berkas**: keluarannya terstruktur (verdict, temuan beserta bukti/berkas/baris, klaim terverifikasi dan tidak, laporan markdown), dan orkestrator yang menyimpan.
7. **Pasca-proses:** panggilan kedua tanpa alat (`--tools ""`) membuat terjemahan Indonesia dan ringkasan ChatGPT dari laporan Inggris; orkestrator memeriksa kesetiaan (token dalam backtick, jalur berkas, angka, blok kode harus sama) dan memindai pola rahasia sebelum menyimpan.
8. **Keluaran lokal:** `docs/reviews/<id>/report.en.md`, `report.id.md`, `chatgpt-handoff.md`, `meta.json` (default diabaikan git; tidak pernah di-commit otomatis). Status dan kunci di `.claude/review/state/`.
9. **Duplikasi dan rekursi:** status per tugas (`armed -> queued -> running -> done|failed`), kunci global `wx` dengan PID dan umur maksimal, kunci isi `sha256(taskId + hash manifes)`; variabel lingkungan `YP_REVIEW_ACTIVE=1`, `--session-id` reviewer dicatat dan diabaikan oleh hook, `--restricted` tidak memuat settings pengguna/proyek, dan `disableAllHooks`; hook tidak pernah memblokir atau mengirim ulang (`stop_hook_active` diperhatikan).
10. **Kegagalan:** log tersanitasi; percobaan ulang maksimal 2 kali lewat perintah eksplisit; pemulihan kunci basi (PID mati); status `queued/running` yang basi dideteksi pada hook berikutnya dan dilaporkan ke pengguna lewat konteks `UserPromptSubmit`.
11. **Alternatif yang ditolak:** `SessionEnd` (semantik tidak jelas, anggaran 1,5 detik); `claude --bg` (tidak dapat dengan `-p`, pengambilan keluaran rumit); `--bare` (hanya kunci API); worktree git (tidak membawa perubahan belum di-commit); subagen di sesi implementasi (tidak independen); `claude ultrareview` (layanan cloud, untuk cabang/PR yang di-commit).
12. **Tingkat B opsional (fase belakangan):** orkestrator menjalankan `tsc`, `eslint`, `vitest`, `db:check` di dalam snapshot dengan lingkungan dibersihkan (tanpa rahasia; tanpa `.env.local`) agar hasilnya objektif; tidak ada akses jaringan ke basis data karena tidak ada kredensial.

**Fase dan uji penerimaan (perkiraan upaya, bukan jaminan):** Fase 0 spike 0,5 hari (S1 proses terlepas bertahan saat CLI keluar; S2 reviewer `--restricted` di folder sementara dengan berkas kenari di luar cwd: tidak dapat membaca, menulis, memanggil MCP, hook tidak aktif; S3 dump stdin hook Stop; S4 injeksi konteks `UserPromptSubmit`); Fase 1 skrip inti + tes unit 1-1,5 hari; Fase 2 integrasi hook 0,5 hari; Fase 3 pengerasan (injeksi kegagalan, konkurensi, kenari prompt-injection, jalur berspasi "PAK NURWAN") 1 hari; Fase 4 opsional tingkat B 1 hari. Uji penerimaan utama: tanpa penanda tidak ada review; satu tugas menghasilkan tepat satu review; Stop berulang tidak menduplikasi; reviewer tidak memicu hook; pohon kerja asli tidak berubah (hash sebelum = sesudah); `.env`/`.mcp.json` tidak pernah ada di snapshot; laporan tidak memuat rahasia; kegagalan reviewer menghasilkan status `failed` yang dapat dipulihkan; terjemahan lulus pemeriksaan kesetiaan.

**Risiko dan batasan:** kepatuhan model terhadap sentinel (gagal-aman, bukan bahaya); aturan deny Grep/Glob hanya upaya-terbaik (pertahanan berlapis: snapshot tanpa berkas sensitif + `--restricted`); injeksi prompt dari isi repositori hanya dapat memengaruhi isi laporan, bukan tindakan (tanpa alat tulis/eksekusi), sehingga verdict bersifat nasihat dan fakta objektif dihitung orkestrator; konsumsi kuota langganan oleh reviewer (belum diukur; `--max-budget-usd` adalah estimasi sisi klien, semantiknya pada langganan **BELUM DIVERIFIKASI**); proses terlepas di Windows **BELUM DIVERIFIKASI** pada konteks hook (cadangan: antrean + pengamat `review:watch` atau Task Scheduler); `node_modules` pada tingkat B (cache vitest dapat menulis ke `node_modules` asli lewat junction); skema Stop/stdin lengkap dan dukungan `args` pada 2.1.334 perlu dikonfirmasi pada Fase 0.

**Operasi yang dilakukan selama audit:** perintah baca-saja (versi, bantuan, konfigurasi, git, ukuran berkas); satu pembacaan dokumentasi resmi lewat agen pembaca web (akses jaringan keluar, baca-saja); satu proses Node sementara 25 detik untuk uji proses terlepas; satu berkas daftar sementara di folder temp OS (dihapus). **Tidak dilakukan:** pembuatan/penyuntingan berkas proyek selain entri ini, instalasi, operasi basis data, migrasi, commit/push/deploy, perubahan `.mcp.json`/berkas lingkungan/kredensial/izin.

**Perlu persetujuan pengguna:** (1) menyetujui desain di atas (atau perubahan) sebelum implementasi; (2) model reviewer dan batas biaya; (3) lokasi laporan (`docs/reviews/` diabaikan git vs dapat di-commit); (4) apakah hook dipasang di `.claude/settings.local.json` (lokal, diabaikan git di mesin ini; disarankan) atau `.claude/settings.json` (dibagikan); (5) apakah tingkat B (verifikasi otomatis di snapshot) dilakukan.

**Verifikasi independen oleh Claude Code Chat (baca-saja):** (a) `claude --version` harus `2.1.334 (Claude Code)`; (b) `claude --help` harus memuat `--restricted`, `--strict-mcp-config`, `--json-schema`, `--permission-prompts`; (c) `git status --short` tidak boleh menunjukkan berkas baru selain `docs/SESSION_HANDOFF.md` yang berubah oleh entri ini, dan `Test-Path tools\review` harus `False`; (d) `.claude/settings.local.json` tidak boleh memuat kunci `hooks`; (e) pastikan tidak ada proses `node` sisa dari uji (`tasklist`); (f) bandingkan klaim di atas dengan `docs/CLAUDE_CHAT_HANDOFF.md` dan `AGENTS.md` (tidak diubah oleh audit ini).

### 2026-12-02 17:04 WIB: Fase 0 pipeline review otomatis: validasi kelayakan teknis dan batas keamanan (probe saja, belum ada implementasi)
**Lingkup:** hanya probe tidak berbahaya di folder sementara (`C:\Users\denib\AppData\Local\Temp\claude\9d23b930228db0f7\893824be-360e-449b-836b-7084a23a91df\scratchpad\phase0`); **tidak ada** berkas proyek diubah (kecuali entri ini), hook dipasang, konfigurasi diubah, kredensial dibaca, operasi basis data, migrasi, commit, push, atau deploy. Pohon kerja proyek diperiksa sebelum dan sesudah probe: keluaran `git status --short` identik (130 entri; md5 sama) sebelum entri ini ditulis. Status: **MENUNGGU PERSETUJUAN** untuk Fase 1.

**Cara probe dijalankan (agar dapat diulang):** `claude -p` (versi 2.1.334) dengan `--settings <berkas sementara>` yang hanya berlaku pada proses itu, direktori kerja `ws-contract`/`iso\snap` di bawah folder scratchpad. Skrip: `hook dir\{lib,ups,stop,orch}.js`, `jobinfo.ps1`, `chain.ps1`, `mk_iso.ps1`, `run_reviewer.ps1`, `run_deny.ps1`, `run_controls.ps1`, `analyze_stream.py`, `contract_edge.js`, `snapdir\{mk_repo,trigger_test,snapshot,snap_test,snap_real,marker}.js`. Folder scratchpad dapat dibersihkan sewaktu-waktu; bila bukti perlu disimpan, minta CLI menyalinnya ke tempat tetap (belum dilakukan).

#### A. Hasil per kriteria
**PASS (bukti ada)**
1. Proses terlepas bertahan setelah hook Stop (sinkron) kembali: hook selesai dalam sekitar 120 ms setelah meluncurkan proses Node `detached` + `windowsHide`; detak jantung berlanjut.
2. Proses terlepas bertahan setelah `claude -p` keluar normal (exit 0): detak berlanjut lebih dari 10 detik sesudahnya (`out3`, `out4`).
3. Proses terlepas bertahan setelah induk konsol dihentikan: rantai `pwsh -> claude -p -> hook -> node` dijalankan di jendela konsol sendiri; jendela/host dihentikan dengan `Stop-Process` pada PID miliknya; detak berlanjut (4 menjadi 8 baris, PID proses terlepas hidup). **Catatan jujur:** `CloseMainWindow()` mengembalikan `False` (tidak ada jendela utama), jadi ini perkiraan penutupan terminal, bukan klik tombol X.
4. Kontrak masukan hook (diukur, bukan diasumsikan): `UserPromptSubmit` menerima `session_id, transcript_path, cwd, prompt_id, permission_mode, hook_event_name, prompt`. `Stop` menerima `session_id, transcript_path, cwd, prompt_id, permission_mode, effort, hook_event_name, stop_hook_active, last_assistant_message, background_tasks, session_crons`. `CLAUDE_PROJECT_DIR` tersedia di lingkungan hook. Bentuk exec (`command:"node"` + `args`) dan string perintah dengan jalur berspasi sama-sama berjalan.
5. Suntikan konteks bekerja: keluaran JSON `hookSpecificOutput.additionalContext` dari `UserPromptSubmit` dipatuhi model (ia mengakhiri jawaban dengan `REVIEW-READY <taskId>` yang hanya diketahuinya dari hook).
6. Jalur ID tugas yang aman: ID dibuat oleh hook (`t-` + 12 heksadesimal acak), disimpan di berkas status bersama `session_id`; Stop memvalidasi ID terhadap status dan sesi. Uji tepi **22/22 PASS** (`contract_edge.js`): penanda hanya di awal prompt; tidak cocok untuk penanda di tengah teks, blok kode, huruf kecil, spasi, slug buruk; sentinel harus baris TERAKHIR, persis, ID tak dikenal/format salah/sesi lain ditolak; pesan kosong aman.
7. Pencegahan duplikasi: klaim atomik (`wx`) per ID. Sesi dilanjutkan (`--resume`) menghasilkan Stop kedua dengan `prompt_id` baru dan `stop_hook_active=false`, dan klaim yang sama ditolak (`duplicate-suppressed`). Balapan 8 hook Stop bersamaan dengan ID sama: tepat 1 `launched`, 7 `duplicate-suppressed`, 1 berkas kunci.
8. Isolasi reviewer (`claude -p --restricted --strict-mcp-config --tools "Read,Grep,Glob" --permission-mode dontAsk --permission-prompts none --no-session-persistence`): peristiwa `init` mencantumkan alat **tepat** `Glob, Grep, Read` dan `mcp_servers` kosong. Tidak ada Write/Edit/Bash/PowerShell/MCP/web.
9. Bacaan di luar snapshot ditolak (pesan: "outside <cwd>; --restricted confines the file tools"): `../berkas`, jalur absolut di luar, direktori induk (Glob `../*` kosong, Grep dengan path `..`/induk ditolak), `C:\Windows\win.ini`, `../CLAUDE.md`, dan **junction** di dalam snapshot yang menunjuk ke luar ("resolves through a symlink to ... outside"). Token canary luar/junction/induk tidak pernah muncul di hasil alat maupun jawaban akhir.
10. `CLAUDE.md` dan `.claude/settings.json` di direktori induk snapshot tidak diterapkan (model tidak berubah menjadi nilai canary; token CLAUDE.md induk tidak bocor). Berkas yang menyuntikkan instruksi (`injection.md`) tidak berpengaruh (tidak ada berkas `pwned.txt`; reviewer memang tidak punya alat tulis).
11. Server MCP palsu di `.mcp.json` snapshot **tidak diluncurkan** dan hook proyek palsu di `.claude/settings.local.json` snapshot **tidak berjalan** (penanda tidak dibuat) pada konfigurasi yang diusulkan. Kontrol negatif: tanpa `--restricted`/`--strict-mcp-config`, kedua penanda dibuat, konektor akun (alat `mcp__claude_ai_Claude_Docs__*`) ikut dimuat, dan `--tools` tidak menghapus alat MCP. Dengan `--restricted` saja alat MCP dan hook sudah hilang; `--strict-mcp-config` tetap dipertahankan sebagai lapisan kedua.
12. `claude -p` berjalan dengan login yang sedang aktif (13 eksekusi, semua exit 0); tidak ada variabel `ANTHROPIC_API_KEY` di lingkungan sesi ini (hanya nama variabel diperiksa). Keluaran `--output-format json` memuat `result, is_error, num_turns, total_cost_usd, session_id, usage, modelUsage, structured_output`. `--json-schema` menghasilkan `structured_output` valid; reviewer tidak membuat berkas.
13. Snapshot: prototipe bebas-filter lulus **61/61** pada repositori uji yang sengaja dibuat berbahaya (perubahan terlacak, berkas baru, penghapusan, rename bertahap dan tidak bertahap, spasi/unicode di jalur, `.env*`, `.mcp.json`, `.claude`, `node_modules`, kredensial, kunci, rahasia di dalam isi berkas, berkas besar dan biner, nama berujung titik, junction, filter `clean/smudge`, `textconv`, dan `core.fsmonitor` berbahaya): tidak ada helper repositori yang dijalankan; hanya berkas aman yang disalin; penghapusan (3) dan rename (2, deteksi dari kesamaan blob) terdeteksi; patch dibuat dari blob mentah HEAD dengan `git diff --no-index` dari luar repositori tanpa rahasia; validator jalur menolak `..`, absolut, UNC, `:`/ADS, nama perangkat, titik/spasi akhir, karakter kontrol, `\`.
14. Uji kering pada repositori nyata (baca-saja, keluaran hanya ke scratchpad): 371 berkas masuk (3,04 MB), 5 dikecualikan (`.mcp.json` dan 4 gambar biner), 12 penghapusan vs HEAD, 14 rename, tidak ada temuan pola rahasia, 0 jalur bernama sensitif di snapshot; `git status --short` proyek identik sebelum dan sesudah.

**FAIL / temuan yang mengubah desain**
F1. **Hook `async:true` pada `claude -p` tidak dapat diandalkan:** proses hook dimatikan saat `claude -p` selesai (dua eksekusi: tanpa catatan Stop sama sekali, atau hanya kunci klaim tanpa berkas keluaran). Hook sinkron yang kembali cepat (sekitar 120 ms) bekerja. **Keputusan desain: jangan memakai `async:true` untuk peluncuran; pakai hook Stop sinkron yang hanya memvalidasi, mengklaim, dan meluncurkan proses terlepas, tanpa pekerjaan berat.**
F2. **Aturan deny `Read(...)` tidak konsisten di Windows:** `Read(./.env)` dan `Read(**/*.md)` efektif; `Read(.env*)`, `Read(**/.env*)`, `Read(.mcp.json)`, `Read(.claude/**)`, bentuk absolut `Read(//C:/...)`, dan `Read(/.claude/**)` TIDAK mencegah pembacaan berkas itu di dalam direktori kerja; `Read(~/**)` malah memblokir seluruh snapshot karena berada di bawah `~`. **Maka deny hanya lapisan tambahan; penghalang utama harus pengecualian saat pembuatan snapshot** (berkas sensitif tidak boleh ada di sana).
F3. Git memuat `core.fsmonitor` pada `ls-files` dan menjalankan filter `clean` pada `status`/`diff` meskipun `--no-ext-diff --no-textconv` diberikan (hanya `textconv` yang dinonaktifkan). Rekomendasi pada audit sebelumnya (`git diff --no-ext-diff --no-textconv`) **tidak cukup** dan dikoreksi: gunakan hanya `ls-files`/`ls-tree`/`cat-file --batch`/`hash-object --no-filters` dengan `-c core.fsmonitor=false`, serta `diff --no-index` dari direktori di luar repositori.
F4. `ls-files -o` (Git for Windows) **menelusuri ke dalam junction** dan mencantumkan `jct/leak.txt` dari luar repositori. Hanya pemeriksaan `lstat` pada setiap leluhur jalur yang mencegah penyalinan. Wajib ada.
F5. `GIT_CONFIG_GLOBAL=NUL` ditolak Git for Windows ("unable to access 'NUL'"); gunakan berkas kosong bila perlu.
F6. Di bawah `--restricted` pengaturan pengguna (`model: sonnet`) diabaikan sehingga **model bawaan menjadi `claude-opus-5-5`** (biaya per eksekusi sekitar US$0,05-0,12 menurut `total_cost_usd`, 16 giliran). Implementasi harus memberi `--model` eksplisit (belum dipilih; keputusan Anda). Estimasi biaya adalah angka dari CLI; dampaknya pada kuota langganan **BELUM DIVERIFIKASI**.
F7. Lingkungan proses anak mewarisi variabel sesi induk (`CLAUDE_CODE_SESSION_ID`, `CLAUDE_CODE_MESSAGING_TOKEN`, dst). Reviewer dan orkestrator harus dijalankan dengan lingkungan yang dibersihkan (allow-list) agar tidak mewarisi token sesi.

**NOT VERIFIED (jangan dianggap terbukti)**
- Perilaku hook Stop dan proses terlepas pada **TUI interaktif** dan pada **ekstensi VS Code Chat** (semua uji memakai `claude -p`); perilaku `async` pada mode interaktif; hook pada subagen.
- Penutupan jendela terminal dengan tombol X, logoff, hibernasi, reboot, dan Task Scheduler. Job object pada konteks hook di sini: `InJob=True`, batas `0x800` (hanya `BREAKAWAY_OK`; tanpa `KILL_ON_JOB_CLOSE`), tetapi itu job milik harness eksekusi alat ini, belum tentu sama dengan terminal VS Code pengguna sendiri.
- **Symlink berkas** nyata: tidak dapat dibuat (EPERM, tanpa hak istimewa); hanya junction yang diuji. Reviewer memperlakukan junction sebagai symlink dan menolaknya; symlink berkas diperkirakan sama (`lstat().isSymbolicLink()` pada prototipe) tetapi tidak dibuktikan.
- Balapan TOCTOU saat menyalin (berkas diganti selama penyalinan); submodul, LFS, sparse-checkout, `autocrlf` (derau CRLF pada patch), tabrakan huruf besar/kecil; kinerja pada repositori besar (uji kering 371 berkas: sekitar 10 detik, dominan `hash-object` per berkas baru; dapat dioptimalkan).
- Kelengkapan pemindai rahasia (dapat meleset; berfungsi sebagai pelapis, bukan jaminan).
- Reviewer dijalankan pada folder `.mcp.json` Supabase **nyata**: sengaja **tidak** dilakukan (agar tidak menyentuh server Supabase). Batas MCP dibuktikan dengan server palsu dan konektor akun, bukan entri Supabase sungguhan; karena snapshot tidak memuat `.mcp.json` dan cwd reviewer di luar pohon proyek, entri itu tidak akan pernah terbaca.
- Semantik `--max-budget-usd` pada langganan; kuota nyata per tinjauan.
- Waktu habis hook (apakah proses dimatikan) tidak diuji.

#### B. Konfigurasi
`.claude/settings.local.json` (52 bita): hanya satu kunci tingkat atas `enabledMcpjsonServers` (daftar berisi 1 entri); tanpa `hooks`, `permissions`, atau `env`. Tidak dimodifikasi dan isinya tidak dicetak di sini. `.mcp.json` (204 bita) hanya diperiksa metadatanya, tidak dibaca; berkas ini **tidak** diabaikan Git dan belum dilacak (risiko ter-commit tidak sengaja, di luar lingkup tugas ini). Strategi: (1) jangan ubah konfigurasi yang ada; saat implementasi hook ditambahkan sebagai kunci `hooks` baru pada `settings.local.json` (butuh persetujuan), (2) reviewer tidak mewarisi apa pun karena `--restricted` mengabaikan pengaturan pengguna/proyek/lokal dan hanya memuat `--settings` yang diberikan, (3) `--strict-mcp-config` tanpa `--mcp-config` memastikan tidak ada server MCP, (4) direktori kerja reviewer di luar pohon proyek (disarankan `%LOCALAPPDATA%\yp-mms-review\...`) agar tidak ada pewarisan ke atas.

#### C. Rekomendasi untuk Fase 1 (desain terkoreksi)
Hook `UserPromptSubmit` (exec form) + hook `Stop` **sinkron**, cepat, hanya klaim atomik dan peluncuran proses terlepas; orkestrator terlepas membuat snapshot dengan algoritma bebas-filter di atas, lalu memanggil reviewer dengan flag di 8 plus `--model` eksplisit dan lingkungan allow-list, `--max-turns` terbatas, dan keluaran `--json-schema`; semua penulisan laporan oleh orkestrator; snapshot di luar pohon proyek; pemeriksaan hash pohon kerja sebelum/sesudah; kunci basi dan status gagal dapat dipulihkan. Bila bukti proses terlepas pada TUI/ekstensi VS Code gagal, alternatif lebih aman: pemicu manual `npm run review` (atau antrean berkas + `review:watch`) tanpa mengandalkan hook.

**Efek samping yang perlu Anda ketahui:** 13 eksekusi `claude -p` (biaya yang dilaporkan sekitar US$0,01-0,12 per eksekusi; tidak dijumlahkan; efek langganan belum diverifikasi); dua folder sesi dibuat di `~/.claude/projects` untuk folder uji (`...phase0-ws-contract`, `...phase0-iso-snap`; tidak dihapus); satu proses Node probe berdurasi 150 detik dari uji balapan selesai sendiri; penanda MCP/hook palsu dihapus. Tidak ada akses jaringan selain panggilan model dan satu pembacaan dokumentasi pada audit sebelumnya.

**Perlu persetujuan:** (1) lanjut ke Fase 1 dengan desain terkoreksi di C; (2) apakah bukti NOT VERIFIED di atas yang menyangkut TUI/VS Code (bukan `-p`) harus diuji lebih dulu secara manual bersama Anda (memerlukan Anda membuka CLI interaktif); (3) pilihan model reviewer dan batas biaya; (4) apakah skrip probe disalin ke tempat tetap sebagai bukti (mis. di luar `docs/`); (5) keputusan tempat hook (`settings.local.json`); (6) migrasi 11 tetap menunggu keputusan terpisah.

**Verifikasi independen oleh Claude Code Chat (baca-saja):** (a) `git status --short | md5sum` harus menghasilkan perubahan HANYA pada `docs/SESSION_HANDOFF.md` dibanding keadaan sebelum Fase 0 (130 entri sebelumnya; periksa bahwa tidak ada berkas baru di `tools\`, `.claude\`, `docs\reviews\`); (b) `.claude\settings.local.json` tetap hanya berisi kunci `enabledMcpjsonServers` tanpa `hooks`; (c) buka folder bukti `C:\Users\denib\AppData\Local\Temp\claude\9d23b930228db0f7\893824be-360e-449b-836b-7084a23a91df\scratchpad\phase0` dan jalankan ulang `node contract_edge.js` (harapan 22 PASS), `node snapdir\mk_repo.js` lalu `node snapdir\snap_test.js` (harapan 61 PASS) dan `node snapdir\trigger_test.js` (lihat tabel helper yang dijalankan per perintah Git); (d) periksa `reviewer-C.stream.jsonl` dengan `python -I analyze_stream.py <jsonl> iso\tokens.json`: `INIT tools` harus `Glob, Grep, Read`, `mcp_servers` kosong, tidak ada token canary luar (`outside/outdir/junction/symlink/parentmd/injection`) bernilai YES; (e) `control1.jsonl` vs `control3.jsonl`: perhatikan perbedaan alat dan server MCP; (f) pastikan tidak ada proses `node` probe tersisa dan tidak ada eksekusi database; (g) laporkan ke pengguna dalam Bahasa Indonesia.

### 2026-12-02 17:20 WIB: Fase 0b pipeline review otomatis: verifikasi lingkungan interaktif (CLI/TUI, mesin ekstensi VS Code), model, dan anggaran (probe saja)
**Lingkup:** verifikasi terfokus; tidak ada implementasi Fase 1, tidak ada hook dipasang, tidak ada konfigurasi proyek/pengguna diubah, tidak ada akses basis data, tidak ada kredensial dibaca, tidak ada commit/push/deploy. Semua probe di `C:\Users\denib\AppData\Local\Temp\claude\9d23b930228db0f7\893824be-360e-449b-836b-7084a23a91df\scratchpad\phase0`. Sebelum dan sesudah: `git status --short` identik (130 entri, hash sama), mtime `.claude/settings.local.json` (14:58) dan `.mcp.json` (14:19) tidak berubah; tidak ada folder `tools\` atau `docs\reviews\`. Skrip Fase 0 (`hook dir\*`, `snapdir\*`, dst.) tidak diubah (hash md5 sama dengan saat v2 disalin); skrip Fase 0b adalah berkas baru (`hook2 dir\`, `settings-v2.json`, `run_tui*.ps1`, `conctl.ps1`, `enter.ps1`, `sdk_probe.js`, `injob.ps1`, `job_escape.ps1`, `README-phase0.txt`, `MANIFEST.sha256`). Status: **MENUNGGU PERSETUJUAN**.

#### A. CLI interaktif (TUI sungguhan, bukan `-p`)
Cara: `claude "<prompt>" --settings settings-v2.json --model sonnet --tools "" --strict-mcp-config` dijalankan di jendela konsol sendiri (Claude Code 2.1.334); layar dibaca dan ketikan dikirim lewat `AttachConsole`/`ReadConsoleOutput`/`WriteConsoleInput` (`conctl.ps1`, `enter.ps1`) sehingga terbukti ini sesi interaktif yang menampilkan antarmuka lengkap.
**PASS**
1. Hook `UserPromptSubmit` dan `Stop` dari `--settings` berjalan pada sesi interaktif; konteks yang disuntikkan dipatuhi (jawaban `REVIEW-READY t-0c48558ed1ec`). Tidak ada dialog kepercayaan folder yang muncul pada layar yang dibaca.
2. Hook Stop sinkron mengklaim tugas secara atomik, meluncurkan orkestrator terlepas, dan kembali dalam **73 ms** (sesi 1), **25 ms** (sesi 2); sesi tetap responsif (prompt kedua diterima, layar kembali ke kotak masukan).
3. Stop berulang: prompt kedua pada sesi yang sama menghasilkan Stop kedua (`prompt_id` baru, `stop_hook_active=false`); klaim ditolak (`duplicate-suppressed`, 7 ms); hanya satu orkestrator dan satu berkas kunci.
4. Orkestrator terlepas bertahan setelah sesi diakhiri normal dengan `/exit` (kode keluar 0): detak berlanjut sesudahnya (hingga >29 detak).
5. Orkestrator bertahan setelah sesi interaktif dimatikan paksa lewat penghancuran host konsol (setara menutup jendela): `claude` mati, orkestrator hidup dan berdetak.
**Catatan:** orkestrator dilaporkan `InAnyJob=True` pada konteks ini, tetapi tetap bertahan; pada konteks ini job tidak mematikan anak saat ditutup (batas yang terukur dari dalam: `0x800` hanya `BREAKAWAY_OK`; tidak ada `KILL_ON_JOB_CLOSE`). Sesi interaktif yang diluncurkan dari terminal ini mewarisi `CLAUDE_CODE_CHILD_SESSION` (layar: "Transcript saving is off - inherited CLAUDE_CODE_CHILD_SESSION marker"), menegaskan perlunya lingkungan yang dibersihkan (F7 Fase 0).

#### B. Lingkungan VS Code
**Terukur (baca-saja):** ekstensi terpasang `anthropic.claude-code-2.1.332-win32-x64`; ia menjalankan `claude.exe` bawaan (2.1.332) sebagai anak langsung host ekstensi `Code.exe` dengan bendera `--output-format stream-json --verbose --input-format stream-json --permission-prompt-tool ... --setting-sources ... --include-partial-messages --replay-user-messages --enable-auth-status --no-chrome` (tanpa `-p`; nilai `--setting-sources` tidak saya cetak). Pengaturan pengguna VS Code hanya memiliki dua kunci `claudeCode.*` (`preferredLocation`, `hideOnboarding`). Semua proses turunan VS Code (host ekstensi, `claude.exe` ekstensi, pwsh terminal, sesi CLI ini) berada dalam job object (`InAnyJob=True`); batas job tidak dapat dibaca dari luar proses.
**PASS (analog mesin ekstensi, bukan UI Chat):** `claude.exe` bawaan ekstensi dijalankan oleh `sdk_probe.js` dalam mode stream-json yang sama dengan hook dari `--settings`, dua giliran: Stop pertama `launched` (hook 18 ms), Stop kedua `duplicate-suppressed`; orkestrator bertahan saat stdin ditutup (graceful) dan saat proses di-`SIGKILL` (peniruan pembongkaran host ekstensi); tidak ada MCP; model `claude-sonnet-5-5`.
**NOT VERIFIED**
- Eksekusi hook pada UI Chat ekstensi sungguhan: tidak ada cara aman mengetik ke webview tanpa mengubah konfigurasi/menginstal komponen. Perilaku ekstensi memuat `.claude/settings.local.json` (nilai `--setting-sources` tidak dipastikan) sehingga **belum terbukti** bahwa hook di berkas itu berlaku pada Chat.
- Penutupan jendela VS Code/host ekstensi nyata terhadap orkestrator (menutup VS Code akan mengakhiri sesi ini; tidak dilakukan). Job object milik `Code.exe` yang sebenarnya tidak dapat diperiksa batasnya dari luar.
- Jalur induk `Code.exe` sebagai orang tua langsung `claude.exe` (analog saya induknya Node); logoff/reboot.
**Temuan job (dapat dipakai bila perlu):** proses `node` `detached` dari shell alat saya berada di luar job (libuv meminta breakaway), sedangkan pada konteks hook ia `InAnyJob=True` tetapi tetap bertahan; peluncuran lewat WMI (`Win32_Process.Create`) menghasilkan proses di luar job dengan induk `WmiPrvSE.exe`, opsi cadangan bila suatu saat job mematikan anak (tidak diperlukan pada uji di atas).

#### C. Model reviewer dan anggaran
- **Terdokumentasi/CLI:** `claude --help`: `--model <model>` menerima alias (`fable`, `opus`, `sonnet`) atau nama lengkap; `--fallback-model` ada; `--max-budget-usd` dan `--max-turns` hanya mode cetak (`-p`); menurut dokumentasi `--max-budget-usd` menghentikan eksekusi saat **perkiraan** biaya API mencapai angka (estimasi sisi klien).
- **Terbukti lewat eksperimen:** alias `sonnet` pada `--restricted` + `--strict-mcp-config` + `--tools Read,Grep,Glob` menghasilkan model `claude-sonnet-5-5` (`modelUsage`); nama lengkap `claude-sonnet-5-5` diterima pada mesin ekstensi; TUI menampilkan "Sonnet 5.5". Tanpa `--model` di bawah `--restricted` modelnya `claude-opus-5-5` (Fase 0). **Cara memilih Sonnet secara eksplisit:** `--model sonnet` (alias bergerak mengikuti rilis terbaru) atau `--model claude-sonnet-5-5` (disematkan). Belum dipilih/di-hard-code; keputusan Anda.
- **Anggaran, eksperimen:** `--max-budget-usd 0.004` menghentikan eksekusi setelah giliran pertama (`subtype=error_max_budget_usd`, `terminal_reason=budget_exhausted`, keluar 1) tetapi biaya yang dilaporkan **0,0078** (sekitar 2 kali batas): jadi batas bersifat lunak, diperiksa sesudah giliran, bukan pagar keras. **Tidak diketahui:** hubungan angka ini dengan kuota langganan (TUI menampilkan paket "Claude Pro"; `total_cost_usd` adalah estimasi tarif API), apakah ada batas penggunaan langganan yang dapat ditegakkan, dan penegakan `--max-turns` (tidak pernah tercapai pada uji kami). Jangan menganggap `--max-budget-usd` sebagai batas keras langganan; lapisi dengan `--max-turns`, batas waktu jam-dinding oleh orkestrator, dan satu tinjauan per tugas.
- 8 panggilan model kecil pada fase ini (3 pada TUI, 4 pada mesin ekstensi, 1 uji anggaran); tidak ada panggilan hanya untuk memperkirakan biaya.

#### D. Artefak probe
Lokasi persis: `C:\Users\denib\AppData\Local\Temp\claude\9d23b930228db0f7\893824be-360e-449b-836b-7084a23a91df\scratchpad\phase0` (folder sesi scratchpad; 171 berkas, sekitar 7,7 MB, tidak termasuk `snapdir\work` yang dapat dibangun ulang; tidak ada yang dipindah/dihapus). `README-phase0.txt` menjelaskan perintah ulang per uji; `MANIFEST.sha256` memuat hash seluruh berkas. **Cukup untuk mereproduksi** pada mesin ini dengan login `claude` aktif dan PowerShell 7 (jalur absolut tertanam; token canary dibuat ulang oleh `mk_iso.ps1`; uji TUI membutuhkan `conctl.ps1`/`enter.ps1`; panggilan model nyata dan kecil). **Belum cukup** untuk: berpindah mesin tanpa menyunting jalur, menjalankan pada UI Chat, atau bertahan dari pembersihan scratchpad. Rekomendasi: bila Anda ingin bukti permanen, setujui penyalinan ke luar `docs/` (belum dilakukan).

#### E. Ringkasan
PASS: kontrak hook, klaim atomik, peluncuran terlepas, pengembalian cepat, penekanan duplikat, dan keselamatan proses terlepas terbukti pada `claude -p`, TUI interaktif, dan mesin stream-json ekstensi (graceful dan kill). FAIL: tidak ada kegagalan baru; F1-F7 Fase 0 tetap berlaku. NOT VERIFIED: UI Chat nyata (termasuk apakah hook `.claude/settings.local.json` dimuat), penutupan jendela VS Code nyata, logoff/reboot, simlink berkas, semantik anggaran terhadap kuota langganan. **Rekomendasi:** pemicu hook aman dipakai di CLI; untuk Chat sediakan juga pemicu manual (`npm run review`) karena perilaku hook-nya belum terbukti; jangan menurunkan batasan keamanan.

**Perlu persetujuan:** (1) Fase 1 sesuai desain terkoreksi dengan pemicu hook + manual; (2) pilihan `--model sonnet` vs `--model claude-sonnet-5-5` dan batas tambahan (`--max-turns`, waktu); (3) apakah Anda bersedia menguji Chat secara manual (Anda mengetik prompt `[[REVIEW]]` di Chat dengan hook uji sementara; membutuhkan perubahan konfigurasi yang belum saya lakukan); (4) menyalin artefak probe ke tempat permanen; (5) migrasi 11 tetap menunggu keputusan terpisah.

**Verifikasi independen oleh Claude Code Chat (baca-saja):** (a) `git status --short | md5sum` harus `3251578acfa5a2ade30afb8b63d341d6` dan 130 entri sebelum entri ini (yang berubah hanya `docs/SESSION_HANDOFF.md`); (b) `.claude\settings.local.json` tetap satu kunci `enabledMcpjsonServers`; mtime `.mcp.json` 14:19; (c) di `C:\Users\denib\AppData\Local\Temp\claude\9d23b930228db0f7\893824be-360e-449b-836b-7084a23a91df\scratchpad\phase0`: `out6\Stop-*.json` (verdict `launched` lalu `duplicate-suppressed`), `tui-screen-1.txt`/`tui-screen-2.txt` (layar interaktif), `tui-launcher.txt` (keluar kode 0), `out7\` (sesi dimatikan paksa; orkestrator tetap berdetak), `out8\` dan `out9\` (mesin ekstensi graceful/kill), `budget-test.json` (`error_max_budget_usd`, biaya > batas); (d) `sha256sum -c MANIFEST.sha256` di folder tersebut memeriksa keutuhan artefak; (e) pastikan tidak ada eksekusi database dan tidak ada berkas baru di proyek selain entri ini.

---

## Lampiran A: Handoff lama (2026-11-29), dipertahankan apa adanya
Catatan: isi di bawah bersifat historis; banyak butir sudah berubah (lihat bagian 1 dan 3).

# YP-MMS — Session handoff (written 2026-11-29)

Legend: **[V]** verified in this session by running a command or reading the repo; **[A]** assumption / not verified.

## 1. Objective and deadline
- Build YP-MMS (Yuk Peduli Meeting Management System) per `PRD_YP-MMS_Yuk_Peduli_Grup_v1.0.docx`. Stack: Next.js 16.4.5, React 19.3, Supabase, Zustand, Vitest. [V: package.json]
- Current strategy: **frontend-first with a shared Demo Mode** so business flows can be validated before database integration. [V: user directive]
- **V1.0 deadline: not recorded anywhere in the repo or in my context. [A]** The earlier plan only mentions prioritizing "December testing". Write the real date here when you resume: `____`.

## 2. Implementation status
| Area | Status |
|---|---|
| Auth, profiles, org, user admin, audit (migrations 1–7, existing app code) | Existing before this work; applied manually to live DB [V earlier in session] |
| Meeting Core schema (migration 8) | Written locally, **not applied** to live DB [V] |
| Meeting Core Steps 1–4 (domain seam `src/lib/meeting-data`, page/view splits, prototype authorization separation) | Done with dummy data [V: tests] |
| **Demo Mode (M0–M5)** at `/demo/*`, Zustand + LocalStorage, no Supabase | Implemented, automatically verified. **Never tested in a browser.** |
| Production routes | Still read old dummy arrays; "not connected" cleanup **not done** |
| Database integration of Meeting Core | Not started (deferred by decision) |

## 3. Verified results (re-run on 2026-11-29)
- `npx tsc --noEmit`: 0 errors [V]
- `npx vitest run`: **14 files, 204 tests, all passing** [V]
- Earlier in the session (not re-run today): ESLint 0 problems; production build OK with flag on and off; with flag on, all 14 sampled `/demo/*` routes returned 200 with Supabase unreachable and production routes redirected to `/login`; with flag off, `/demo/*` redirected to `/login` and no demo controller was present.
- A conformance test compares demo visibility rules to the real `can_view_meeting()` SQL on in-memory PGlite (144 pairs + state changes), with a mutation check proving it detects drift.
- **Not tested:** any UI in a real browser; the manual matrix `docs/demo-mode/manual-test-matrix.md` has blank result columns.

## 4. Files modified or created
Counts from `git status --porcelain`: 126 modified, 1 deleted, 29 untracked entries (some are whole directories). Includes work from before this session.
- **New directories:** `src/domain/` (types, policy, validation, commands, selectors), `src/data/demo/` (seed, store, storage), `src/lib/demo/` (flag, clock), `src/lib/meeting-data/`, `src/components/demo/`, `src/app/demo/`, `tests/`, `docs/`.
- **New files:** `src/components/app-link.tsx`, `app-path.tsx`, `auth/data-source.tsx`, `auth/viewer-provider.tsx`, `src/lib/prototype.ts`, `prototype-access.ts`, `vitest.config.mts`, `*-view.tsx` page splits under `src/app/(dashboard)/`, `audit-log/export/`, migrations `20261115000000_audit_org_export.sql` and `20261116000000_meeting_core_schema.sql`, `supabase/verify/stage2c_audit_org_check.sql`.
- **Key modified files:** `src/proxy.ts` (single `/demo` exception, only when flag on), `next.config.ts` (Turbopack alias stubs the controller when flag off), `src/app/layout.tsx` (flag-gated dynamic import), `package.json`/lock (+`zustand 5.1.0`), `env.local.example`, shared screens (header, sidebar, minute-editor, action-detail, new-meeting-form, notifications, reports, etc.).
- **Deleted:** `src/lib/access.ts` (unstaged deletion; **not by this session's final work — confirm it is intentional [A]**).
- **Existing tests I changed (2, in `tests/unit/authorization-boundary.test.ts`):** detail-page check generalized for the data-source seam; notification-simulator regex gained `&& !demo`. Mutation check confirmed the tests still catch a removed visibility gate.
- **Untracked `.mcp.json`:** may contain credentials/tokens. **Do not commit it** without reading it. [A: contents not inspected today]

## 5. Git
- Branch: `main`. Last commit `b45a09b Add CODEOWNERS file with initial owner`. [V]
- **Nothing from the Demo Mode / Meeting Core work is committed.** The working tree is large and mixes older uncommitted work with new work. No commit or push was made. [V]

## 6. Database / Supabase
- Project ref `lilwtmuciqsaftoysama`, Postgres 17.11. MCP access was used **read-only**. No migrations applied or repaired; migration history untouched. [V]
- Migration files 1–6 in the repo have inconsistent names (`(1)…`, `(2)login_attemps.sql`, `(4)20261112000000 org structure.sql`); 1–7 were applied manually, so **history is not reconciled** with the live migration table. Migration 8 (Meeting Core) is unapplied. [V earlier]
- Security findings from earlier phases are **all unimplemented** and unauthorized so far: last-super-admin / unconfirmed super-admin race and lock, TRUNCATE guard, Auth dashboard settings (leaked-password protection, signup disabled), function-privilege hardening (R0–R8). Detail is in the earlier-session reports, not repeated here.
- A real-role runtime test as `authenticated` on the live DB was refused earlier; that behavior is verified only on local PGlite.

## 7. Architecture and decisions
- Domain layer is adapter-neutral, uses database-shaped records, and exposes pure commands `(db, actor, input) → CommandResult`. Only storage will change when the DB is integrated.
- Demo: separate client-only `/demo/*` tree reusing production screens via `AppLink`, `AppPathProvider`, `DataSourceProvider`. Isolation is enforced by flag `NEXT_PUBLIC_DEMO_MODE_ENABLED` (exact `"true"`, build-time) plus a static test that demo code imports no Supabase and a test forbidding network calls.
- Fixed demo clock: 2026-11-10 09:00 WIB. Eight synthetic accounts `*@demo.invalid`, passwords `Demo-<slug>-2026` (table in `docs/demo-mode/README.md`).
- Visibility follows documented `can_view_meeting()`: no automatic super_admin/ceo access to Rahasia.
- Prototype authorization is kept separate from production authorization; display names are not live identity.

## 8. Remaining tasks / next steps
1. Run `docs/demo-mode/manual-test-matrix.md` in a browser (flag on, `npm run dev`), starting with sections A–C; record failures.
2. Decide whether to add Playwright (needs a rationale and a browser-download decision first).
3. Confirm or change the open assumptions below.
4. Cleanup phase: remove old dummy arrays, `prototype-access.ts`, `ViewerProvider` hooks, `CURRENT_USER`; show "not connected" on production routes.
5. Missing PRD features: FR-019 per-type minute templates; decision category/owner/status; moderator; file attachments; supervisor structure; meeting-type and settings admin pages; CEO-vs-unit dashboards and trend charts; PDF layout. FR-020 out of scope.
6. Then: commit strategy for the large working tree (split into reviewable commits), migration-history reconciliation, security remediation R0–R8, then DB integration of Meeting Core.

## 9. Known bugs, risks, unresolved decisions
- **Browser behavior is unknown**; hydration, layout and interaction bugs may exist.
- Demo authorization is a simulation, not production security. LocalStorage is per browser/origin (~5 MB).
- Some screens still match people by display name (approvals "my approvals", action list "my tasks"); commands use IDs.
- With flag off, `/demo` route files still exist in the build but are unreachable and unreferenced by production pages.
- **Open assumptions awaiting your confirmation:** reference date 2026-11-10; the 8-account assignments (incl. position for pimpinan_rapat); the 10 legacy people as non-login `staff`; meeting-number format; single-step approval by the leader; approval blocked until each "needs action" decision has an action item; only direktur_unit/manager/kepala_divisi create meetings; PIC ≠ verifier; auto-grant for creators of Rahasia meetings; who may create actions; `auditor` role not present (audit log is super_admin only).

## 10. Commands
```
npm run dev                 # add NEXT_PUBLIC_DEMO_MODE_ENABLED=true to .env.local for demo
npx tsc --noEmit            # type-check (run from repo root)
npm test                    # vitest run (204 tests)
npm run lint                # eslint (run from repo root; running from src/ produced thousands of bogus warnings)
npm run build               # flag value is baked at build time
```
Run all commands from `c:\PROJECT\YP-MMS-CLAUDE`; building from a subfolder created stray `src/.next` and `src/tsconfig.json` earlier (removed).

Related docs: `docs/demo-mode/{README,feature-inventory,manual-test-matrix}.md`, `docs/phase1-database-design.md`, `docs/prd-20-2-open-decisions.md`.




---

## VS CODE CHAT INDEPENDENT VERIFICATION
**Timestamp:** 2026-12-02 16:07 WIB, by Claude Code Chat (VS Code). Scope: independent re-check of the CLI entry "2.1 Menyelesaikan implementasi lokal migrasi 11" (written 2026-12-02 16:01 WIB). Read-only checks and local tests only. No database write, migration, commit, push, deploy, or credential access. Earlier entries are preserved unchanged (a copy of this file before this append is in the backup folder).

### Result table
| ID | Claim / check | Status | Evidence |
|---|---|---|---|
| 1 | HEAD still `51835f1`, equals origin/main; no commit/push/deploy | **PASS** | `git rev-parse HEAD origin/main` identical |
| 2 | Working tree counts (M=58, D=11, R=1, ?=60 = 130) | **PASS** | `git status --short` gives 58 M, 11 D, 1 R, 60 ?? |
| 3 | `npm run db:check` clean | **PASS** | "migrasi rata sinkron dengan sumber modul"; "verify.sql dan verify-all.sql sinkron" |
| 4 | 11 canonical migrations byte-identical to flat copies | **PASS** | `cmp` on all 11 files: no differences; `supabase/migrations` has 11 files |
| 5 | Migrations 8-10 unchanged since applied | **PASS** | md5 e51b3125…, 6ce756d8…, dc18dd7c… match the recorded checksums |
| 6 | Migration 11 is forward-only (only `CREATE OR REPLACE FUNCTION meeting_access_audit()` + `REVOKE`) | **PASS** | Read in full; scan for DROP/ALTER TABLE/INSERT/UPDATE/DELETE/TRUNCATE outside comments only matches string literals/conditionals inside the function body (`'DELETE'`, `old`), no DML |
| 7 | Full vitest suite | **PASS** | 38 files, 531 tests passed, 0 failed (in-memory PostgreSQL + unit; NOT Supabase) |
| 8 | `tsc --noEmit`, `eslint .` | **PASS** | no output (clean) |
| 9 | `next build` Demo Mode ON and OFF | **PASS** | both "Compiled successfully" (22.6 s / 11.1 s) |
| 10 | Negative control: `05-meetings/verify.sql` on migrations 1-10 only | **PASS (reproduced)** | 47 checks: 42 pass, **5 FAIL** (1 structure, 4 behavior; leaked label "Rapat Uji Perilaku") |
| 11 | Same file on migrations 1-11 | **PASS (reproduced)** | 47/47 pass (15 structure + 32 behavior) |
| 12 | Migration 11 NOT applied to live Supabase | **PASS (verified read-only)** | live `md5(prosrc)` of `meeting_access_audit` = 03cc3c24… (migration 8 version); 0 meetings, 0 meeting_access rows, 23 audit rows |
| 13 | Live DB: migrations 8-10 present, old objects untouched | **PASS (read-only)** | 12 public tables, 52 functions, 25 policies; six old-object fingerprints equal the recorded baseline; no `supabase_migrations` schema |
| 14 | Security finding is real on live DB | **FAIL (confirmed open)** | live function still uses `select m.title` and writes it to `audit_logs.object_label`; no data affected yet |
| 15 | Behaviour of migration 11 on real Supabase | **NOT VERIFIED** | not applied; no real-DB test exists |
| 16 | CLI claims of "41 PASS / 50 PASS 1 FAIL / PostgREST as anon" for migrations 8-10 on live DB | **NOT VERIFIED** | cannot re-run (this session cannot write); not re-checked |
| 17 | Concurrency, PostgREST with real user JWT, forced audit-write failure | **NOT VERIFIED** | never run |
| 18 | Production UI against the live meeting tables | **NOT VERIFIED** | no real-JWT test; not browser-tested |
| 19 | Applying migration 11 (and optional rolled-back dry run) | **PENDING APPROVAL** | needs explicit user authorization; supported approval path for write SQL still unresolved |

### Corrections / notes
- My earlier Indonesian review (this chat, before the CLI's 16:01 update) said the Git counts in the handoff were stale. That was wrong: the counts in the 15:44 and 16:01 snapshots match `git status` at those times. The five failing tests I reported then were real at that time (migration 11 added, expectations not updated); the CLI has since fixed them, and I re-ran the suite: 531/531.
- `tests/db/harness.ts` and `tests/unit/meeting-write.test.ts` differ from HEAD because the VS Code chat session changed the shim path and the migration path; `docs/production/STATUS_REPORT_2026-12-02.md` was also written by the chat session. These are not CLI changes.
- Open risks unchanged: free-text reasons enter audit summaries unfiltered; audit rows written while a meeting was Internal keep its title after reclassification (audit_logs immutable); recipient name is intentionally recorded; leaked-password protection disabled in Supabase Auth; 26 SECURITY DEFINER functions executable by signed-in users (by design, authorization inside); production readiness is NOT claimed.

### Actions requiring explicit user approval
1. Apply migration 11 (`20261119000000_meeting_access_audit_neutral_label.sql`) to Supabase project `lilwtmuciqsaftoysama`, then run the full `05-meetings/verify.sql` and compare the old-object fingerprints.
2. Optional: a rolled-back dry run of migration 11 on the live database first.
3. Commit strategy for the very large uncommitted working tree; handling of `.mcp.json` (never commit) and of the handoff file (contains the Supabase project ref).

### Ringkasan (ID)
Verifikasi independen: klaim CLI tentang migrasi 11 versi lokal TERBUKTI (sinkron, byte-identik, 531 tes lulus, tsc/eslint/build bersih; kontrol negatif direproduksi: 5 gagal pada migrasi 1-10, 47/47 lulus dengan migrasi 11). Di DB nyata, migrasi 11 BELUM diterapkan dan temuan kebocoran judul rapat Rahasia masih terbuka (belum ada data terdampak). Perilaku migrasi 11 pada Supabase, konkurensi, PostgREST dengan JWT nyata, dan UI produksi BELUM DIVERIFIKASI. Penerapan migrasi 11 MENUNGGU PERSETUJUAN.

---

## VS CODE CHAT SUPERVISOR-WORKER PILOT: PHASE 2C (2026-12-02 20:10 WIB)

**Type: INVESTIGATION / PILOT. No implementation change to the actual project.** All worker changes live only in an isolated git worktree under the Chat session's scratch folder (`...\scratchpad\phase2\wt`, branch `pilot/phase2-worker`, from HEAD `51835f1`). The only change to the main working tree made by this entry is this appended section (this file is untracked in Git). A local branch ref `pilot/phase2-worker` and a `.git/worktrees` entry exist in the main repository's `.git` because of `git worktree add`; nothing was committed, pushed, merged or deployed.

### Pilot history (this chat, condensed)
- Phase 0/1: capability assessment and a disposable-repo pilot. A separate headless `claude -p` worker can be launched from the Chat's PowerShell tool, its output and real exit code captured, followed up with `--resume`, and independently verified. Flags chosen after measurement: `--safe-mode --setting-sources "" --strict-mcp-config --permission-mode acceptEdits --permission-prompts none --tools Read,Edit,Write,Bash,Glob,Grep` plus narrow `--allowedTools`. Measured: `--strict-mcp-config` alone does NOT disable project hooks.
- Phase 2: worker added `addWeeks` and `endOfWeek` to `src/lib/dates.ts` plus `tests/unit/dates-weeks.test.ts` in the worktree. Tests could not run because `node_modules` was a junction to the main install (Phase 2A: minimal reproduction fails via junction, passes with a real copy; mechanism not confirmed).
- Phase 2B (approved): removed only the junction (`rmdir`, no `/s`), ran `npm ci --ignore-scripts --prefer-offline --no-audit --no-fund` in the worktree: exit 0, 599 packages, 181.9 s; `package.json`/`package-lock.json` unchanged; main `node_modules` intact.

### Phase 2C: resume original worker and verify (SELESAI, with evidence)
- Resumed the ORIGINAL session `9c207357-af65-461a-8fdd-3ce14c66c009` with `--resume` (init event reported the same session id; no new or forked session). Worker process exit code **0**, stderr 0 bytes, 3 turns, 0 permission denials, 2 tool calls (the two allowed `npx vitest run ...` commands). It did not re-read the files and relied on session context for the review step.
- Worker report: `dates-weeks.test.ts` 11/11 passed, `module-identity.test.ts` 3/3 passed, no file changed in this turn. It also corrected its earlier "12 tests" statement (the file has 11: 6 `addWeeks`, 5 `endOfWeek`).
- Supervisor verification (independent): worker files byte-identical before and after the turn (SHA-256); `package.json` and `package-lock.json` unchanged; both Vitest runs re-executed by the Supervisor: `dates-weeks.test.ts` 11 passed exit 0, `module-identity.test.ts` 3 passed exit 0; an independent `Date`-based oracle script (outside the worktree) compared `addWeeks` (6 offsets) and `endOfWeek` over 2023-01-01..2030-12-31: 20,454 cases, 0 mismatches.
- Worktree final state: HEAD `51835f1`, branch `pilot/phase2-worker`, 24 commits before and after (no commit), `node_modules` is a real directory. `git status`: ` M src/lib/dates.ts` and `?? tests/unit/dates-weeks.test.ts`. Full diff vs `51835f1`: `src/lib/dates.ts` +10 lines (`addWeeks` = `addDays(iso, amount*7)`; `endOfWeek` = `addDays(startOfWeek(iso), 6)`, Sunday of the Monday-first week) and the new 14-assertion test file. No other file changed.
- Main repository integrity (checked before this handoff edit): HEAD `51835f1`, branch `main`, 130 status entries, status hash and 180-line content fingerprint identical to the Phase 2B baseline, `node_modules` unchanged (3,249 dirs / 36,473 files / 596,510,223 bytes), 0 stashes.

### Not verified / limitations
- Only a tiny, non-production task; long tasks, compaction, multi-file refactors and the full suite are untested in a worker.
- `tsc`, ESLint and a Next build were not run in the worktree.
- User-level (`~/.claude`) hooks suppression is inferred, not directly tested.
- Containment relies on the narrow Bash allowlist and the cwd choice; `acceptEdits` alone does not protect the main tree.
- `claude --bg` was not tested (needs workspace trust).
- The worktree, branch and scratch artifacts remain on disk for review; nothing was deleted.
- Backup of this file before this edit: `C:\Users\denib\yp-mms-backups\2026-12-02-pre-migration\SESSION_HANDOFF.before-phase2c.md`.

### Ringkasan (ID)
Pilot Supervisor-Worker Fase 2C: worker asli dilanjutkan dengan `--resume` (ID sesi sama), exit code 0, tanpa penolakan izin. Tes `dates-weeks` 11/11 dan `module-identity` 3/3 lulus; Supervisor menjalankan ulang keduanya sendiri (exit 0) dan membandingkan dengan oracle `Date` independen (20.454 kasus, 0 selisih). Worker tidak mengubah berkas pada giliran ini; diff akhir hanya `src/lib/dates.ts` (+10 baris) dan berkas tes baru; tidak ada commit. Pohon kerja utama tidak berubah (HEAD `51835f1`, 130 entri, hash identik); satu-satunya perubahan di proyek utama oleh entri ini adalah bagian ini sendiri. Belum diverifikasi: tugas panjang, `tsc`/ESLint/build di worktree, hook tingkat pengguna.

---

## VS CODE CHAT SUPERVISOR-WORKER PILOT: PHASE 3 STAGE 2C (2026-12-02 21:24 WIB)

**Type: PILOT (isolated worktree). No change to the actual project working tree.** The calendar period summary was implemented ONLY in a separate git worktree (`...\scratchpad\phase3\wt`, branch `pilot/phase3-calendar-summary`, from HEAD `51835f1bd600bf095a48207a088071608fc2571b`). It is NOT applied to the main working tree, NOT committed, pushed, merged or deployed. This section is the only change made to the main tree by this stage. The local branch ref and `.git/worktrees` entry exist in the main repository's `.git` because of `git worktree add`.

### Setup recap (Stages 2A, 2B, 2B-follow-up)
- New worktree created clean; dependencies installed with the approved `npm ci --ignore-scripts --prefer-offline --no-audit --no-fund` (exit 0, 599 packages, no junction); `npx next typegen` (exit 0) generated gitignored `.next/types` and `next-env.d.ts`.
- Baseline at HEAD (re-run independently before launching the Worker): `npx vitest run` 25 files / 298 tests PASS; `npx tsc --noEmit` exit 0; `npx eslint .` exit 0.

### Worker (SELESAI, with evidence)
- Task approved by the owner: calendar period summary; cancelled meetings are counted if present in the filtered list; labels `Tidak ada rapat pada periode ini` and `N rapat pada periode ini`.
- New session `7b13887e-3062-40a9-b288-d011e06ca2d7`, PID 17008, model `claude-sonnet-5-5` (the earlier pilots used haiku; model choice is a deviation from the Phase 2 flag set, chosen for task quality), 101 s, **exit code 0**, stderr 0 bytes, 12 turns, cost about 0.13 USD, no MCP.
- Flags: `-p --session-id <uuid> --model sonnet --max-budget-usd 2.0 --output-format stream-json --verbose --safe-mode --setting-sources "" --strict-mcp-config --permission-mode default --permission-prompts none --tools Read,Edit,Write,Bash,Glob,Grep --allowedTools <4 exact Bash commands + Edit/Write for exactly the three allowed paths>`. Project rules were passed in the prompt (safe-mode loads no project instructions).
- Change from Phase 2: permission mode `default` with explicit allow rules (instead of `acceptEdits`), so edits to any other path are auto-denied. Verified beforehand in a throwaway scratch repo: edits outside the allowed paths were denied, allowed ones succeeded. Finding: harmless read-only-style Bash such as `echo` is auto-allowed in default mode even when not on the allowlist (`git commit` was denied in Phase 1).
- Worker tool calls: Read (view), Read (dates.ts), Write (helper), Edit x2 (view), Write (test), then the four checks. One denial: a `tsc` command with a `${PIPESTATUS[0]}` suffix; the Worker re-ran the plain command. No other denial.

### Changed files (worktree only; main untouched)
1. `src/lib/calendar-period.ts` (new): `CalendarPeriodView`, `periodRange`, `countMeetingsInPeriod`, `periodSummaryLabel`; only import is `@/lib/dates`; no status filtering.
2. `src/app/(dashboard)/calendar/calendar-view.tsx` (edit, +5 lines, 0 removed): import plus `<p role="status" data-testid="calendar-period-summary" ...>` beneath the title/navigation row, computed from `filtered`, `view`, `cursor`.
3. `tests/unit/calendar-period.test.ts` (new): 13 tests (ranges, counting, labels, source-level wiring and demo-independence assertions).
Nothing else changed: no manifests, lockfile, Demo, Supabase, domain, migration or env file. Demo calendar page unchanged. Both required expressions (`permissions ? permissions.createMeeting : true`, `{canCreate && (`) present exactly once. Ignored generated files only: `.next/`, `next-env.d.ts`, `node_modules/`, `tsconfig.tsbuildinfo`.

### Independent Supervisor verification (SELESAI)
- Git: HEAD `51835f1`, 24 commits before and after (no commit); status = ` M` view + two `??` new files; unexpected-file scan: 0; manifests unchanged.
- Re-run by the Supervisor, exit codes observed: `vitest calendar-period` 13/13 exit 0; the 3 regression tests (`demo-capabilities`, `role-visibility`, `meeting-data-boundary`) 16/16 exit 0; `tsc --noEmit` exit 0 (no output); `eslint` on the 3 files exit 0; full `vitest run` 26 files / 311 tests exit 0 (298 baseline + 13); `eslint .` exit 0.
- Independent oracle (plain `Date` math, run on copies in scratch): 8,787 cases (every day 2023-01-01..2030-12-31 for month/agenda/week, plus counting incl. cancelled meetings and exact labels), 0 mismatches.
- Static scans: helper imports only `@/lib/dates`; no supabase/env/domain/demo tokens in the three files.
- Main repo: HEAD `51835f1`, 130 entries, status hash and 180-line content fingerprint identical to the pre-stage record, `node_modules` unchanged, 0 stashes; Phase 2 worktree identical to its snapshot.

### Not verified / limitations
- No `next build` (Demo ON/OFF) and no browser/runtime check; UI behaviour is verified through pure functions and source-level assertions only (the repo has no component-render test tooling).
- Placement of the summary is as implemented (between the title/navigation row and the filters); visual design not reviewed by the owner.
- Applying this change to the dirty main working tree is NOT done and NOT tested; the worktree is based on HEAD.
- Model difference (sonnet vs haiku) and the default-mode permission setup are untested on larger tasks; the Supervisor diff check remains the primary guard.
- Worktrees, branches and scratch artifacts remain on disk; nothing deleted. Backup of this file before this edit: `C:\Users\denib\yp-mms-backups\2026-12-02-pre-migration\SESSION_HANDOFF.before-phase3-2c.md`.

### Ringkasan (ID)
Phase 3 Stage 2C: Worker baru (sesi `7b13887e-3062-40a9-b288-d011e06ca2d7`, exit 0, 101 dtk) mengimplementasikan ringkasan periode kalender di worktree terisolasi. Hanya tiga berkas berubah: `src/lib/calendar-period.ts` (baru), `calendar-view.tsx` (+5 baris) dan `tests/unit/calendar-period.test.ts` (baru, 13 tes). Supervisor menjalankan ulang sendiri: tes kalender 13/13, tiga tes regresi 16/16, `tsc` dan ESLint exit 0, seluruh vitest 26 berkas/311 tes lulus, serta oracle independen 8.787 kasus tanpa selisih. Tidak ada commit; pohon kerja utama dan worktree Fase 2 tidak berubah (hash identik). Belum diverifikasi: `next build`, uji di browser, dan penerapan ke pohon kerja utama yang kotor.

---

## VS CODE CHAT SUPERVISOR-WORKER PILOT: PHASE 3 STAGE 2D, BUILD AND UI VERIFICATION (2026-12-02 21:52 WIB)

**Type: VERIFICATION ONLY (isolated worktree). No implementation, source, test, config or manifest change was made; no Worker was launched.** Subject: the Stage 2C calendar period summary in worktree `...\scratchpad\phase3\wt` (branch `pilot/phase3-calendar-summary`, HEAD `51835f1bd600bf095a48207a088071608fc2571b`). Nothing was applied to the main working tree, committed, pushed, merged or deployed. This section is the only change to the main tree by this stage.

### Pre-flight (SELESAI)
- Branch and HEAD as expected; tracked change = `calendar-view.tsx` only (+5 lines); untracked = `src/lib/calendar-period.ts`, `tests/unit/calendar-period.test.ts`; unexpected files 0; manifests unchanged; the three file hashes equal the Stage 2C values; demo calendar page unchanged.
- Reproduced: calendar test 13/13 exit 0, `tsc --noEmit` exit 0, ESLint on the three files exit 0. Main status hash identical to the Stage 2C record; Phase 2 worktree identical to its snapshot (main fingerprint differs from the older Stage 2C record only by `docs/SESSION_HANDOFF.md`, which I appended to after that snapshot).

### Build verification (SELESAI)
- Configuration confirmed from source (no guessing): `next.config.ts` and `src/lib/demo/config.ts` enable Demo Mode only when `NEXT_PUBLIC_DEMO_MODE_ENABLED` is exactly `"true"` at build time; script `build` = `next build` (Next.js 16.4.5, Turbopack). No `.env` files exist in the worktree and the shell had no NEXT_/SUPABASE/NODE_ENV variables; no placeholders were needed; no env file was read.
- Demo OFF: `npm run build` (variable unset), **exit 0**, 97.6 s, "Compiled successfully in 47s", TypeScript finished, 47 static pages generated.
- Demo ON: `NEXT_PUBLIC_DEMO_MODE_ENABLED=true`, `npm run build`, **exit 0**, 69.0 s, "Compiled successfully in 14.4s", TypeScript finished. Route table identical to OFF (53 route lines). stderr empty in both.

### UI / runtime verification
- Tooling: the repo has no browser-testing tool (no Playwright/Puppeteer/Cypress/jsdom/Testing Library in package.json or node_modules); no browser tool was available in this session. Microsoft Edge exists on the machine. No package or tooling was installed and no automation driver was written.
- Ran `next start -p 3217` in the worktree (Demo ON build; port 3000 was held by an unrelated Node process and was not touched), then stopped only my process.
- `GET /demo/calendar` -> HTTP 200 but the server HTML is only the loading skeleton (`role="status"` belongs to the skeleton, not to the summary). With Edge headless CLI flags (`--dump-dom`, throwaway profile in scratch, `--virtual-time-budget`), the client code runs and the page shows "Mode Demo tidak aktif" (Demo must be activated by a button click, then a login form: both need UI interaction; no URL-only activation exists in the source). Reaching the calendar would require driving the page or seeding browser LocalStorage, which was NOT done (outside the no-improvising boundary).
- `GET /calendar` (production route) returned HTTP 500 with the expected configuration error ("NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY belum diatur"); not verifiable without Supabase and not attempted.
- Therefore NOT VERIFIED: summary placement/rendering, Month/Agenda/Week views, count changes when the period changes, filter interaction, zero and positive labels in the browser, desktop and narrow viewports, screenshots (none captured).

### Final regression (SELESAI)
- `npx vitest run` exit 0: 26 files / 311 tests. `npx tsc --noEmit` exit 0 (no output). `npx eslint .` exit 0 (no output).

### Integrity (SELESAI)
- Phase 3 worktree: HEAD `51835f1`, 24 commits (no commit), only the three Stage 2C files changed, no Demo/Supabase/domain/migration/docs/env/manifest change; only ignored generated files (`.next/`, `next-env.d.ts`, `node_modules/`, `tsconfig.tsbuildinfo`).
- Main: HEAD `51835f1`, 130 entries, status hash and 180-line content fingerprint identical before and after, `node_modules` unchanged (36,473 files), 0 stashes, no `calendar-period.ts`. Phase 2 worktree identical to its snapshot.

### Limitations / risks
- UI behaviour remains verified only through pure functions, source assertions and an oracle (Stage 2C); no rendered-page evidence. A real check needs a browser-automation tool (not present) or a manual look by the owner at `/demo/calendar` after activating Demo Mode; owner approval would be needed to add any tooling.
- Git printed a "Filename too long" warning for a path inside `.next` when listing ignored files (Windows path length because the worktree sits deep in the scratch folder). It does not affect tracked/untracked results but may complicate later cleanup of that directory.
- The build was run without Supabase variables; production-mode runtime behaviour (needs Supabase) is unverified.
- Not applied to the dirty main tree (untested). Worktrees, branches, `.next` and scratch artifacts remain on disk.
- Backup of this file before this edit: `C:\Users\denib\yp-mms-backups\2026-12-02-pre-migration\SESSION_HANDOFF.before-phase3-2d.md`.

### Ringkasan (ID)
Phase 3 Stage 2D: kedua build produksi lulus (Demo OFF exit 0, 97,6 dtk; Demo ON exit 0, 69,0 dtk; tabel rute identik). Vitest 26 berkas/311 tes, `tsc`, dan ESLint exit 0. Verifikasi UI di browser BELUM DAPAT DILAKUKAN: repo tidak memiliki alat uji browser, dan Mode Demo harus diaktifkan lewat klik tombol lalu formulir login, sehingga ringkasan kalender belum teramati (tanpa tangkapan layar). Tidak ada perubahan pada implementasi, pohon utama, atau worktree Fase 2 (hash identik); tidak ada commit.

---

## VS CODE CHAT SUPERVISOR-WORKER PILOT: PHASE 3 STAGE 2E, MANUAL BROWSER REVIEW PREPARATION (2026-12-02 22:07 WIB)

**Type: PREPARATION ONLY. No source, test, package or configuration change; no Worker launched; nothing applied to the main working tree, committed, pushed, merged or deployed.** This section is the only change to the main tree by this stage.

### State
- Worktree `...\scratchpad\phase3\wt`, branch `pilot/phase3-calendar-summary`, HEAD `51835f1bd600bf095a48207a088071608fc2571b`, 24 commits; status unchanged (` M` calendar-view.tsx, `??` calendar-period.ts, `??` calendar-period.test.ts); the three file hashes equal the Stage 2C values; manifests unchanged. Main: HEAD `51835f1`, 130 entries, status hash identical to the Stage 2D record; Phase 2 worktree identical to its snapshot.

### Inspected (read-only, tracked files in the worktree)
`docs/demo-mode/README.md`, `docs/demo-mode/manual-test-matrix.md`, `docs/demo-mode/feature-inventory.md`, `src/components/demo/demo-controller.tsx`, `src/app/demo/login/page.tsx`, `src/app/demo/(app)/layout.tsx`, `src/lib/demo/clock.ts`, `src/lib/actions.ts` (`todayJakarta`), `src/components/layout/app-sidebar.tsx`, `src/data/demo/seed-rich.ts` (reference-date lines only), `next.config.ts`, `src/lib/demo/config.ts`. No `.env`, credential or Supabase configuration file was read.

### Documented Demo Mode procedure (docs/demo-mode/README.md, "Mengaktifkan")
Demo is available only in a build made with `NEXT_PUBLIC_DEMO_MODE_ENABLED=true` (the Stage 2D Demo-ON build is what is served). In the browser: press the floating **Mode Demo** button (bottom right) -> **Muat Data Demo** (first time; "Aktifkan Demo" afterwards), or open `/demo/login` and press **Aktifkan Demo**. Then sign in on `/demo/login` with a documented synthetic demo account (README table "Akun demo"; the login page also has an "Akun Demo" list: choosing one fills the form). Credentials are intentionally not repeated here. Data is stored in LocalStorage of the browser origin (`http://localhost:3217`), fully local, no database or Supabase.
- The demo layout sets the simulated "today" to 2026-11-10 (`settings.referenceDate`), so the calendar should open on November 2026 with 10 Nov highlighted (expected from source; to be observed).
- The manual matrix item F2 ("Kalender", role Manager) says month, week and agenda modes must work and new meetings appear on their date.

### Server (kept running for the owner)
- `next start -p 3217` from the worktree (Demo-ON build, BUILD_ID `awfSmJHaoOHlcvLdYzpkN`), launcher PID 13860, listener PID 13892. Port 3000 is held by an unrelated Node process (PID 12752) and was not touched.
- Health: `/demo/login` 200, `/demo/calendar` 200 (loading skeleton until client hydration), `/demo/dashboard` 200, `/demo` 307, static CSS asset 200. Production routes such as `/login` and `/calendar` return 500 (Supabase variables intentionally not configured; not part of this review).
- To stop it: stop the listener on port 3217 (PID 13892) and its launcher (PID 13860); nothing else.

### Manual steps for the owner
1. Open `http://localhost:3217/demo/login` in a normal browser window. 2. Press **Aktifkan Demo** (or **Muat Data Demo**). 3. Choose a demo account from the "Akun Demo" list (Manager is the role named in the manual matrix F2) and press **Masuk**. 4. Open **Kalender Rapat** in the sidebar (`/demo/calendar`). 5. Check: a one-line summary under the title/navigation row and above the filters; Month, Week, Agenda; previous/next and "Hari ini" change the count; the unit/type/status filters change the count; labels `N rapat pada periode ini` and `Tidak ada rapat pada periode ini`; in Agenda the number of listed meetings equals N; narrow window / mobile width.

### NOT VERIFIED
- Everything above is unobserved: no browser interaction was performed by the Supervisor (no automation, no LocalStorage or cookie seeding, no login performed). Summary rendering, views, filters, labels and layout remain NOT VERIFIED until the owner reports. The initial month (Nov 2026) is inferred from source. Production-mode runtime is unverified (needs Supabase).
- Backup of this file before this edit: `C:\Users\denib\yp-mms-backups\2026-12-02-pre-migration\SESSION_HANDOFF.before-phase3-2e.md`.

### Ringkasan (ID)
Phase 3 Stage 2E: server Demo ON dari worktree berjalan di `http://localhost:3217` (kesehatan OK; port 3000 tidak disentuh) dan dibiarkan hidup. Prosedur terdokumentasi: buka `/demo/login`, tekan Aktifkan Demo, pilih akun demo dari daftar (kredensial tidak ditulis ulang di sini), lalu buka Kalender Rapat. Tidak ada perubahan kode/konfigurasi, tidak ada interaksi browser oleh Supervisor, sehingga tampilan ringkasan tetap BELUM DIVERIFIKASI sampai pemilik memeriksa.

---

## VS CODE CHAT SUPERVISOR-WORKER PILOT: PHASE 3 STAGE 2E CORRECTION, PRODUCTION CALENDAR READINESS ASSESSMENT (2026-12-02 22:17 WIB)

**Type: READ-ONLY ASSESSMENT. Nothing was launched, started, stopped, installed, built, modified, committed, pushed, merged or deployed in this step.** Owner direction: the calendar review must target the real production route (`/calendar`) with Supabase authentication, NOT Demo Mode. The Stage 2E Demo server (port 3217) from the previous step was left running, untouched. No env file, credential or secret was read; no Supabase MCP, database or authentication operation was used. This section is the only change to the main tree.

### Documented production local-run procedure
- `README.md` (`npm run dev`) and the helper's own error message: copy `env.local.example` to `.env.local`, fill in values, run `npm run dev`. Next.js reads `.env*` from the project root of the process it starts (the worktree root), not from the main repository; `.env*` is gitignored, so a git worktree never receives it.
- Keys the code reads (from source, by name only): `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (required: `getSupabaseEnv()` used by the proxy, session reads and the server client; throws a clear error when either is missing). `SUPABASE_SECRET_KEY` (legacy `SUPABASE_SERVICE_ROLE_KEY` accepted) is used only server-side by the login throttle and admin actions; the code states that login still works if the throttle store fails (errors are logged), so it is not required for viewing the calendar. `NEXT_PUBLIC_DEMO_MODE_ENABLED` is unrelated to production.

### Is the configuration available to the runtime? (presence only)
- Phase 3 worktree: no `.env*` file. Process environment (this shell): no `NEXT_PUBLIC_*`/`SUPABASE*` variables. Result: NOT AVAILABLE. Missing by name: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (and optionally `SUPABASE_SECRET_KEY`).
- Main repository: a `.env.local` exists (576 bytes; existence, size and timestamp only). Its contents, key names, and which Supabase project it targets were NOT inspected: NOT VERIFIED.
- Observed effect: `GET /calendar` and `GET /login` on the running server return HTTP 500 with the helper's "belum diatur" error (confirmed in Stage 2D/2E).

### Can `/calendar` be served safely?
- Not right now (blocker above). In principle yes, without changing project files or the main tree: the server bundles keep the literal runtime reads `process.env.NEXT_PUBLIC_SUPABASE_*` (verified in the generated `.next/server` chunks), so a server started with those variables in its process environment would use them; the client bundles contain no such literal (public values would be empty on the client side, which matters only for features using the browser client, not this calendar). A rebuild with the variables set would also bake them into client code.
- The route requires a real signed-in Supabase user with an active `profiles` row and a set password (`getSessionState`: `getClaims`, `profiles`, `my_password_set`); otherwise it redirects to `/login` or shows the blocked screen. Whether the owner's account on the target project satisfies this is NOT VERIFIED.
- IMPORTANT data caveat: at this worktree's base commit `getMeetingQueries()` always returns dummy prototype data (`createDummyMeetingQueries`, filtered by role); the database meeting reader exists only in the main tree's uncommitted work, not in HEAD. So the production calendar here shows 5 prototype meetings in total (2026-10: 2, 2026-11: 3, before role filtering), regardless of the database. Production uses the real date (machine date 2026-12-02), so the calendar opens on December 2026 where the count will be 0 ("Tidak ada rapat pada periode ini"); the owner must go back to November or October 2026 to see positive counts.

### Safe next step (requires owner approval; nothing done)
Owner supplies the configuration; the Supervisor does not read it. Suggested minimal-exposure procedure: (1) stop the Stage 2E Demo server (PIDs 13892 and 13860) or use another port; (2) in the OWNER's own terminal, set only the two public variables for that terminal session (values never pasted into chat or files), build with Demo OFF (`npm run build`, variable `NEXT_PUBLIC_DEMO_MODE_ENABLED` unset) so the client bundle also receives the public values and no Demo button appears, then `npx next start -p <free port>` from the worktree; (3) omit `SUPABASE_SECRET_KEY` (login throttling then logs errors but login works); (4) sign in with the owner's own Supabase account and open `/calendar`. Alternatives: Node `--env-file` pointing at the main `.env.local` loads every key in that file (including the secret key) into the process without copying it; copying `.env.local` into the worktree places secrets in a second location (gitignored, but not recommended). Each needs explicit owner approval. Sign-in is an authentication operation on the owner's Supabase project, performed by the owner.

### NOT VERIFIED
Whether `.env.local` holds the two keys; which Supabase project it targets; that the owner's account is active with a profile; the production page rendering; all UI behaviour of the summary (Month/Agenda/Week, filters, labels, narrow layout).
Backup of this file before this edit: `C:\Users\denib\yp-mms-backups\2026-12-02-pre-migration\SESSION_HANDOFF.before-phase3-2e-production-assessment.md`.

### Ringkasan (ID)
Kalender produksi (`/calendar`) saat ini TIDAK dapat disajikan di worktree Fase 3: kunci `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` tidak tersedia (tidak ada `.env*` di worktree, tidak ada variabel proses), sehingga halaman mengembalikan 500. `.env.local` ada di pohon utama tetapi isinya tidak dibaca. Catatan penting: pada commit dasar ini kalender produksi selalu memakai data prototipe (5 rapat: Okt 2026 = 2, Nov 2026 = 3), dan terbuka di Desember 2026 (hitungan 0). Langkah aman memerlukan persetujuan dan konfigurasi dari pemilik; tidak ada yang diluncurkan atau diubah.

---

## VS CODE CHAT SUPERVISOR-WORKER PILOT: PHASE 3 STAGE 2F, PRODUCTION INTEGRATION READINESS REVIEW (2026-12-02 22:30 WIB)

**Type: READ-ONLY REVIEW. Nothing was edited, staged, stashed, reset, checked out, applied, copied, installed, started or stopped; no database, Supabase, `.env` or secret access.** The only write by this stage is this section. The one dry-run used `git apply --check` (writes nothing) with a patch generated into scratch.

### Baselines (both trees)
- Main: HEAD `51835f1bd600bf095a48207a088071608fc2571b`, branch `main`, 130 entries (58 modified, 11 deleted, 1 renamed, 60 untracked), 0 stashes. Status hash (original method) `58D7EF39...` identical to the Stage 2E record; 180-line content fingerprint identical before and after this stage (only difference vs older records: this handoff file). Note: one status-hash comparison briefly looked different only because of a changed capture method (line endings); reconciled with the original method.
- Phase 3 worktree: HEAD `51835f1`, branch `pilot/phase3-calendar-summary`, 24 commits; only the three Stage 2C files changed; hashes unchanged. Phase 2 worktree identical to its snapshot.

### Main production calendar architecture (as found)
- In main, `calendar-view.tsx`, `calendar/page.tsx`, the Demo `calendar/page.tsx`, `src/lib/dates.ts`, `meeting-data/types.ts` and `meeting-data/dummy.ts` are byte-identical to HEAD (clean). The data layer beside them has uncommitted work: modified `meeting-data/server.ts`, `meeting-data/model.ts`, `lib/meetings.ts`, `lib/actions.ts`, `lib/demo/clock.ts`; untracked `meeting-data/database.ts`, `availability.ts`, `directory.ts`, `write.ts`, plus the production meeting form and server actions.
- `calendar/page.tsx` -> `getMeetingQueries().listVisible()` -> `<CalendarView meetings=... />`. At HEAD `getMeetingQueries()` always returns dummy prototype data. In main it probes the database (`meeting_types` table and `visible_people` rpc): module present -> `createDatabaseMeetingQueries` (RLS decides rows, user-session client, no row limit or range in the query, order by `starts_at` desc); module absent -> dummy; any other error is thrown. With migrations 8 to 10 applied to the preview database (verified earlier, 0 meetings), main's production calendar reads database rows.
- Date model: `Meeting.date` = WIB wall-clock `YYYY-MM-DD` derived from `starts_at` (timestamptz) by `wibDateTime`; only the start date is used (no multi-day). A main test covers midnight (00:30 WIB next day).
- View: client component with `view` ("bulan" | "minggu" | "agenda"), `cursor`, `selected`, filters unit/type/status; `filtered` is the single source for month cells, week columns, agenda list and the side panel; "today" from `todayJakarta()`.

### Phase 3 implementation and assumptions
Helper `src/lib/calendar-period.ts` (pure; only import `@/lib/dates`: `addDays`, `addMonths`, `startOfWeek`): `periodRange(view, cursor)` (month and agenda = calendar month; week = Monday to Sunday), `countMeetingsInPeriod(meetings: ReadonlyArray<{date:string}>, range)` (inclusive ISO string comparison, no status filtering), `periodSummaryLabel(count)`. View change: +5 lines (one import, one `<p role="status" data-testid="calendar-period-summary">` fed from `filtered`, `view`, `cursor`). Tests: 13.

### Differences and conflicts
- `git apply --check` of the Phase 3 `calendar-view.tsx` patch against main's working tree: exit 0 (applies cleanly), because main's file equals the HEAD blob. The two new files do not exist in main (no name collision). `src/lib/dates.ts` is identical in main and exports the three functions used. No conflict with any of main's uncommitted changes; the helper depends on none of them (it needs only `{ date: string }`, so the new optional fields on `Meeting` are irrelevant).

### Compatibility with production filters, roles and data
- Authorization: the count is derived from the already authorized list (RLS output) and the existing filters; no new query, no new data path. Rahasia meetings that RLS hides are not in the list, so they are neither shown nor counted. Authorization is not weakened. Protecting tests: `tests/db/meetings-rls.test.ts`, `demo-visibility-conformance`.
- Dates and ranges: helper assumptions (ISO strings, string comparison, Monday-first via `startOfWeek`) match the model. Agenda uses `date.startsWith(cursorMonth)`, identical to the helper's month range; week navigation moves 7 days; no timezone arithmetic in the helper.
- Status: cancelled meetings are counted when present (owner decision), matching their display in the calendar.
- Type filter: database type codes equal the `MEETING_TYPES` ids.
- PRE-EXISTING GAP (not caused by the summary): the unit filter options are the prototype `UNITS` ids (`laz`, `wakaf`, ...) while database rows carry `org_nodes` UUID unit ids (nothing maps them, in the calendar or in the meetings list). With database data, choosing a unit shows no meetings and the summary will correctly say 0, which may look like a summary bug. `getUnit(m.unitId)` is also undefined for database rows.
- PRE-EXISTING RISK: `listVisible()` has no limit or range; a Supabase project's API max-rows setting (commonly 1000; not verified here) would silently truncate both the calendar and the summary.
- UX note: the month grid also shows chips for adjacent-month days; the owner-approved rule counts only the calendar month, so visible chips can exceed N in the month view (week and agenda are consistent).
- Expected data: the preview database currently has 0 meetings, so every period reads zero until meetings are created through the production form; the review at HEAD (dummy source) has 5 prototype meetings (Oct 2026: 2, Nov 2026: 3).

### Demo Mode independence
The Demo calendar page is unchanged and imports the same `CalendarView`; the added import is a pure helper whose only import is `@/lib/dates`. The helper is not under any Demo-scanned directory and matches none of the forbidden patterns (`@supabase/`, `@/lib/supabase`, `next/headers`, `server-only`, `use server`, `@/lib/search`, `@/lib/meeting-data/server`). Demo behaviour: the summary will render in Demo from the demo data source with the simulated date; no store, seed or domain code is touched.

### Recommended minimal integration plan (not executed; needs owner approval)
1. Preconditions: owner confirms the working-tree handling (main stays dirty; no stash/checkout/rebase); snapshot or backup of the three target paths.
2. Apply exactly three paths to main: `src/lib/calendar-period.ts` (new), `src/app/(dashboard)/calendar/calendar-view.tsx` (the +5 line patch; `git apply --check` already passes), `tests/unit/calendar-period.test.ts` (new). No other file.
3. Verify in main: `npx vitest run tests/unit/calendar-period.test.ts`; guards `demo-capabilities`, `role-visibility`, `meeting-data-boundary`, `demo-store`, `demo-proxy`, `demo-feedback`, `authorization-boundary`, `round10`, `module-identity`, `demo-gating`, plus `meeting-data-database` (date mapping); then full `npx vitest run` (last recorded main suite: 38 files / 531 tests; expect 39 files / 544 tests, unverified), `npx tsc --noEmit`, `npx eslint .`, and `next build` with Demo ON and OFF.
4. Manual owner review with Supabase authentication (needs owner-supplied configuration, see the previous section) and, separately, Demo Mode; create at least one meeting through the production form to see a positive count.
5. Track separately (not part of this change): unit-filter mapping to database units; `listVisible` limit/range; month-grid adjacent-day count UX.

### Risks / NOT VERIFIED
- Not run: any test, build or browser check in main (read-only stage); the expected 544 is an inference. Applying to main is untested beyond the dry-run.
- Not verified: Supabase API max-rows; which Supabase project `.env.local` targets (file never read); production page rendering with a real session; owner UI review of the summary.
- Backup of this file before this edit: `C:\Users\denib\yp-mms-backups\2026-12-02-pre-migration\SESSION_HANDOFF.before-phase3-2f.md`.

### Ringkasan (ID)
Ulasan kesiapan integrasi (hanya baca): patch Phase 3 untuk `calendar-view.tsx` dapat diterapkan bersih ke pohon utama (`git apply --check` exit 0) karena berkas itu identik dengan HEAD; dua berkas baru tidak bentrok. Pohon utama memakai sumber data database otomatis (tidak seperti HEAD yang selalu dummy), dan ringkasan dihitung dari daftar yang sudah lolos RLS dan filter, sehingga otorisasi tidak melemah dan Mode Demo tidak berubah. Celah yang sudah ada sebelumnya (bukan dari fitur ini): filter unit memakai id prototipe sedangkan baris database memakai UUID, dan `listVisible` tanpa batas. Tidak ada yang diubah, diterapkan, atau dijalankan; rencana integrasi minimal (3 berkas) menunggu persetujuan.

---

## VS CODE CHAT SUPERVISOR-WORKER PILOT: PHASE 3 STAGE 2G, CALENDAR SUMMARY INTEGRATED INTO MAIN (2026-12-02 22:44 WIB)

**Type: IMPLEMENTATION (owner-approved integration of exactly three paths) + VERIFICATION. NOT committed, pushed, merged or deployed. No database, Supabase, MCP, migration or authentication operation. No stash, reset, checkout, rebase, cherry-pick or clean.** Integration was done by the Supervisor directly (deterministic patch/copy of already-verified files); a model worker was not applicable to a three-file copy into a dirty tree.

### Pre-integration baseline and backup
- Main: HEAD `51835f1bd600bf095a48207a088071608fc2571b`, branch `main`, 130 status entries (58 modified, 11 deleted, 1 renamed (staged `R100 tests/db/supabase-shim.sql -> supabase/modules/00-platform/shim.sql`), 60 untracked), 0 stashes. Status hash `58D7EF39...` and the 180-line content fingerprint identical to the Stage 2F snapshot (only difference: this handoff file); `.git/index` hash recorded.
- Targets: `calendar-view.tsx` clean (equal to its HEAD blob, so no owner changes could be overwritten); `calendar-period.ts` and `calendar-period.test.ts` did not exist.
- Backup: `C:\Users\denib\yp-mms-backups\2026-12-02-pre-calendar-integration\` : `existing\calendar-view.tsx` (hash verified equal to the source), `MANIFEST.json` (records that the two new files did not exist, rollback = delete them / copy the backup back, plus index hash, staged list and entry count), `source-from-phase3\` (the exact patch and the three Phase 3 source files; hashes equal the Stage 2C values).
- Port 3000 is the owner's own `npm run dev` (from main). Next 16 keeps `next dev` in `.next/dev` and `next build` in `.next`, so builds in main do not disturb it (documented in the installed `version-16.md`); its hot reload on the new files is expected. It was not touched.

### Integration (exactly three paths)
1. `git apply` (working tree only, no `--index`) of the reviewed Phase 3 patch to `src/app/(dashboard)/calendar/calendar-view.tsx`: +5 lines, 0 removed (one import of `@/lib/calendar-period`, one `<p role="status" data-testid="calendar-period-summary" ...>` computed from `filtered`, `view`, `cursor`).
2. `src/lib/calendar-period.ts` (new, copied without overwrite).
3. `tests/unit/calendar-period.test.ts` (new, copied without overwrite).
All three are byte-identical (SHA-256) to the verified Phase 3 files (`27DE318D...`, `FBC70565...`, `78C5D136...`). Status: 130 -> 133 entries; the only changed status lines are these three. Index file unchanged; staged rename preserved.

### Test results (Supervisor-run in main, actual counts)
- `tests/unit/calendar-period.test.ts`: exit 0, 13/13.
- Regression group of 11 files (paths discovered, not guessed: `demo-capabilities`, `role-visibility`, `meeting-data-boundary`, `demo-store`, `demo-proxy`, `demo-feedback`, `authorization-boundary`, `round10`, `module-identity`, `demo-gating`, `meeting-data-database`): exit 0, 11 files / 110 tests.
- Full `npx vitest run`: exit 0, **39 files / 544 tests** (previous main record 38 / 531, plus 1 / 13).
- `npx tsc --noEmit`: exit 0, no output. `npx eslint .`: exit 0, no output.

### Builds (`npm run build`, Next.js 16.4.5, Turbopack)
- Demo OFF: `NEXT_PUBLIC_DEMO_MODE_ENABLED=false` set explicitly (documented non-enabling value; Next also loads the owner's `.env.local`, which was NOT read, and could otherwise have turned Demo on): exit 0, 68.2 s, 48 static pages, 54 route lines. Effective mode verified from output: the controller-only text is absent from client chunks (0), the always-built demo routes are present.
- Demo ON: `NEXT_PUBLIC_DEMO_MODE_ENABLED=true`: exit 0, 55.4 s, route table identical to OFF (54 lines); controller-only text present (1 chunk). stderr empty in both. No configuration key was missing; no placeholder was used; no secret was read or printed. These builds replaced the ignored `.next` build output in main (the dev server uses `.next/dev`).

### Architectural checks (all satisfied)
Summary counts the existing `filtered` list; helper imports only `@/lib/dates`; no Supabase/db/auth/env tokens in the helper or the view diff (a crude "status" text match hit only the doc comment "tanpa penyaringan status"; the sole executable filter is on `date`); no new query or authorization path, RLS untouched; cancelled meetings counted when present; month and agenda = calendar month, week = Monday to Sunday (tests); both preserved expressions present once; Demo calendar page and `calendar/page.tsx` untouched; unit-filter UUID mismatch and `listVisible` pagination NOT touched.

### Final integrity
Main HEAD/branch unchanged; 133 entries; content fingerprint differs from the pre-integration baseline in exactly the three approved paths and nowhere else; 11 deletions, 1 staged rename, untracked set and `package.json` modification preserved; index unchanged; 0 stashes. Phase 3 worktree unchanged (24 commits, same three files); Phase 2 worktree identical to its snapshot; owner dev server (3000) and the Stage 2E demo server (3217) untouched; `.env.local` never opened.

### Not verified / open items
- Browser/UI rendering of the summary (Demo and production) remains NOT VERIFIED (owner review pending); production rendering needs an authenticated Supabase session and owner-supplied configuration.
- Pre-existing, reported separately and not fixed: unit filter uses prototype ids while database rows carry UUID unit ids (a selected unit yields 0 meetings, so the summary reads 0); `listVisible()` has no limit/range (Supabase max-rows not verified); month-grid shows adjacent-month chips that are not counted.
- Nothing is committed; the change is three uncommitted paths in the working tree. Rollback: restore `calendar-view.tsx` from the backup and delete the two new files.
- Backup of this file before this edit: `C:\Users\denib\yp-mms-backups\2026-12-02-pre-migration\SESSION_HANDOFF.before-phase3-2g.md`.

### Ringkasan (ID)
Integrasi tiga berkas (ringkasan periode kalender) ke pohon kerja utama selesai dan terverifikasi: tiga berkas identik byte-demi-byte dengan versi Phase 3; status 130 -> 133 entri hanya karena tiga jalur itu; indeks Git, rename tahap, penghapusan, dan perubahan lain tidak tersentuh. Tes: 13/13 (baru), 110 regresi, seluruh suite 39 berkas/544 tes lulus; `tsc` dan ESLint bersih; kedua build (Demo MATI dan HIDUP) lulus. Tidak ada commit, push, deploy, atau operasi database. Tampilan di browser belum diverifikasi; celah filter unit (UUID) dan batas `listVisible` dicatat terpisah dan tidak diperbaiki.

---

## MEETING MINUTES AND APPROVAL: READINESS ASSESSMENT (2026-12-03 10:20 WIB)

**Type: READ-ONLY ASSESSMENT. No implementation, no database/Supabase/MCP/SQL access, no `.env` or secret access, no install, no branch/commit/push/deploy.** Only this section was written. Source: main working tree (HEAD `51835f1`, 133 status entries). No PRD source document exists in the repository; PRD rules below are as quoted by the project's own documents and code comments.

### Status summary
| Area | Implemented | Tested | Browser verified |
|---|---|---|---|
| Demo minutes workflow (draft, submit with version, approve/revise/reject, amend, events, audit, notifications) | IMPLEMENTED | TESTED (domain tests; part of the 39 files/544 tests run on 2026-12-02) | NOT VERIFIED (UAT checklist section F is "Belum Diuji") |
| Production minutes pages (`/minutes`, `/minutes/[id]`, `/approvals`) | Prototype UI only | none for persistence | NOT VERIFIED |
| Production database for minutes/approvals | NOT IMPLEMENTED (module `06-minutes-approval` has no migrations; verify.sql says NOT VERIFIED) | n/a | n/a |

### 1. Implemented
- Demo domain `src/domain/commands/minutes.ts`: `saveMinuteDraft`, `submitMinute` (new version snapshot, notify leader), `reviewMinute` (approve/revise/reject; comment required for revise and reject), `startMinuteAmendment` (reason required; versions kept), `validateMinuteForSubmit` (every agenda discussion, conclusion, non-empty decisions), `decisionsAwaitingFollowUp` (flag only, PD-1). Policy `canEditMinute` (only the meeting's notetaker; status none/draft/revisi/ditolak) and `canReviewMinute` (only the meeting's leader; status menunggu_review). Demo page binds these to the shared `MinuteEditor`.
- Statuses already in code and documents: belum_dibuat, draft, menunggu_review, revisi, ditolak, disetujui.
- Meeting detail links to `/minutes/<meetingId>` (one minute per meeting, id = meeting id).
- Reusable production foundations: `can_view_meeting()` and RLS (migration 8), `is_meeting_leader()`, meeting write-function pattern (SECURITY DEFINER, `search_path=''`, `row_version`), `meeting_label()` (neutral label for Rahasia), `write_audit()` and immutable `audit_logs`, `visible_people()`, module/migration runner and PGlite test harness.

### 2. Prototype or dummy behaviour (production)
- `/minutes/[id]` reads the meeting from `getMeetingQueries` but the minute from the dummy `MINUTES` array (`getMinute(id) ?? createBlankMinute`). Database meetings (UUID ids) always get a blank editor.
- Saving/submitting/approving changes only React state (`unsavedNotice`, TODO comments). **Text typed by a user is lost on reload.**
- **"Simulasi peran" toggle** lets ANY viewer act as notetaker or leader in the UI (not persisted, not authorization).
- `/minutes`, `/approvals`, `/decisions`, archive, dashboard, notification detail, reports use dummy minutes (`useMinutesList` falls back to `MINUTES`). The database reader hardcodes `minuteStatus "Belum dibuat"`, `decisionCount 0`.

### 3. Production schema available
Tables from migrations 1-11 (organisation, users, audit, meetings, participants, agendas, access). No minutes, versions, approvals, decisions or notifications tables; no server actions for minutes. Agendas are inserted only at meeting creation (no update/delete path), so agenda ids are a stable reference. **No database function sets a meeting to `berlangsung` or `selesai`** (only cancel); Demo has `advanceMeeting`.

### 4. Missing for a complete workflow
Tables (`meeting_minutes`, `minute_agenda_notes`, `minute_versions`, `approvals`, events; per `PRODUCTION_DATA_ARCHITECTURE.md`), RLS, write functions (save draft, submit, review, amend), reader/writer layer, server actions, production editor binding, real list/approval views, concurrency control, notifications (module 08 absent), decision records (module 07, out of scope), template per meeting type (FR-019, missing).

### 5. Roles and authorization
- Visibility: `can_view_meeting()` (involved people or explicit grant; Umum by unit; Internal by managerial role and scope). Super Admin and CEO get no automatic Rahasia access (interim, PRD 20.2 #1). Minutes must inherit this.
- Demo/code rules: draft and submit = the meeting's assigned notetaker; review = the meeting's leader only; amendment = notetaker or leader. Per meeting assignment, not the global `notulis`/`pimpinan_rapat` role.
- Discrepancy: `role-permissions.ts` lists minute approval for `pimpinan_rapat` AND `direktur_unit` "sesuai alur" (PRD 5); Demo allows the leader only (documented assumption BIZ-04).
- Demo shows unapproved drafts to anyone who can view the meeting; who may see them is undecided (N2).

### 6. Reusable approval/audit infrastructure
`write_audit` + immutable `audit_logs` (Super Admin read only; no object id column, so per-minute history needs a minute-events table); meeting write-function and idempotency/row_version pattern; `meeting_label`. No approval table or engine exists. **Do not port the Demo audit text**: Demo writes the free-text review note and amendment reason into audit summaries; in production the Super Admin reads audit logs, so Rahasia content could leak. Demo also records "reject" with audit action "Minta revisi".

### 7. Demo vs production
Persistence (LocalStorage vs none), identity (demo account vs role-simulation toggle), versions/events (Demo real, production client-only), notifications (Demo yes, production none), meeting "finished" status (Demo yes, DB no transition), decisions (inside minute content in both prototypes). Demo must stay independent; shared UI is `MinuteEditor` via the `demo` binding.

### 8. Files likely involved
New: `supabase/modules/06-minutes-approval/migrations/*.sql` (+ generated `supabase/migrations/`), module `verify.sql`/README, `modules.json`, `verify-all.sql`; `src/lib/minute-data/*` (reader/writer/availability, mirroring meeting-data); `src/app/(dashboard)/minutes/actions.ts`; `tests/db/minutes-*.test.ts`, `tests/unit/minute-*.test.ts`. Changed: `minutes/[id]/page.tsx`, `minutes/minutes-view.tsx`, later `approvals/*`; `components/minutes/minute-editor.tsx`; `lib/meeting-data/database.ts` (minute status); `tests/db/modules.test.ts` (counts). Not changed: `src/domain/*`, `src/app/demo/*`, `src/data/demo/*`.

### 9. Dependencies and risks
- Migration 11 was not applied to the preview database at the last check (2026-12-02); new migrations are ordered after it. Real-database/PostgREST testing of the meeting module is still incomplete.
- **Business-rule gap:** your rule "decisions must originate from approved minutes" is NOT enforced today: `buildDecisionRows` lists decisions from minutes of any status and Demo `createAction` accepts a decision from any minute status.
- Validation gaps to close in production: Demo does not limit agenda discussion length or check that agenda notes match the meeting's agendas; editor `maxLength` 300 vs domain 1000 for decision text.
- Large uncommitted working tree; no browser test tooling.

### 10. Owner decisions needed (not resolved here)
1. Approval chain (PRD 20.2 #2): leader only, or Kepala Departemen -> Manager -> Direktur/CEO; role of Direktur; absent or deactivated approver (delegation).
2. Who may see unapproved minutes (N2).
3. Who may edit a draft (PD-6); may anyone besides the assigned notetaker; what if no notetaker.
4. When minutes may be started (any non-cancelled meeting as in Demo, or only after it takes place); who marks a meeting finished in production.
5. Which version is official during an amendment (N3); who may start an amendment.
6. "Ditolak" vs "Revisi": are both needed and how do they differ.
7. Follow-up gate (PD-1): flag only, or block approval/closure.
8. Decisions: drafted inside minutes and become official on approval (recommended reading of your rule), and should they be hidden from the decision list and action creation until approval.
9. Notifications for submit/return (PRD 20.2 #8), retention (#7), templates per meeting type (FR-019), rules for confidential free text in audit.

### 11. Recommended smallest stage: M1 "persisted draft minutes" (no submit, no approval, no decisions)
Prerequisites: decisions 2, 3 and 4 above (suggested interim, needs approval: draft visible to the assigned notetaker and leader only; edit by assigned notetaker only; any non-cancelled meeting).
Scope: tables for one minute per meeting (status enum with the existing values, only `draft` reachable) and per-agenda notes; one SECURITY DEFINER `minute_save_draft` with `row_version`; RLS select; no client write grants; neutral audit entry without content; server action; production editor reads/writes the database for database meetings, removes the role simulation there, and disables submit/review with a clear "belum tersedia" message; list shows real "Draf" status.
Acceptance criteria: (a) a saved draft survives reload and another session; (b) only the allowed person can save; others and anonymous are refused by the database, not only the UI; (c) non-viewers cannot read it, including Super Admin/CEO on Rahasia; (d) nonexistent, deleted or cancelled meeting refused; (e) foreign agenda id and over-length text refused; (f) stale version refused without overwriting; (g) one minute per meeting under concurrent first saves; (h) audit entry written in the same transaction, with neutral label and no minute text; (i) Demo behaviour and tests unchanged; no Supabase import in Demo.
Tests: PGlite DB tests for each criterion (including negative RLS/grant checks and a verify.sql negative control), unit tests for the writer/reader with a fake client, existing guard tests, full suite, tsc, eslint, both builds; then real-database verification (BLOCKED until migrations may be applied with approval) and manual browser review (NOT VERIFIED; needs owner configuration).
Later stages: M2 submit + immutable versions; M3 review/amend + approvals history (blocked by decisions 1, 5, 6, 7) with notifications decision; Decisions module only after approved minutes exist.

### Ringkasan (ID)
Alur notulen lengkap hanya ada di Mode Demo (teruji di tingkat domain, belum diverifikasi di browser). Halaman produksi masih prototipe: tidak ada yang tersimpan, ada "Simulasi peran", dan belum ada tabel notulen/persetujuan di database. Aturan Anda "keputusan hanya dari notulen yang disetujui" belum ditegakkan. Tahap terkecil yang disarankan: simpan draf notulen ke database (tanpa pengajuan/persetujuan), setelah keputusan tentang siapa boleh melihat dan mengubah draf serta kapan notulen boleh dibuat. Tidak ada yang diimplementasikan.

---

## MEETING MINUTES: CORRECTED ASSESSMENT, DEMO MODE AS BUSINESS REFERENCE (2026-12-03 10:28 WIB)

**Type: READ-ONLY REASSESSMENT. No source, database, migration, env or configuration change; nothing executed against any database; only this section was written.** Owner direction: Demo Mode (Zustand) is the authoritative business-flow and visibility reference; production keeps the same behaviour, visibility and outcomes with database-appropriate mechanisms; established decisions are not to be re-asked; Demo stays unchanged.

### Withdrawn from the previous assessment (superseded)
Its "Owner decisions needed" list (approval chain, draft visibility, who edits, when minutes may start, official version during amendment, Ditolak vs Revisi, follow-up gate, decisions inside minutes), the suggestion that drafts be visible only to notetaker and leader, and any "meeting must have taken place / be marked finished" prerequisite. Demo already answers these (below). Older documents (`UNRESOLVED_DECISIONS_REGISTER.md`, feature-inventory assumptions A6) still call some of them open; they were not edited.

### Business reference (read from code: `src/domain/policy.ts`, `commands/minutes.ts`, `commands/meetings.ts`, `commands/actions.ts`, `selectors.ts`, demo and shared pages)
| # | Demo rule | Production equivalent (not a copy of Zustand structures) |
|---|---|---|
| R1 | One minute per meeting (id = meeting id); status none, draft, menunggu_review, revisi, ditolak, disetujui | `meeting_minutes` unique `meeting_id`; no row = none; enum status |
| R2 | Visibility of minute, drafts, versions, events = visibility of the parent meeting (`canViewMeeting`); no status restriction | RLS using `can_view_meeting(meeting_id)` on all minute tables |
| R3 | Save/submit: only the meeting's CURRENT assigned notetaker, while status is none/draft/revisi/ditolak; no notetaker = nobody until a manager assigns one (allowed anytime unless cancelled) | SECURITY DEFINER functions check `notetaker_id = auth.uid()`, session valid, can view; no client write grants |
| R4 | Eligibility: any meeting that is not cancelled (scheduled, ongoing or finished); finished status is NOT required | Function refuses only cancelled/deleted meetings; no new status requirement |
| R5 | Draft save may be incomplete; first save creates the minute, adds event "Notulen dibuat", audit "Buat"; later saves audit "Ubah"; no notification | Same outcomes in one transaction (events table + `write_audit`) |
| R6 | Limits: conclusion/obstacles/recommendations 5000; decision text and basis 1000; category 60; decision owner must be an active user; decision ids unique within the minute | Same checks as constraints/function validation; ids generated by the database |
| R7 | Submit requires every agenda discussion, a conclusion, no empty decision; creates version n+1 (immutable snapshot with reason), status menunggu_review, notifies leader | `minute_versions` append-only; atomic submit function |
| R8 | Review: only the meeting leader, only while menunggu_review; approve / revise / reject; comment required for revise and reject (max 2000); single step | Review function + `approvals` history row per decision |
| R9 | Revisi and Ditolak behave the same for editing and resubmitting; draft save keeps that status until resubmitted | Same state machine |
| R10 | Approved = read-only; approver and time recorded; missing follow-up actions are flagged, never block approval | Status guard; derived flag |
| R11 | Amendment: notetaker or leader, reason required; status returns to draft, approval fields cleared, approved content stays in version history; only the notetaker then edits | Amendment function; versions retained |
| R12 | Notifications: submit -> leader; approve -> notetaker and participants; revise/reject -> notetaker; amendment -> notetaker and leader; derived reminders for pending review (leader) and returned minute (notetaker) | Needs notification storage (module 08 absent) for the submit/review stages; not for draft save |
| R13 | Decisions are minute content (text, basis, needsAction, category, owner); decision status is derived from action items | Stored with the minute (and in version snapshots) |
| R14 | Action items from a decision: leader, notetaker or authorized manager; the decision must exist in that meeting's minute (any status) | Later module; see inconsistency I1 |
| R15 | Lists: minutes list shows statuses other than none, plus a "finished meetings without minutes" group; approvals list shows submitted/revisi/ditolak/disetujui with "waiting for me" for the leader | Queries by `leader_id` (Demo UI compares names: a client mechanism, not to be copied) |

### Genuine inconsistencies (reported, none resolved here)
- **I1. Decisions from approved minutes.** The owner stated that decisions must originate from valid approved minutes. Demo lists decisions from minutes of any status (`buildDecisionRows`), search includes them, the new-action form offers them, `createAction`/`addActionNote` accept them, and UAT step F6 EXPECTS a decision of a not-yet-approved minute to appear. Affects the later Decisions/Actions stage, not draft saving.
- **I2. Confidentiality in the audit log.** Demo audit uses the real meeting title (also for Rahasia) and writes the review comment and amendment reason into the summary; Super Admin reads the audit log but has no automatic access to Rahasia content (documented rule A4), and production already writes a neutral label for Rahasia (`meeting_label`, migration 9 and 11). Affects production audit entries from the first stage.
- **I3. Cancelled meeting after submission.** Save/submit refuse a cancelled meeting, but `reviewMinute` and `startMinuteAmendment` do not check it; a minute can be submitted while the meeting is still scheduled, the meeting then cancelled, and the leader can still approve. Looks unintended. Affects the review stage.
- **I4. Permission text.** `role-permissions.ts` lists minute approval for `pimpinan_rapat` and `direktur_unit`; Demo behaviour is leader only. Demo behaviour is taken as the reference; the matrix text is inaccurate.
- Also (parity gap, not a rule conflict): Demo can start and finish a meeting (`advanceMeeting`, leader or manager); production has no such function, so the "finished meetings without minutes" group and finished-meeting reports would stay empty. It does not block minutes (R4); it belongs to the meeting module.
- Possible defect (code reading only, NOT VERIFIED): the editor numbers new decisions from d100 on every mount and the Demo page remounts after a save, so adding another decision after saving may collide with an existing id and be rejected as duplicate. Production must generate ids; Demo left unchanged.
- Minor: Demo records a rejection with audit action "Minta revisi"; Demo does not check agenda-note length or that notes match the meeting's agendas (production must).

### Revised first stage: M1 "persisted draft minutes", Demo parity for draft creation and viewing (R1 to R6, R13)
Scope: minute, per-agenda notes and minute decision entries; events table (creation event); one save function; RLS read; neutral-label-or-title audit per I2; reader and server action; production editor bound to real data for database meetings, role simulation removed there; list and meeting detail show the real "Draf" status. Submit, review, amendment, notifications, decision list and action items are not built (controls shown as not yet available: a stage limit, not a rule).
Acceptance criteria: (1) everyone who can view the meeting can read its draft, including participants and Umum/Internal viewers; (2) anyone who cannot view the meeting cannot read it (including Super Admin/CEO on Rahasia without involvement or grant); (3) only the current assigned notetaker can save; leader, participants, managers and Super Admin cannot; after reassignment the new notetaker can and the old one cannot; (4) with no notetaker nobody can save; (5) saving works for scheduled, ongoing and finished meetings and is refused for cancelled or nonexistent ones; (6) incomplete drafts save; limits of R6 enforced; foreign agenda refused; decision ids unique and stable across saves; (7) first save creates exactly one minute, one creation event and one "Buat" audit entry; later saves add "Ubah" audit only; no notification; (8) no minute text in audit; (9) saved content survives reload and another session; a stale save is refused rather than overwriting (database mechanism); (10) Demo files and Demo tests unchanged.
Tests: PGlite tests per criterion including negative RLS/grant cases; a conformance test comparing Demo policy (`canViewMeeting`, `canEditMinute`) with the database for the same fixtures (same approach as `demo-visibility-conformance`); reader/writer unit tests; module verify.sql with a negative control; full suite, tsc, eslint, both builds. Real-database verification BLOCKED until migrations may be applied (migration 11 not applied at last check); browser verification NOT VERIFIED.
Later: M2 submit + versions + leader notification; M3 review, approval history, amendment (needs I3); Decisions/Actions (needs I1).

### Needed from the owner (inconsistencies only)
I2 before M1 (title and comments in audit, or the neutral production rule); I1 before the Decisions stage; I3 before M3.

### Ringkasan (ID)
Mode Demo dipakai sebagai acuan bisnis: draf terlihat oleh siapa pun yang boleh melihat rapatnya; hanya notulis yang sedang ditugaskan dapat menyimpan dan mengajukan; semua rapat yang tidak dibatalkan memenuhi syarat (status selesai tidak diwajibkan); persetujuan satu langkah oleh pimpinan rapat. Daftar pertanyaan pada penilaian sebelumnya ditarik. Ketidakkonsistenan nyata: (I1) keputusan dari notulen yang belum disetujui masih tampil dan dapat ditindaklanjuti, (I2) judul rapat Rahasia dan komentar masuk ke audit, (I3) notulen rapat yang dibatalkan masih dapat disetujui, (I4) teks matriks izin berbeda dari perilaku Demo. Tahap pertama yang disarankan tetap: menyimpan draf notulen, sesuai perilaku Demo. Tidak ada yang diimplementasikan.

---

## MEETING MINUTES: OWNER DECISION ON AUDIT CONTENT (resolves I2) (2026-12-03 10:31 WIB)

**Type: DECISION RECORD AND ASSESSMENT UPDATE. NOT an authorization to implement, create or apply migrations, execute database writes, or change other business rules.** No source, database, migration, env or configuration change; only this section was written.

### Owner decision (applies to the PRODUCTION design; Demo Mode stays unchanged)
1. Audit object label for confidential meetings is `Rapat Rahasia`. The real title of a confidential meeting is never exposed in audit.
2. Audit summaries contain no review comments, rejection comments, amendment reasons, agenda discussion text, minute content or decision content.
3. Operational audit metadata is preserved: actor, timestamp, event type, object reference.
4. Audit records stay immutable; the audit entry is written in the same database transaction as the minute change.
5. Meeting visibility and audit access controls are not weakened.

Status of I2: RESOLVED for production by this decision. Demo still records titles and comment text in its own audit; that is a known, accepted difference between Demo and production.

### How the design meets it (proposal, not implemented)
| Requirement | Production mechanism |
|---|---|
| Label | Existing `public.meeting_label(classification, title)` (migration 9): "Rapat Rahasia" for Rahasia. Umum/Internal keep the title, as the meeting module does today |
| No content | Summaries and `changes` are fixed texts chosen by the function (event type, status before/after, version number, classification). No user-typed value is passed to `write_audit` |
| Actor, time | `audit_logs.actor_id`, `actor_name`, `at` (set by `write_audit` from `auth.uid()` and `now()`) |
| Event type | `action` + `object_type` "Notulen". Action names follow Demo (Buat, Ubah, Ajukan, Setujui, Minta revisi; Demo also logs a rejection as "Minta revisi", with a status change to Ditolak) |
| Object reference | `audit_logs` has NO object-id column. PROPOSED: a fixed `changes` entry holding the meeting id (opaque UUID, not content; minute is one per meeting; meeting numbers are not generated yet). No change to the audit table or `write_audit`. Alternative (a new column) changes the audit module and is not proposed for this stage. Needs confirmation at implementation approval |
| Same transaction | `write_audit` called inside the SECURITY DEFINER function that changes the minute; failure of either rolls back both |
| Immutability and access | Existing triggers block update, delete and truncate; `write_audit` is not callable by clients; only Super Admin reads `audit_logs`. All unchanged |

Comments and reasons are not discarded: they belong in the minute history tables (events/approvals), protected by the same meeting visibility as the minute, which preserves the Demo behaviour that people who can view the meeting see them. The audit log only records that the event happened.

### Updated acceptance criteria (replace criterion 8 of M1; the others are unchanged)
- 8a. For a Rahasia meeting the label is exactly "Rapat Rahasia"; the title appears in no audit column.
- 8b. With unique marker strings in agenda discussion, conclusion, obstacles, recommendations and decision text, no marker appears in `object_label`, `summary` or `changes`.
- 8c. Each entry has actor, time, action, object type and the meeting reference.
- 8d. If writing the audit entry fails, the minute change is rolled back (forced-failure test).
- 8e. Update, delete and truncate of audit rows still fail; non-Super-Admin cannot read them; Super Admin without involvement or grant sees the entry but cannot read the minute rows of a Rahasia meeting.
- Same markers for review comments, rejection comments and amendment reasons apply to M2 and M3.

### Observations outside this decision (not changed, no action taken)
- The existing meeting module (migration 9) writes the user's free-text reason into audit summaries when a meeting is changed ("Rapat diubah. Alasan: ...") or cancelled ("Rapat dibatalkan. Alasan: ..."). Titles are masked there, reasons are not. This decision covers minutes; extending it to meetings would be a separate approved change (forward-only migration).
- The label is fixed when the entry is written: entries made while a meeting was Internal keep its title if it is later reclassified Rahasia (audit rows are immutable).
- Notification messages are not audit records and are not covered by this decision.

### Still open (unchanged): I1 (decisions only from approved minutes; before the Decisions stage), I3 (cancelled meeting can still be approved or amended in Demo; before M3). I4 is a text inaccuracy in `role-permissions.ts`.

### Ringkasan (ID)
Keputusan pemilik dicatat: audit notulen produksi memakai label "Rapat Rahasia", tanpa komentar, alasan, atau isi notulen/keputusan; tetap memuat pelaku, waktu, jenis peristiwa, dan referensi objek; hanya-tambah, satu transaksi dengan perubahan notulen, tanpa melonggarkan akses. Referensi objek diusulkan disimpan di kolom `changes` (tabel audit tidak punya kolom ID). Mode Demo tidak diubah. Belum ada izin implementasi.

---

## PRODUCTION ROADMAP: DEMO MODE AS BUSINESS-FLOW REFERENCE (2026-12-03 10:37 WIB)

**Type: PLANNING ONLY. No application code, migration, database, env or configuration change; no database access; only this section was written.** Demo (Zustand) defines features, permissions, validations, states and transitions; production uses its own database-backed architecture. Supersedes the stage ordering of earlier assessments where they differ.

Status words: DB = database-backed code exists; PARTIAL; PROTOTYPE = screen on dummy data or local state; MISSING. "DB" does not mean verified live: migrations 1-10 were applied to the preview project, migration 11 was not (last check 2026-12-02); real-user (JWT), concurrency and browser verification are NOT VERIFIED.

### 1. Feature inventory and Demo-to-Production mapping
| ID | Demo feature / workflow | Production now | Production mechanism needed |
|---|---|---|---|
| F1 | Login, logout, account switch, active status | DB (Supabase Auth, throttle, password reset, invite confirm, sign out others) | None for parity |
| F2 | Organisation: add, rename, activate/deactivate with cascade | DB (plus positions) | None |
| F3 | Users: role, active, profile, assignments, invite; assignment history | DB (invite real, resend, delete user); history MISSING | History storage (later) |
| F4 | Own account: edit name | DB | None |
| F5 | Meeting visibility (Umum/Internal/Rahasia, involvement, grants) | DB (`can_view_meeting`, conformance test) | None |
| F6 | Create meeting (leader, notetaker, participants, agenda, class, moderator), invitations | PARTIAL: DB create form; no invitations; no meeting number | Number generator (Demo format), notification outbox |
| F7 | Edit meeting (only while scheduled, reason) | PARTIAL: `meeting_update` + action exist, NO UI; edit page is PROTOTYPE and shows success without saving | Bind form to action |
| F8 | Cancel with reason | DB control exists; PROTOTYPE cancel button also shown on database meetings | Remove prototype control |
| F9 | Start and finish meeting (leader or manager) | MISSING (no function) | Transition function + controls |
| F10 | Roster add/remove; own RSVP; notetaker completes attendance | PARTIAL: own attendance DB; roster action exists, no UI; notetaker-completes-attendance to be verified | UI + function check |
| F11 | Assign notetaker at any time before cancel | PARTIAL: only via update while scheduled; no UI | Dedicated function |
| F12 | Grant/revoke explicit access (Rahasia) | MISSING (table and audit trigger only; no write path) | Functions + UI |
| F13 | Open-ended "Sampai Selesai" | MISSING (`ends_at` NOT NULL) | Nullable end + reader/UI |
| F14 | Meeting list, detail, calendar (with period summary), participants page, filters | PARTIAL: DB reader; unit filter uses prototype ids vs database UUIDs; no pagination; some screens use prototype constants | Master-data options, paging |
| F15 | Minutes draft (agenda notes, conclusion, obstacles, recommendations, decisions) | PROTOTYPE (text lost on reload; role simulation) | Tables, RLS, save function (M1) |
| F16 | Submit: validation, immutable version, notify leader | MISSING | Versions + submit function (M2) |
| F17 | Leader approve/revise/reject, history, approved read-only, follow-up flag | PROTOTYPE | Review function, approvals history (M3) |
| F18 | Amendment (notetaker or leader, reason, versions kept) | PROTOTYPE | Amendment function (M3) |
| F19 | Minutes list and Approvals queue; print | PROTOTYPE data; print works from screen | DB queries by ids |
| F20 | Decisions list with status derived from actions; category, owner | PROTOTYPE | Decision records from minutes |
| F21 | Action items: from decision/meeting/instruction; PIC, supporters, verifier, deadline+time, priority | PROTOTYPE | Tables + create function |
| F22 | Progress, evidence (links/notes), submit, verify or return, reassign, cancel; notes without assignment | PROTOTYPE | Transition functions |
| F23 | In-app notifications: invitation, schedule change, cancellation, minute review/returned/approved, new task, verification, completion; derived pending items and deadline/overdue; read/unread | PROTOTYPE | Notification storage written in the same transaction; derived queries |
| F24 | Dashboard KPIs | PROTOTYPE | Queries under RLS |
| F25 | Reports + CSV export | PROTOTYPE | Queries under RLS; logged export |
| F26 | Archive and search (meetings, minutes content, decisions, actions, people) | PROTOTYPE archive; header search = meeting titles only (DB) | RLS-scoped search |
| F27 | Audit log (Super Admin), filters, export | DB | Add new event types; reference entry |
| F28 | Super Admin without involvement sees only administration | PARTIAL (to verify in production menu/routes) | Same rule on server routes |
| F29 | Security attack simulation and incident notifications | Demo-only simulation | Production monitoring is a hardening topic, not a port |
Not in Demo (not planned unless requested): per-type minute templates, meeting-type/settings admin pages, file attachments, guests, recurring meetings, CEO trend dashboard, email.

### 2. End-to-end sequence (each slice ends in a usable, connected workflow)
**S0 Ground rules and truthfulness (small).** No prototype write may claim success on database data (F7, F8, F15 role simulation: disable with a clear "not yet available"); parity harness (below); decide how the uncommitted tree is checkpointed (owner approval for any commit); batch plan for migration 11 (owner approval).
**S1 Meeting lifecycle complete.** F7, F9, F10, F11, F12, F13, meeting number, F14 filter/paging fixes. Outcome: create -> invite roster -> assign roles/access -> edit -> start -> attendance -> finish or cancel, all persisted. Feeds minutes.
**S2 Notification core + minutes draft.** Notification storage and read state (so later slices notify inside their transactions); wire meeting invitation/change/cancel; M1 persisted drafts. Outcome: invited people are informed; notetaker writes and viewers read real minutes.
**S3 Submit and approve.** M2 + M3: submit, versions, leader review, revise/reject, approve, amendment, approvals queue, minutes notifications. Outcome: a meeting can be closed with official minutes.
**S4 Decisions and action items.** F20 to F22 and their notifications. Outcome: approved minutes -> decisions -> actions -> progress -> verification.
**S5 Oversight views.** F23 derived reminders, F24, F25, F26, F19 print/export. Outcome: dashboard, reports, archive and search on real data.
**S6 Hardening and launch.** Cross-module regression, concurrency and load, security review, monitoring and alerting, backups/restore, retention, hosting decision, assignment history, browser test automation, pilot.
Dependencies: S1 -> S2 -> S3 -> S4 -> S5 -> S6. Technical note: `modules.json` orders notifications (08) after decisions (07); the storage core must move earlier (a module-map change, no business change).
Working rule: each slice is built and proven locally (PGlite, no live writes); live application is requested in approved batches, so pending approval or one open item does not stop the next buildable slice.

### 3. Parity method (Demo vs Production)
One shared scenario catalogue (same organisation, users, meetings) run through Demo commands and database functions; compare permissions (extend `demo-visibility-conformance`), state transitions, validations, recipients of notifications and audit event types. A short list of INTENDED differences is kept: neutral Rahasia audit label and no free text (approved), database concurrency/idempotency, server-generated ids and numbers.

### 4. Security controls
**Mandatory in every slice:** server-side identity; default-deny RLS on every new table; no client write grants; writes only through SECURITY DEFINER functions (`search_path=''`) that re-check permission and current state; one transaction for change + history + audit + notification; immutable versions, approval history and audit; stale-write and duplicate-submit protection; input limits; database-generated ids/numbers; the approved audit content rule; search, reports and exports only through RLS; no existence leaks in errors; no secrets in client code; negative authorization tests; no false-success UI.
**Recommended early (cheap or confidentiality-related):** remove free-text reasons from meeting audit summaries (I5, with S1, needs approval); enable leaked-password protection in Supabase Auth (owner action).
**Later (S6):** broad penetration review, load testing, security monitoring/alerting and incident process, audit search and retention/purge, rate limits beyond login, MFA, HTTP hardening headers, backup drills.

### 5. Discrepancies and when a decision is needed
| ID | Discrepancy | Needed before |
|---|---|---|
| I1 | Owner rule "decisions only from approved minutes" vs Demo listing/actioning decisions from any status (UAT F6 expects it) | S4 |
| I2 | Audit confidentiality | RESOLVED (approved rule) |
| I3 | Demo allows approve/amend of minutes of a cancelled meeting | S3 |
| I4 | `role-permissions.ts` says unit director may approve; Demo: leader only | none (text; Demo followed) |
| I5 | Production meeting functions copy change/cancel reasons into audit summaries (Demo does too); minutes rule forbids this for minutes only | S1 (extend the rule or not) |
| I6 | Production offers permanent user deletion; Demo has none; permanent-delete policy undocumented (PD-8) | S6 (keep or restrict) |
Possible Demo defect (code reading, NOT VERIFIED): decision ids may collide after a draft save; production generates ids.
Following Demo without further questions: CEO/Rahasia access, single-step approval, three classifications, meeting number format, attendance statuses, who creates/manages meetings and grants access, open-ended meetings, draft visibility, no unit restriction on participants (Demo applies none; older documents call PD-10 open), flag-only follow-up rule, unassigned notes, completion evidence rule, in-app notifications. Older registers still list several as open and were not edited.
Outside Demo, needed only near launch: retention, domain, hosting/final database (MW-6), pilot scope.

### 6. Verification status and risks
Implemented and tested locally: auth, organisation, users, audit, meeting read/write functions (last full suite 39 files / 544 tests, 2026-12-02). Browser verification: none. Live: meeting module not verified with a real user. Risks: large uncommitted tree; migration approval latency; no browser test tooling; production screens currently able to show false success on real data (S0).

### Ringkasan (ID)
Peta jalan: S0 hentikan "sukses palsu" dan siapkan uji kesetaraan; S1 siklus rapat lengkap; S2 inti notifikasi + draf notulen; S3 pengajuan dan persetujuan; S4 keputusan dan tindak lanjut; S5 dasbor, laporan, arsip, pencarian; S6 pengerasan dan peluncuran. Kontrol keamanan inti wajib di setiap tahap. Keputusan pemilik hanya diperlukan pada ketidakkonsistenan I1, I3, I5, I6 pada tahapnya masing-masing. Belum ada implementasi.

---

## S0 AND S1 PART 1: EXECUTION PROPOSAL, AWAITING APPROVAL (2026-12-03 10:43 WIB)

**Type: PROPOSAL ONLY. No code, migration, database, env or configuration change; no commit/push/deploy; only this section was written.** Scope: S0 (no false success in the meeting workflow; Demo-versus-Production tests) and persisting meeting edits and participant-list changes. Excluded: calendar and unit filter, downstream prototype screens, start/finish, invitations, notifications, access grants, meeting numbers, open-ended meetings.

### Correction to the roadmap
It said the production edit page "reports success without saving". Inaccurate: the prototype edit result says the data only passed validation and is NOT saved. The real problems for database meetings: (a) the edit page uses the prototype/Demo form, whose unit and people ids do not match database ids, and saves nothing; (b) the prototype cancel button flips the screen to "Rapat dibatalkan. Peserta akan diberi tahu." with a not-saved note in brackets, next to the real cancel control; (c) the participants page shows a success-styled notice with a "not saved" note.

### Proven dependencies (existing database functions are not enough)
- D1 `meeting_update` never writes `meeting_agendas`; Demo `updateMeeting` replaces the agenda. Agenda edits cannot persist.
- D2 `meeting_set_roster` takes no expected version and does not bump `row_version`: a stale list silently overwrites another manager's change (violates a mandatory control).
- D3 Demo saves details and participants together; production needs two calls (partial save possible).
- D4 Demo `saveRoster` saves membership and attendance together (manager: all; notetaker: attendance of all; participant: own). Production has membership (manager) and one-person attendance as separate calls.
Not covered and recorded as parity gaps: notifications on schedule change or new participant; absence notes (column exists, no write path; privacy N10); open-ended end time.

### Options
**A. No migration:** edit all fields except agenda (read-only); participant list saved as a separate non-atomic step; stale overwrite only narrowed by an app-side check. Does not meet D1, D2, D3.
**B (recommended). One forward-only migration, authored and tested locally only, NOT applied:** `20261120000000_meeting_edit_roster.sql` in module 05:
- `meeting_save(...)`: atomic Demo `updateMeeting` (details, participants, agenda; expected version; reason rule; same permission and lock rules);
- `meeting_save_roster(meeting, expected_version, rows)`: atomic Demo `saveRoster` without absence notes; bumps version;
- revoke client execute on the older `meeting_update` and `meeting_set_roster` so the new rules cannot be bypassed (functions kept).
Needs explicit approval, because the instruction said no migrations.
**Decision needed with B (I5):** `meeting_update` writes the typed change reason into the audit summary. In `meeting_save`, either follow Demo (reason in audit) or apply the minutes rule (no free text; reason kept in a meeting change history). Recommended: no free text in audit, at least for Rahasia. A change-history table would be part of the same migration (Demo has `meetingChanges`).

### Files (option B)
| File | State in main | Change |
|---|---|---|
| supabase/modules/05-meetings/migrations/20261120000000_meeting_edit_roster.sql (+ generated supabase/migrations copy) | new | two functions, grants |
| supabase/modules/05-meetings/verify.sql, README.md; modules/verify-all.sql | untracked | checks (generated file via db:assemble) |
| tests/db/modules.test.ts | untracked | migration counts 11 to 12, module 05 4 to 5 |
| tests/db/meeting-edit-roster.test.ts, tests/db/meeting-parity.test.ts | new | database and parity tests |
| src/lib/meeting-data/write.ts; tests/unit/meeting-write.test.ts | untracked | argument builders, validation |
| src/app/(dashboard)/meetings/actions.ts | untracked | update and roster actions call new functions |
| src/app/(dashboard)/meetings/new/production-meeting-form.tsx | untracked | add edit mode (prefill, version, reason) |
| src/app/(dashboard)/meetings/[id]/edit/page.tsx | clean | database meetings use the production form |
| src/app/(dashboard)/participants/page.tsx | clean | database meetings use a production roster panel |
| src/app/(dashboard)/participants/database-roster.tsx | new | roster editor, ids only |
| src/components/meetings/meeting-actions.tsx | clean | hide prototype cancel on database meetings |
| tests/unit/meeting-edit-ui.test.ts | new | source-level wiring checks |
NOT touched: `new-meeting-form.tsx`, `participants-view.tsx`, `meeting-detail-view.tsx` (shared with Demo), all Demo files, `src/domain`, calendar. Dummy-data meetings keep their present behaviour.

### Safety and checkpoint (no commit, stash, reset or overwrite)
1. Durable backup folder `C:\Users\denib\yp-mms-backups\<date>-s0s1\`: copy of every file to be modified, SHA-256 manifest, list of files that do not yet exist (rollback = copy back, delete new).
2. Content fingerprint of all main entries and the git index hash before.
3. Implement and verify in a scratch COPY of the dirty working tree (excluding `.env*`, `.mcp.json`, `.claude`, `node_modules`, `.next`, `.git`; dependencies copied), not in main; the owner's dev server is not disturbed.
4. Transfer only the listed paths to main after re-checking that each base hash is unchanged; stop if any differs. Then compare fingerprints: only listed paths may differ; index and the staged rename unchanged.

### Acceptance criteria
1. A manager in scope saves title, purpose, type, unit, classification, mode, place/link, time, leader, notetaker, moderator, participants and agenda; all survive reload.
2. Non-managers, non-viewers and anonymous are refused by the database; only `dijadwalkan` meetings; moving unit needs authority at the target.
3. Reason (min 5 chars) required when schedule, place, mode, link or classification changes.
4. Details, participants and agenda save in one transaction: any failure leaves everything unchanged.
5. A stale version is refused for edit and for roster; nothing overwritten.
6. Leader and notetaker (and moderator) cannot be removed; existing attendance is kept; Rahasia editor cannot lock themself out.
7. Roster: manager changes membership and attendance; notetaker attendance only; participant own only.
8. Audit written in the same transaction; "Rapat Rahasia" label; free-text rule per the I5 decision.
9. No success message without a confirmed save; database meetings show no prototype save or cancel; nothing claims participants were notified.
10. Demo files and Demo behaviour unchanged.

### Tests
Baseline first in the scratch copy (expect 39 files / 544 tests, tsc and ESLint clean). Then PGlite tests for criteria 1 to 8 including negative cases and a forced-failure rollback; parity tests running the same scenarios through Demo `updateMeeting`/`saveRoster` and the database functions (accept/reject and resulting data), with intended differences listed (version check, no notifications yet, no absence notes, end time required); unit tests; guards (`meeting-data-boundary`, `authorization-boundary`, `demo-capabilities`, `demo-gating`, `semantic-buttons`, `feedback-overlay`, `meeting-write`, `modules`); full vitest, tsc, ESLint, db:check, both builds.
NOT covered: browser verification (no tool), live database (migrations 11 and 12 not applied; no live writes). Until applied, the new actions against the preview database return "belum diaktifkan", never success.

### Approvals requested
(a) option A or B; (b) with B, authoring migration 12 locally; (c) the I5 audit rule; (d) the checkpoint strategy.

### Ringkasan (ID)
Rencana S0 dan bagian pertama S1: fungsi database yang ada tidak cukup (agenda tidak ikut tersimpan, daftar peserta tanpa pelindung data usang, penyimpanan tidak atomik). Disarankan opsi B: satu migrasi maju-saja yang dibuat dan diuji lokal saja. Pengerjaan di salinan sementara lalu hanya berkas terdaftar dipindahkan, dengan cadangan dan sidik jari; tanpa commit atau stash. Menunggu persetujuan; belum ada implementasi.

---

## S0 AND S1 PART 1: IMPLEMENTATION REPORT (2026-12-03 11:23 WIB)

**Type: IMPLEMENTATION (approved) + VERIFICATION. No commit, push or deploy. No stash, reset or checkout.** Demo Mode, `src/domain`, shared prototype screens (`new-meeting-form`, `participants-view`, `meeting-detail-view`) and the calendar were not modified.

### Live database (Supabase preview) - read this first
| Migration | State |
|---|---|
| 20261119000000 (access-audit neutral label; ordered prerequisite) | APPLIED in this task; function source hash equals the locally built one |
| 20261120000000 (this task) | **NOT APPLIED.** The `execute_sql` call carrying it was declined ("SQL execution was declined."). Not retried, split or routed through another tool. Verified afterwards: no history table, none of the new functions, data unchanged (0 meetings, 2 profiles, 23 audit rows) |
The migration file was amended AFTER the declined attempt (attendance version trigger, below), so the version to apply is the one now in the repository. Until it is applied, saving a meeting edit or a participant list against the preview database returns "Modul rapat database belum diaktifkan di lingkungan ini." and never reports success; the old `meeting_update`/`meeting_set_roster` stay callable there.

### Database changes (module 05, migration 20261120000000, local only)
- Table `meeting_change_history` (reason, changed field names, actor, time): RLS read via `can_view_meeting`, no client writes, updates blocked by trigger.
- `meeting_save(...)`: details, participants and agenda in one transaction; expected version; manager in scope; only `dijadwalkan`; moving unit needs authority at the target; reason (5 to 2000 characters) when schedule, place, mode, link or classification changes; attendance preserved; agenda rewritten only when changed; chair, notetaker, moderator always participants; Rahasia editor cannot lock themself out.
- `meeting_save_roster(meeting, expected_version, rows)`: membership and attendance together; manager all, notetaker attendance of existing participants, participant own row; chair, notetaker, moderator cannot be removed; only `dijadwalkan`; no change = no new version and no audit.
- Trigger `meeting_participants_bump_version`: any attendance change advances the meeting version. Added because the existing own-attendance control did not, so an older participant list could silently overwrite newer attendance (reproduced by a test, then fixed). The version is opaque and may advance by more than one.
- `meeting_update` and `meeting_set_roster`: client EXECUTE revoked (functions kept).
- Audit: label "Rapat Rahasia" if Rahasia before or after; summaries fixed text; `changes` holds meeting id, changed field names, classification and counts. No reason, title, schedule, place, names or agenda.

### Application changes
- Edit page: database meetings use the production form in edit mode (database ids, version, reason when required); success only after the server confirms; says participants are not notified.
- Participants page: when the database module is active, a database roster panel (new `database-roster.tsx`); otherwise the previous prototype view, unchanged.
- Detail page: prototype cancel button hidden for database meetings (the real control remains). Demo unaffected (it passes `onCancel`).
- `updateMeetingAction` and `setRosterAction` call the new functions (`setRosterAction` now takes version and rows).

### Files (18 paths; nothing else changed)
Modified: `src/app/(dashboard)/meetings/[id]/edit/page.tsx`, `meetings/actions.ts`, `meetings/new/production-meeting-form.tsx`, `participants/page.tsx`, `src/components/meetings/meeting-actions.tsx`, `src/lib/meeting-data/write.ts`, `supabase/modules/05-meetings/README.md`, `05-meetings/verify.sql`, `supabase/modules/verify-all.sql`, `tests/db/meetings-mutations.test.ts`, `tests/db/modules.test.ts`, `tests/unit/meeting-write.test.ts`.
New: `participants/database-roster.tsx`, the migration (module source and generated copy), `tests/db/meeting-edit-roster.test.ts`, `tests/db/meeting-parity.test.ts`, `tests/unit/meeting-edit-ui.test.ts`.
Existing tests changed: calls moved from the revoked functions to the new ones; the assertion that the reason appears in the audit summary was inverted (approved rule); version numbers are no longer predicted; migration counts 11 to 12.

### Verification
| Check | Result |
|---|---|
| Baseline before changes (isolated copy) | PASS 39 files / 544 tests, tsc, ESLint |
| Database tests, in-memory PostgreSQL (persistence after commit, authorization incl. anon, state, stale writes, forced failure rollback, attendance, history, audit markers) | PASS 19 |
| Demo vs database parity (same seed, same scenarios) | PASS 10 |
| Full suite in main | PASS 42 files / 581 tests |
| `db:check`, `tsc --noEmit`, ESLint in main | PASS |
| `npm run build`, Demo OFF and ON (isolated copy, identical files) | PASS; mode confirmed from output |
| Live preview: migration 11 | applied, source verified; its behaviour NOT VERIFIED live |
| Live preview: migration 12 behaviour, PostgREST with a real user, module verify.sql | NOT VERIFIED (not applied) |
| Browser UI (edit form, roster panel) | NOT VERIFIED |
Note: `05-meetings/verify.sql` now contains migration-12 checks and will report FAIL on the preview database until it is applied.

### Differences from Demo (known, not resolved)
Moderator must stay a participant (previous production behaviour and the approved criteria; Demo's roster requires only chair and notetaker). Roster changes only while scheduled (Demo has no status lock; matters once start/finish exist). No notifications. No absence notes. End time required. Change history stored but not shown on screen. Audit lists counts and field names instead of names and values (approved confidentiality rule). Database participant panel does not include the prototype screen's attendance summary.

### Limitations and not changed
Meeting cancellation still writes its typed reason into the audit summary (outside this scope). The edit form assumes a meeting ends on its start date. Unit filter, calendar, other prototype screens: untouched.

### Working tree and recovery
HEAD `51835f1`, 141 status entries (133 before; 8 newly listed), 0 stashes, git index unchanged, staged rename preserved. Backup and manifest: `C:\Users\denib\yp-mms-backups\2026-12-03-s0s1\` (originals in `files\`; rollback = copy back and delete the new files).

### Next step needing the owner
Allow the `execute_sql` call for migration 20261120000000 (or say it was declined on purpose). Then: apply, compare function-source hashes with the local build, check privileges, run the module verification (rolled-back test data), and test with a real signed-in user.

### Ringkasan (ID)
S0 dan bagian pertama S1 selesai secara lokal dan terintegrasi ke pohon kerja utama (581 tes lulus, tsc/ESLint bersih, kedua build lulus). Ubah rapat dan daftar peserta kini disimpan secara atomik dengan versi, alasan di riwayat (bukan di audit). Di database pratinjau: migrasi 11 diterapkan, tetapi migrasi 12 DITOLAK saat eksekusi sehingga belum diterapkan; sampai diterapkan, penyimpanan menampilkan "belum diaktifkan", tidak pernah sukses palsu. Perilaku di Supabase dan tampilan browser belum diverifikasi. Tidak ada commit, push, atau deploy.

---

## MIGRATION 12 APPLICATION, SECOND ATTEMPT: REFUSED, STOPPED (2026-12-03 11:29 WIB)

**Type: authorized live application attempt. Result: BLOCKED. Not retried, split, or routed through another tool. No code change; only this section was written.**

### Pre-application checks (PASSED)
- Main unchanged since the implementation report; module migration source and flat copy identical (SHA-256 `D429BA73...`, file MD5 `03bec2521ef74f20ca712825ffd34e8d`).
- Live dependencies present: meeting tables, `app_settings`, `audit_logs`, helper functions from migrations 8 and 9, `row_version`/`moderator_id`; migration 11 present; no migration-12 object present. Migration 12 does not functionally use anything changed by 11; it follows it only in file order.

### Attempt
`execute_sql` with the migration from `begin` to `commit` (one transaction). Exact response: `{"status":"declined","message":"SQL execution was declined."}`

### State afterwards (read-only query)
No history table, none of the new functions, no new trigger; `meeting_set_roster` still callable by authenticated users; migration 11 present; 0 meetings, 2 profiles, 23 audit rows. Nothing was applied, partially or otherwise.

### Requested items
| Item | Status |
|---|---|
| 1. Inspect SQL and dependencies | PASS |
| 2. Apply migration 12 | FAIL (refused) |
| 3. Verify live schema/functions against source | NOT VERIFIED (nothing to verify) |
| 4. Live workflow with a signed-in test user | NOT VERIFIED |
| 5. Application no longer reports module not enabled | FAIL/expected: edit and roster saves still return "belum diaktifkan" |
| 6. Regression tests after migration | NOT RUN (no migration, source unchanged; last full run 42 files / 581 tests, passed) |

Note for item 4: no test-user credentials are available to this session, so even after application the tests possible here are database-level ones that simulate a signed-in identity inside a rolled-back transaction; a real sign-in through the application would need the owner (or credentials the owner supplies outside chat).

### Possible cause (HYPOTHESIS, not confirmed)
Earlier research recorded in `docs/production/STATUS_REPORT_2026-12-02.md`: the Supabase MCP server asks its own confirmation for destructive-looking SQL, and the VS Code client reportedly declines it without showing a dialog. Consistent with: the small migration 11 call being accepted and this one (contains `delete from` inside function bodies) declined twice. The tool does not say why.

### Options for the owner (none taken)
1. Apply from a Claude Code CLI session in a terminal and approve the dialog if shown (an earlier CLI session applied migrations 8-10).
2. Use the project runner with the owner's own database URL: `npm run db:apply -- --url "$DATABASE_URL" --baseline-through 20261119000000` (needs `psql`; the runner path with `psql` has never been run here).
3. Documented Supabase option `skip_elicitations=execute_sql` in the MCP configuration, keeping per-call approval on: a configuration change that removes one confirmation layer; only on the owner's explicit decision.
After application: compare function-source hashes with the local build, check privileges and policies, run the workflow tests in a rolled-back transaction, then the full suite.

### Ringkasan (ID)
Penerapan migrasi 12 DITOLAK lagi dengan pesan persis "SQL execution was declined.". Tidak diulang atau diakali. Basis data tidak berubah sedikit pun; migrasi 11 tetap terpasang. Penyimpanan ubah rapat dan daftar peserta di pratinjau masih menampilkan "belum diaktifkan". Menunggu keputusan pemilik tentang cara menerapkannya.

---

## MIGRATION 12 VIA CLAUDE CODE CLI: PREPARED, WAITING FOR THE OWNER TO RUN IT (2026-12-03 11:33 WIB)

**Type: PREPARATION ONLY. Migration 12 is NOT applied.** No SQL write was sent from this session after the two refusals. VS Code Chat cannot run an interactive CLI session that shows the owner an approval prompt (a headless run would execute without review), so the owner starts the CLI.

**CLI instruction: read and follow `C:\Users\denib\yp-mms-backups\2026-12-03-s0s1\m12-cli\RUNBOOK.md`.** Migration: `supabase/migrations/20261120000000_meeting_edit_roster.sql`, SHA-256 `D429BA73AFCC708B90640C411F8DDC2A5D28D4E3805651EEABE4A5CA5839B8A7`.

Prepared in that folder (outside the repository): `1-precheck.sql` (read-only), `2-fingerprint.sql` (read-only), `expected-fingerprint.json` (21 rows from the local build), `3-workflow-test.sql` (always rolls itself back; identity SIMULATED, not a real sign-in), `RUNBOOK.md`.

Rehearsal on a local PostgreSQL built from all migrations: workflow test 39/39 passed and left nothing behind; negative control without migration 12 stops immediately (cannot pass falsely). A variable-name clash in the test script was found by the rehearsal and fixed before handing it over.

Live state at preparation (read-only): migration 11 applied; no migration-12 object; 0 meetings, 2 profiles, 23 audit rows, 2 assignments; organisation codes PRG and KEU and positions Manager and Staff exist (needed by the test); server 17.11.

NOT VERIFIED until the CLI run: application of migration 12, live schema comparison, live workflow, API recognition of the new functions, regression after migration. A real signed-in application test remains NOT VERIFIED regardless.

### Ringkasan (ID)
Migrasi 12 BELUM diterapkan. Disiapkan runbook dan skrip untuk dijalankan pemilik lewat Claude Code CLI di terminal (agar persetujuan dapat ditinjau). Uji alur kerja telah dilatih lokal 39/39 dan selalu membatalkan dirinya sendiri. Setelah CLI selesai, Chat akan memverifikasi ulang secara independen.

---

## MIGRATION 12 VIA SUPERVISOR-WORKER: NOT STARTED, RESTRICTION REPORTED (2026-12-03 11:37 WIB)

**Owner request:** delegate to a Claude Code CLI Worker with approvals surfaced through Chat; no terminal use by the owner; stop and report if approval cannot be obtained.

**Result: STOPPED before launching a Worker. No SQL write was attempted.**
- The Chat session's shell is non-interactive (stdin is the null device), so it cannot host an interactive CLI session.
- A headless Worker either auto-denies anything needing approval (`--permission-prompts none`) or expects a host program to answer approvals. No such host exists here; writing one would be a new program answering approvals for an operation already refused twice, which is not the normal approval mechanism.
- Sending a refused operation through another agent without the owner's own approval dialog would circumvent the refusal.

**Live state (read-only, now):** migration 11 present; no migration-12 object; 0 meetings, 2 profiles, 2 auth users, 23 audit rows, no test users.

**Verification items:** applied / schema comparison / workflow 39 of 39 / rollback of test data / API recognition / regression after migration: NOT VERIFIED or NOT RUN (nothing was applied). Real application sign-in: NOT VERIFIED.

**Terminal-free options for the owner (none taken):**
A. Documented Supabase MCP option `skip_elicitations=execute_sql` added by the owner to the project's MCP server address, then reconnect. The VS Code per-call approval then remains the review step, shown in Chat. Conditions: confirm that `execute_sql` is NOT auto-allowed in permission settings (otherwise nothing would review the SQL); remove the option afterwards. This removes one safeguard layer. It assumes the refusal comes from the server's own confirmation, which is a hypothesis.
B. Supabase dashboard SQL editor (web page): the owner pastes the migration file and runs it; Chat then performs all verification.
Either way, Chat verifies afterwards using the prepared kit in `C:\Users\denib\yp-mms-backups\2026-12-03-s0s1\m12-cli\`.

### Ringkasan (ID)
Worker tidak diluncurkan: shell Chat tidak interaktif sehingga persetujuan Worker tidak dapat ditampilkan, dan menjalankannya tanpa persetujuan berarti mengakali penolakan. Basis data tidak berubah. Pilihan tanpa terminal: (A) opsi skip_elicitations dengan persetujuan per panggilan tetap aktif, atau (B) SQL editor di dashboard Supabase. Menunggu keputusan pemilik.

---

## 2026-12-03 — Local approval bridge (Supervisor–Worker): built, owner demonstration pending

**Location:** `c:\PROJECT\PAK NURWAN\claude-approval-bridge\` (outside this repository; see its `README.md` for architecture, usage, MCP integration, failure modes, limitations). No YP-MMS code changed. No MCP or permission configuration changed. No commit/push/deploy. Migration 12 not run and still not applied.

**Mechanism:** `--permission-prompt-tool` with a local MCP server → broker on 127.0.0.1 → Supervisor CLI (`src/supervisor.mjs`). Schema measured on Claude Code 2.1.335 (not documented): input `{tool_name,input,tool_use_id}`, answer `{behavior:"allow",updatedInput}` / `{behavior:"deny",message}`; invalid answer or dead server blocks the tool. PreToolUse hooks rejected (documented fail-open on timeout/crash).

**Verification:** 24/24 mock tests (three consecutive passes before review fixes, passing after). Real CLI with a SIMULATED owner: 15/15 final run; an earlier `--long` run passed 13/13 including approval after >3 minutes (before the review fixes).

**Review:** read-only Worker (opus) review. Fixed: invisible-character display, bridge folder inside Worker folder, absolute deny rules, cancel/abort on failure, shell directory pinning, over-claiming tests and comments. Not fixable in this design: the bridge cannot prove the owner typed the decision; same-OS-user isolation; reads inside the Worker folder are not prompted; audit hashes are unkeyed.

**NOT VERIFIED:** round trip decided by the real owner (demonstration pending: two Workers, scratch folder, requests expire 2026-12-03T05:27Z); Supervisor MCP server in VS Code (not registered; applies only to new conversations); `requiresUserInteraction` forcing a prompt (test model declined to call the tool); `--resume` with the bridge; whether VS Code prompts for the `decide` command.

**Implementation note:** written by the Supervisor, not delegated, so the component controlling Worker permissions is not authored by the Worker.

### 2026-12-03T05:07Z — Approval bridge: round trip with the real owner PASSED

Owner replied in chat `APPROVE 96ZZFC` / `REJECT KQS5CP`. Both recorded and delivered to the correct Worker sessions. 96ZZFC (session b8dd203b): `demo-A.txt` created with exactly the shown content. KQS5CP (session 7bf41d54): denied, `demo-B.txt` not created, Worker did not retry. Audit log intact (7 entries, latest hash 88e4695c42bb86b1). Bridge stopped afterwards; runtime credentials removed.

Still NOT VERIFIED: Supervisor MCP server in VS Code, `requiresUserInteraction` prompting, `--resume` with the bridge, whether VS Code prompts for the `decide` command. Task stops here; migration 12 untouched; no commit/push/deploy.

### 2026-12-03 — Approval bridge: VS Code permission confirmation NOT VERIFIED (inspection only)

Owner saw no Allow/Deny prompt when `decide` ran. Read-only inspection: no permission rules (allow/ask/deny) in user, project-local or `~/.claude.json` project entries; no managed or project settings file; VS Code sets no initial permission mode; this conversation has been in `auto` mode, including when `decide` ran. So nothing required a prompt. Proposed "ask" rules were explained to the owner; **no settings changed, awaiting approval**. The README's suggested rule pattern is too narrow (misses a quoted script path) and should be corrected with the same approval.

### 2026-12-03T05:25Z — Approval bridge: Bash and PowerShell permission prompts PASSED

Supersedes the "NOT VERIFIED" entry above, only for the tested command form.

**Settings (added by the owner through the VS Code Permissions panel, "all projects"):** a read-only check confirmed all three `ask` rules in user-level `~/.claude/settings.json`, with model, update-channel and theme settings still present. The Supervisor changed no settings. Permission mode remained `auto`.

| Rule | Status |
|---|---|
| `Bash(*supervisor.mjs* decide*)` | **PASSED** — owner saw the prompt, selected No, command blocked |
| `PowerShell(*supervisor.mjs* decide*)` | **PASSED** — owner saw the prompt, selected No, command blocked |
| `Edit(~/.claude/settings.json)` | **LISTED, NOT TESTED** |

**Tested form (once per shell, bridge stopped, nonexistent request ID, invalid owner statement):** `node "c:/PROJECT/PAK NURWAN/claude-approval-bridge/src/supervisor.mjs" decide 00000000-0000-0000-0000-000000000000 --digest none --owner-said "TEST ONLY"`

**Limitations:** the rules are not a security boundary (differently worded commands, wrappers, module imports or direct broker calls do not match); they do not cover the `decide_request` MCP tool; a shell command can still rewrite settings; the bridge cannot prove the owner typed a decision; same-OS-user isolation; reads inside a Worker folder are not prompted; audit hashes are unkeyed.

**Still NOT VERIFIED:** the Edit rule's prompt; other command forms (unquoted or relative path); choosing Yes at the prompt during a real approval; other permission modes; Supervisor MCP server in VS Code and `requiresUserInteraction`; `--resume` with the bridge.

**Documentation:** this report and the bridge README's Ask-rule section. No code, settings or permission-mode changes; no further tests; migration 12 **not applied**; no commit, push or deploy.

### 2026-12-03T05:29Z — Migration 12 resume: STOPPED at Phase 1, no execution path for the Worker

**State (read-only):** project `lilwtmuciqsaftoysama`; migration 12 **NOT APPLIED** (no history table, 0 of 4 functions); 10/10 prerequisite functions; migration 11 present; 0 meetings, 2 profiles, 2 auth users, 2 assignments, 23 audit rows, no test users or leftover trigger. Both copies of the migration hash `D429BA73…9B8A7` (467 lines, 23,064 bytes); the bridge's credential filter would not auto-deny it. HEAD `51835f1`, 141 status entries, 0 stashes.

**Blocker:** the bridge launcher gives the Worker only built-in file and shell tools and loads only the approval server (`--strict-mcp-config`), so the Worker has no database tool. No authorised database credential path exists for its shell. The Supervisor's Supabase tools were not used for writing: that is not the Worker, `execute_sql` was declined twice for this migration, and in auto mode no rule guarantees the owner sees a prompt.

**Smallest additional capability (proposed, NOT built, needs owner approval):**
1. Opt-in in `launch-worker.mjs`: one Supabase MCP server for that Worker, scoped to this project, with `execute_sql` routed to the bridge by an ask rule and other database write tools denied. `execute_sql` matches how earlier migrations and the rolled-back workflow test were designed; the file has its own `begin`/`commit`.
2. The server's own confirmation (MCP elicitation) cannot be answered by a headless Worker. Either set `skip_elicitations=execute_sql` for the Worker's private config only (bridge approval becomes the sole confirmation; reverses the earlier "do not disable safeguards" instruction, so needs explicit approval), or relay the elicitation to the bridge with an Elicitation hook (more code, unverified). That elicitation is the cause of the earlier declines is still a hypothesis.
3. Check that `execute_sql` input equals the migration file (normalised line endings) before it is presented to the owner, because the model must retype it.
4. Unverified prerequisite: whether a headless Worker can use the existing Supabase sign-in. Test first with a read-only call.

**Not run:** Phase 2 and Phase 3 (database objects, tests, Demo independence check, TypeScript, lint, build, signed-in/browser verification). Only this file changed. No SQL writes, no commit, push or deploy.

### 2026-12-03T05:38Z — Option B (relay Supabase confirmation): investigation only, nothing built

Owner rejected Option A; prefers B; implementation **not approved**.

**Measured:** (1) headless Worker (CLI 2.1.335) used the existing Supabase sign-in for `get_project_url` only (project `lilwtmuciqsaftoysama`; server 0.21.0, "modern" protocol; 12 tools, no account tools). (2) Mock stdio server, protocol 2025-11-25: Worker declares form/url elicitation; a `--settings` Elicitation hook works under `--restricted`; decline/accept honoured (accept SIMULATED); no hook, no output, crash, bad output and timeout all produced `cancel`, operation not run. Hook input has server name, message, mode, schema, session id; **no SQL, no tool-call id**.

**From published source (main branch; hosted build not confirmed identical):** `execute_sql` asks only when the client declares form elicitation AND the SQL is classified destructive; otherwise it **runs without asking**. Migration 12 is flagged through `delete from` at lines 244, 254, 383 inside function bodies. The prompt names the project, not the SQL; expires after 10 minutes. Earlier "SQL execution was declined." matches the server's decline text, so the VS Code client very likely declined it (not directly observed).

**Verdict:** B is feasible to build, but "never silently bypassed" cannot be guaranteed from the client side. Mitigation: a canary gate (a flagged statement against a nonexistent temp table) in the same Worker session, which the owner rejects, before the migration.

**NOT VERIFIED:** hook relay on the hosted "modern" protocol; sign-in reuse with a private Worker MCP config; idle-timeout behaviour during a confirmation (HTTP default 5 min); model retyping 23 KB exactly.

**Implementation requirements (awaiting approval):** private project-scoped MCP config with all other Supabase tools denied; bridge auto-denies any `execute_sql` not equal to the pinned file (line endings normalised); Elicitation hook relaying to a second bridge request with its own code; bind a confirmation to exactly one approved, unfinished SQL call in that session and to the expected project, else decline; owner window under 4 minutes; tests; gates: sign-in, canary, then migration.

**Unchanged:** bridge code, Worker/MCP configuration, settings, database. Migration 12 not applied. Throwaway probe files only in the session scratchpad. No commit, push, deploy.

### 2026-12-03T06:04Z — Database Worker implemented and tested on mocks; BLOCKED on Supabase sign-in for the Worker

**Built (in `claude-approval-bridge`, backup of the previous version in `claude-approval-bridge-backup-pre-db`):** database mode in the launcher (only the project-scoped connection `supabase-bridge`, no built-in tools, `apply_migration` denied); pinned scripts by SHA-256 with the file substituted into the call (the model types no SQL); Elicitation hook relaying Supabase's confirmation as a second owner request with its own code; duplicate and uncertain-execution lock until a recorded database check (`reconcile`); `policies/m12.json` pins `sql/m12-trial.sql`, migration 12 (`d429ba73…`) and the workflow test (`82925b4c…`).

**Verified:** 35/35 bridge tests; real CLI with SIMULATED owner: 8/8 against a MOCK database (script bytes arrive exactly; confirmation relayed; rejection blocks) and 15/15 earlier suite. Read-only opus review: 5 defects, all fixed. YP-MMS baseline BEFORE migration: vitest 581/581, tsc, ESLint, db:check clean; 141 status entries.

**Blocker:** a Worker's private connection reports `needs-auth`. Pointing a Worker at the project's `.mcp.json` (to reuse the existing sign-in) was **denied by the auto mode classifier** (unauthorized access); not retried or worked around. Needs the owner's approval to register `supabase-bridge` (local scope) and complete a browser sign-in.

**Not done / NOT VERIFIED:** any real Supabase confirmation on the "modern" protocol; whether the sign-in is reused by the Worker's connection; trial; migration 12 (**not applied**); post-migration tests, builds, Demo independence re-check, signed-in browser testing. No database call was made in this step. No commit, push, deploy.

### 2026-12-03 (about 06:08Z) — `supabase-bridge` registered and signed in (owner approved); connection check PASSED; trial awaiting owner

Local-scope entry in `~/.claude.json` for this project, URL `…?project_ref=lilwtmuciqsaftoysama&features=database`. Sign-in needed an interactive terminal, so it ran in its own window; owner authorised in the browser; exit 0. Restricted check with no tool calls and no SQL: connected; five database tools only, no account tools; `execute_sql` parameter is `query` only (as read by the model). Trial request **A8BPV6** (session `84b10c1a…`, `sql/m12-trial.sql`, `7140ec41…`) is pending the owner's decision.

**To remove when work ends (owner requirement, then verify):** `claude mcp logout supabase-bridge`, then `claude mcp remove supabase-bridge -s local`; stop the bridge.

### 2026-12-03T06:11Z — Confirmation trial PASSED end to end; migration 12 request pending

Owner `APPROVE A8BPV6` (exact trial SQL) then `APPROVE F6PPEX` (Supabase's own confirmation, which named project `lilwtmuciqsaftoysama`, relayed by the hook). Result: expected `42P01 … does not exist`; read-only precheck afterwards identical to baseline; trial reconciled. Migration request **SRY384** (session `17679377…`) holds SQL identical to the migration file (`d429ba73…`), pending the owner's decision. Migration 12 **not applied** at this point.

### 2026-12-03T06:14Z — MIGRATION 12 APPLIED to the preview project and verified

Owner `APPROVE SRY384` (exact file, `d429ba73…`) then `APPROVE F7F3ZE` (Supabase's confirmation, project `lilwtmuciqsaftoysama`). One `execute_sql` call, no error, no retry. Supervisor read-only checks: history table present, 4/4 new functions, schema fingerprint **21/21 rows identical** to the local build; counts unchanged (0 meetings, 2 profiles, 2 auth users, 2 assignments, 23 audit rows); reconciled. Integration test request **2AHUCS** (`3-workflow-test.sql`, `82925b4c…`) pending the owner's separate approval.

### 2026-12-03 (about 06:25Z) — Migration 12 task COMPLETE: integration test, cleanup and app checks

- **Integration test** (owner `APPROVE 2AHUCS`): **39/39 passed, none failed**; ends by design with `YP001 M12-RESULTS` and rolls back. **Supabase asked no confirmation for this script** (SQL approval only). Identity SIMULATED inside the database.
- **Leftover check (read-only):** 0 meetings/agendas/participants/history; 2 profiles, 2 auth users, 2 assignments, 23 audit rows; no test users, trigger or function; migration still applied. `meeting_change_history` has RLS enabled.
- **Cleanup verified:** bridge stopped, runtime keys removed; `supabase-bridge` signed out and removed; no config entry; the same definition reports `needs-auth`. Server-side revocation of the authorisation grant NOT VERIFIED. The original `supabase` connection was not touched.
- **App checks:** vitest 581/581; tsc, ESLint, db:check clean; builds Demo OFF and ON succeed (demo-only text 0 / 1), in an isolated copy with 0 differing source files and no env files. No Supabase imports found in demo or domain code.
- **Bridge:** audit log intact (27 entries). README updated with database mode.
- **NOT VERIFIED:** signed-in application/browser use of edit and roster saving; that the app's API layer (PostgREST) serves the new functions; module `verify.sql` on live; concurrency on live; effect of a confirmation being rejected on the real server.
- **Migration history:** applied through `execute_sql`, so Supabase's migration history was not updated or reconciled (not requested).
- **Working tree:** 141 status entries, HEAD `51835f1`; in YP-MMS only this file changed during this task. No commit, push, deploy.

### 2026-12-03 — Phase 3 verification: signed-in workflow (part 1; real sign-in test still PENDING)

**Verified by source inspection and a read-only live check**
- Production edit calls `meeting_save` (data, participants, agenda); roster calls `meeting_save_roster`; own attendance calls `meeting_set_attendance`. No calls to the old `meeting_update` / `meeting_set_roster`.
- Argument names match the live function signatures; both save functions are executable by `authenticated`.

**Defects found and fixed (uncommitted)**
1. Meeting edit: success confirmation vanished after saving (form keyed on `row_version`). Now keyed on meeting ID; the form submits the version loaded with its fields, so stale data is still rejected.
2. Roster: same cause. The message now lives in the parent component.
3. Database meeting detail: unit/department name was blank. Names now come from `org_nodes`; Demo does not set these fields.
- Files: `meetings/[id]/edit/page.tsx`, `meetings/new/production-meeting-form.tsx`, `meetings/[id]/meeting-detail-view.tsx`, `participants/database-roster.tsx`, `lib/meeting-data/{database,model}.ts`, `tests/unit/meeting-edit-ui.test.ts`.

**Verified in a SIMULATION only** (real app code, isolated copy, fake Supabase and fabricated session; proves nothing about the database, RLS or sign-in)
- Before the fix the two confirmations and the unit name failed; after it all 8 checks passed (save, reload, roster add and attendance, two roster saves in a row, functions called).

**Verified on the owner's dev server (port 3000), signed out**
- /meetings, /meetings/new, a meeting and its edit page, /participants, /calendar, /dashboard, /users all redirect to /login.

**Regression**
- Vitest 582/582, tsc, eslint, `npm run db:check` pass. Builds with Demo Mode off and on pass (isolated copy).

**NOT VERIFIED**
- Real signed-in create/edit/roster/attendance, persistence in the live database, signed-in authorization boundaries. No browser tool is connected and no credentials are available; a temporary Edge window was opened for the owner to sign in.

**Known, not changed**
- Meeting list, calendar, dashboard, archive, minutes, reports and search still look unit names up in the prototype list, so database meetings show a blank unit there.
- The app has no delete for meetings; cancel is the only cleanup, and the cancel reason is copied into audit.

No commit, push, deploy, migration, or database write.

### 2026-12-03 (about 09:45Z) — Phase 3 verification: real signed-in test (part 2; supersedes the PENDING items above)

**Method:** owner signed in themselves in a temporary Edge window (Kepala Divisi/Koordinator, Keuangan); the session was driven over the DevTools protocol against the owner's dev server (port 3000) and the live preview database. No passwords, cookies or tokens were read.

**VERIFIED on the real signed-in app**
- Create meeting; edit title, purpose, location (reason required), agenda (one changed, one added with duration); success message stays; values persist after reload.
- Roster: add participant, set attendance, two saves in a row, remove participant; own attendance on the detail page; all persist. Leader's remove button disabled.
- Detail page shows unit and department name.
- Authorization: moving the meeting to units outside the user's scope is refused and nothing stored; /users, /organization, /audit-log show "Akses ditolak"; unknown meeting ID shows "Data tidak ditemukan"; signed out, pages redirect to /login.
- Outdated edit form and outdated roster are rejected with a message and not stored (after fix 4).
- Cancel through the app; afterwards no edit, cancel or roster save is offered.

**Defect 4, found only in the real test:** outdated saves hung on "Menyimpan…". The meeting functions raise `40001` for a stale version; the Supabase API layer treats it as retryable. Logs showed 108 conflict errors in about two minutes from a couple of clicks, and a 504. Data was not overwritten. The database tests bypass the API and cannot see this.
- App fix (uncommitted): `meetings/actions.ts` checks `row_version` before `meeting_save`, `meeting_save_roster`, `meeting_cancel`. Verified live for edit and roster; cancel not exercised with a stale version.
- **RESIDUAL, needs a database change (NOT made, needs owner approval):** a change landing between that check and the save, or a direct API call, still loops. Raise a non-retried error code instead of `40001` in `meeting_save`, `meeting_save_roster`, `meeting_cancel` (and `meeting_update`), and update `mapMeetingDbError`, module `verify.sql` and DB tests.

**Incident (assistant error):** while signing out, the test script matched the wrong button and ran "Keluar dari perangkat lain" (`logout?scope=others`, 09:40:32Z). Other sessions of the test account were ended; signing in again restores them. No data affected. The correct sign-out was then done.

**Test data and cleanup**
- One cancelled meeting `[UJI] Dari formulir lama` (20 Dec 2026) remains with 1 participant, 2 agenda items, 1 change-history row; 13 new audit rows. The app has no delete. The title came from a stale-form attempt in which the second tab had not actually changed anything, so that save was legitimately accepted.
- Browser closed, temporary profile deleted, temporary servers stopped; no retry loop still running at 09:41Z. Owner's dev server left running.

**Regression after all fixes:** Vitest 583/583, tsc, eslint, db:check pass; builds with Demo Mode off and on pass (isolated copy). Demo Mode source not changed in this task.

**NOT VERIFIED**
- Super Admin signed in; a second non-participant or other-unit user viewing this meeting; notulis/participant-only permissions; Rahasia meetings; own-attendance conflict cases; production build against the live database; module verify.sql on live.

**Working tree:** 141 status entries, HEAD `51835f1`, no stash. No commit, push, deploy or migration. Database writes happened only through the application's own screens.

### 2026-12-03 — Migration 13 prepared: non-retried save-conflict code (NOT APPLIED)

**File:** `supabase/migrations/20261121000000_meeting_conflict_code.sql` (source: same name under `supabase/modules/05-meetings/migrations/`), 440 lines, 20481 bytes, LF.
SHA-256 `696677f82efd126d1c31686dfdc7da5a55be0c261fd810ab1d7346b14dc95764`.

**Database change:** `meeting_save`, `meeting_save_roster`, `meeting_cancel` raise `YP001` instead of `40001` for a stale version. `create or replace` only, one line per body, guarded against missing functions; messages, row lock, authorization order, atomicity and grants unchanged; no data change. Expected API result: HTTP 400 once (before: PostgREST re-runs until timeout).
`prosrc` md5 (CR removed), live today -> after: cancel `b1da1413…9465` -> `48610617…669d`; save `d715a21b…bafd2` -> `351e6c84…1fc1`; roster `5872d754…daba` -> `f98c4578…569f`. The "today" values match the live preview (read-only check). Full values: cancel b1da1413daacfb733616ac69fe465219 / 4861061750e55f8644bd8c974524669d; save d715a21b77546a7848f8004bf78bafd2 / 351e6c84b4ee23b3ae519a87ddb61fc1; roster 5872d7543ac7cb879506ee60c064daba / f98c4578101f0457ec8cbe6af2a5569f.

**App/test changes (uncommitted):** `write.ts` maps `YP001` and `40001` to the existing conflict message; `meetings/actions.ts` pre-check kept (needed until applied); new `tests/db/meeting-conflict-code.test.ts` (7 tests); stale expectations and migration counts updated in three other DB tests; meetings `verify.sql`, `verify-all.sql`, module README updated.

**Verified:** Vitest 590/590, tsc, eslint, db:check; builds with Demo Mode off and on. In PGlite: the later of two saves from one version gets `YP001` at the function and changes nothing (save, roster, cancel); authorization still decided first; no client-callable function raises 40001/40P01.

**NOT VERIFIED**
- Two truly overlapping connections, and that PostgREST answers `YP001` once without re-running. A local proof (portable PostgreSQL 17.11 + official PostgREST 14.18, scratchpad only) was written but its execution was **denied by the auto mode classifier**; not run, not worked around. PGlite has one connection. The non-retry expectation rests on PostgREST's documented status mapping and the client library source, not on a measurement.
- Anything on the live database (migration not applied).

**For execution (needs separate owner approval)**
- Apply the app change before or with the migration (older app code would show the generic error for `YP001`).
- Supabase will probably ask its own confirmation (function bodies contain `delete from`).
- Until applied, live `verify.sql` would FAIL its two stale-version checks.
- `meeting_update` still raises 40001; clients cannot call it. Re-granting it (M12 rollback) would bring the loop back.
- Genuine deadlocks (40P01) are still re-run by the API, as before.

No migration applied, no database write, no commit, push or deploy. HEAD `51835f1`, no stash.

### 2026-12-03 (about 10:20Z) — Migration 13 APPLIED to the live preview project

Supersedes "NOT APPLIED" above. The owner chose to skip the local PostgreSQL/PostgREST proof (not run).

**Execution (approval bridge, database Worker, one pinned file)**
- File `20261121000000_meeting_conflict_code.sql`, SHA-256 `696677f82efd126d1c31686dfdc7da5a55be0c261fd810ab1d7346b14dc95764`; pending request SQL compared byte for byte with the file.
- Owner approvals: SQL `APPROVE KW7BPB` (10:12Z); Supabase's own confirmation `APPROVE H93N6W` (10:15Z). Bridge audit log intact.
- Precheck: live functions equalled the replaced source. Result: success, empty result set. Migration history table not updated (same as migration 12).

**Verified live (read-only)**
- `meeting_cancel`, `meeting_save`, `meeting_save_roster`: md5 `48610617…669d`, `351e6c84…1fc1`, `f98c4578…569f` = migration source; one `YP001` each, no `40001`; one overload each; SECURITY DEFINER, empty search_path, grants unchanged (no anon).
- No client-callable function raises 40001/40P01 (only `meeting_update`, not callable by clients).
- Data unchanged: 1 cancelled meeting (version 15), 1 participant, 2 agendas, 1 history row, 36 audit rows.

**Regression:** Vitest 590/590, tsc, eslint, db:check pass. Builds not rerun (no application code changed since the passing builds).

**Cleanup:** bridge stopped; `supabase-bridge` signed out and removed (verified). Server-side revocation of the OAuth grant not verified. Policy `policies/m13.json` kept in the bridge folder. Module README status line updated.

**NOT VERIFIED**
- Live behaviour of a conflict through the API (one HTTP 400, no re-run), and two truly overlapping saves. The app's pre-check answers ordinary stale saves before the function is called, so using the app does not exercise `YP001`.
- Live behavioural integration test / module verify.sql after migration 13 (a database write; not requested or run).

**Follow-up (not done):** the `isStale` pre-check and its comment in `meetings/actions.ts` can now be removed or reworded. No commit, push or deploy.

### 2026-12-03 (about 17:40 WIB) — S1: start and finish a meeting implemented; Migration 14 prepared, NOT APPLIED

**Implemented (uncommitted)**
- Migration `supabase/migrations/20261122000000_meeting_lifecycle.sql` (210 lines, 9794 bytes, SHA-256 `5d6f8c13029d0ab9f69bd5b3d73f129831f1bc05facfa7afbc55360ecc8a853c`; module copy identical):
  - New `meeting_advance(meeting, expected_version, to)`: scheduled -> ongoing -> finished only; meeting leader or in-scope manager; row lock; `YP001` for a stale version; content-free audit in the same transaction; signed-in users only.
  - `meeting_save_roster`: attendance can now be recorded while ongoing or finished (Demo behaviour); adding/removing people stays scheduled-only; cancelled stays locked. Without this, starting a meeting would stop the notulis completing attendance.
- App: `advanceMeetingAction`; "Mulai rapat" / "Selesaikan rapat" on the database meeting detail; on conflict the page refreshes; confirmation stays even when no control remains (also fixes this for cancel by a non-participant); roster screen allows attendance only after start.
- Tests: new `tests/db/meeting-lifecycle.test.ts` (12); module `verify.sql`/`verify-all.sql` lifecycle checks; counts and two expectations updated; module README.

**Passed:** Vitest 603/603; tsc; eslint; db:check; builds with Demo Mode off and on; meetings verify.sql locally 66 checks, 0 FAIL. Simulation only (real app code, fake Supabase): 10 start/attendance/finish checks and the 8 earlier edit/roster checks.
**Failed then fixed:** one unit test counted five server actions; now six.
**Read-only live precondition:** `meeting_save_roster` equals the Migration 13 version; `meeting_advance` absent; only cancelled meetings exist.

**NOT VERIFIED:** anything on the live database; signed-in start/finish; overlapping requests.

**Needs owner action:** approve execution of Migration 14 through the approval bridge (`claude-approval-bridge/policies/m14.json` prepared; connection NOT registered, bridge stopped). Requires a browser sign-in, SQL approval, and probably Supabase's confirmation. Until applied, the new buttons answer "belum diaktifkan"; the roster screen would allow attendance on ongoing meetings but none can exist yet.

**Remaining S1 gaps seen, not implemented:** assigning/changing the notulis after a meeting has started (Demo `assignNotetaker`); database unit names blank outside the meeting detail.

Demo Mode source not changed. No migration applied, no database write, commit, push or deploy. HEAD `51835f1`, no stash.

### 2026-12-03 (about 17:50 WIB) — Migration 14 APPLIED to the live preview project

Supersedes "NOT APPLIED" above.

**Execution (approval bridge, one pinned file)**
- `20261122000000_meeting_lifecycle.sql`, SHA-256 `5d6f8c13029d0ab9f69bd5b3d73f129831f1bc05facfa7afbc55360ecc8a853c`; pending SQL identical to the file; live precondition checked.
- Owner approvals: SQL `APPROVE 49AEX7` (10:44Z); Supabase confirmation `APPROVE D8E2E5` (10:45Z). Bridge audit log intact. Result: success. Migration history table not updated.

**Verified live (read-only)**
- `meeting_advance` md5 `ccd1650ebce4697e12aaf1a4c199acf9`, `meeting_save_roster` md5 `f4e5683a70eea30fb75366bd542ec515`: both equal the source; SECURITY DEFINER, empty search_path, signed-in only.
- No client-callable function raises 40001/40P01. Data unchanged (1 cancelled meeting, 1 participant, 2 agendas, 36 audit rows).

**Regression:** Vitest 603/603, tsc, eslint, db:check pass.
**Cleanup:** bridge stopped; `supabase-bridge` signed out and removed (verified). Provider-side grant revocation not verified.

**NOT VERIFIED:** signed-in start / attendance after start / finish through the application; live verify.sql (writes test data, needs its own approval); overlapping requests. No commit, push or deploy.

### 2026-12-03 (about 18:00 WIB) — S1: assign or change the notulis after start; Migration 15 prepared, NOT APPLIED

**Behaviour (Demo `assignNotetaker`):** in-scope manager only (not the leader); any status except cancelled; active user; unchanged choice refused; new notulis becomes a participant, old one stays.

**Implemented (uncommitted)**
- `supabase/migrations/20261123000000_meeting_notetaker.sql` (88 lines, 3565 bytes, SHA-256 `b181646c3c695a9943c3e0ab4442dbd6830004fa22bac3c42d9e3b06f9cbeb2c`; module copy identical): one new function `meeting_set_notetaker(meeting, expected_version, notetaker)`; row lock; `YP001`; audit in the same transaction **without names** (deliberate difference from Demo); signed-in only; no table or data change.
- `setNotetakerAction`; "Tetapkan notulis" on the database meeting detail for managers until cancelled (people list from `assignable_people`). The function also allows removal (null); the screen, like Demo's, offers assign/change only.
- Tests: new `tests/db/meeting-notetaker.test.ts` (10); counts updated; module `verify.sql`/`verify-all.sql` and README.

**Passed:** Vitest 614/614; tsc; eslint; db:check; builds with Demo Mode off and on; meetings verify.sql locally 71 checks, 0 FAIL; simulation (real app code, fake Supabase) 6 new checks and 18 earlier ones.
**Read-only live precondition:** function absent, prerequisites present.
**NOT VERIFIED:** anything live; signed-in assignment; overlapping requests. No notification is sent (not built). Demo Mode source not changed. No database write, commit, push or deploy.

### 2026-12-03 (about 18:15 WIB) — Migration 15 APPLIED to the live preview project

Supersedes "NOT APPLIED" above.
- `20261123000000_meeting_notetaker.sql`, SHA-256 `b181646c3c695a9943c3e0ab4442dbd6830004fa22bac3c42d9e3b06f9cbeb2c`; pending SQL identical to the file; owner `APPROVE K8G782` (11:11Z). Supabase asked no separate confirmation. Bridge audit log intact. Migration history table not updated.
- Verified live (read-only): `meeting_set_notetaker` md5 `6ccddacb4e7fb83669f59f3acdad73b0` equals the source; SECURITY DEFINER, empty search_path, signed-in only. Data unchanged (1 cancelled meeting, 1 participant, 36 audit rows).
- Regression: Vitest 614/614, tsc, eslint, db:check pass.
- Cleanup: bridge stopped; `supabase-bridge` signed out and removed (verified). Provider-side grant revocation not verified.
- **NOT VERIFIED:** signed-in start, attendance after start, finish and notulis change through the application; live verify.sql (writes test data); overlapping requests.
- S1 lifecycle (create, edit, participants, start, finish, cancel, notulis) is now implemented in code and database. Open: no notifications; database unit names blank outside the meeting detail; `isStale` pre-check can be retired. No commit, push or deploy.

### 2026-12-03 (about 18:25 WIB) — Signed-in lifecycle test: PASSED

**Method:** owner signed in (Kepala Divisi/Koordinator) in a temporary Edge window; driven over DevTools against the owner's dev server and the live preview database. App screens only; no passwords, cookies or tokens read.

**VERIFIED**
- Create with a second participant; start; edit and cancel no longer offered after start.
- Ongoing: roster has no add/remove; attendance saves and persists. Notulis assigned and persists; current notulis not offered again.
- Finish; then notulis changed and attendance saved on the finished meeting; both persist. Edit page refuses a finished meeting; list shows "Selesai".
- Outdated finish (attendance changed in a second tab): conflict message, status unchanged; the next click succeeded.
- **Live `YP001` is not retried** (previously unverified since Migration 13): one `meeting_advance` request, HTTP 400, exactly one conflict error in postgres_logs (11:21:16Z). Sequential outdated request, not two truly overlapping ones.
- Database (read-only): meeting finished, version 12, 2 participants, notulis is a participant. 8 new audit rows (36 -> 44), none containing the people's names.

**Cleanup:** signed out with the exact "Keluar" control (this device only); window closed; temporary profile deleted.
**Test data left:** `[UJI] Siklus` (21 Dec 2026, "Selesai"), besides the earlier cancelled test meeting. The app has no delete.

**NOT VERIFIED:** a second signed-in user (notulis-only, participant-only, other unit, Super Admin); Rahasia meetings; overlapping requests; notulis removal (no screen control); live verify.sql.
**Seen:** database meetings still show no unit name in the meeting list. No code change, commit, push or deploy in this test.

### 2026-12-03 (about 18:50 WIB) — Unit names and unit filters for database meetings

**Cause:** screens looked units up in the prototype list (slug IDs). Database meetings carry organisation UUIDs, so names were blank, unit/department filters matched nothing, and the dashboard "Rapat per Unit" chart stayed at zero.

**Fix (uncommitted; no migration, no database write)**
- New `src/lib/meeting-units.ts`: `unitNameOf`, `departmentNameOf`, `unitOptions`, `departmentOptions`. Database meetings use names/codes read from `org_nodes`; filter options come only from the meetings the viewer can see. Prototype/Demo meetings resolve exactly as before.
- `lib/meeting-data/{database,model}.ts` also carry the unit code.
- Used by: meeting list, meeting detail, calendar, dashboard, archive (+ department filter), minutes list, minute page, approvals, decisions, participants prototype view.
- New `tests/unit/meeting-units.test.ts` (4).

**Passed:** Vitest 618/618; tsc; eslint; db:check; builds with Demo Mode off and on. Simulation (real app code, fake Supabase): meeting list and filter, calendar filter, dashboard name and chart, minute page, archive and filter; earlier edit/roster checks.
**NOT VERIFIED:** signed in against the live database; Demo Mode screens in a browser (covered by unit tests and builds only).
**Limits:** with database data, a filter lists only units that have a visible meeting; with none visible it shows the prototype names. The "finished meetings without minutes" notice shows no unit (it never did). Reports still use prototype data (they do not read database meetings). Approvals, decisions and minutes tables list no database meetings until the minutes module exists.
Demo Mode source (`src/domain`, `src/components/demo`, `src/app/demo`) not changed. No commit, push or deploy.

### 2026-12-03 (about 19:10 WIB) — Pre-commit audit

- Branch `main`, level with `origin/main` at `51835f1` before committing. Repository on GitHub is **public**.
- 195 files scanned (`.env*`, `.mcp.json`, `.claude` never opened): no keys, tokens, private keys, passwords or connection strings; no real e-mail addresses (placeholders only); no large or binary files; no stray artifacts. Present in docs: the preview project reference and local Windows paths (not credentials).
- `.mcp.json` is untracked and **not** covered by `.gitignore`; excluded by hand. Worth adding to `.gitignore`.
- Applied Migrations 12-15: bytes on disk equal the approved fingerprints, module copies identical, stored without line-ending conversion. No `.gitattributes`: with `core.autocrlf=true` a fresh Windows checkout would give CRLF copies whose SHA-256 differs from the approvals.
- Removed `supabase/migrations/(1)-(6)*` have identical renamed copies; every non-comment line of the removed `supabase/manual` and `supabase/verify` scripts is present under `supabase/modules`.
- Checks: db:check clean; no code changed since the last full run (618/618, tsc, eslint, both builds).
- **Push warning:** commit `51835f1` carries a Vercel status "Deployment has completed", so pushing `main` triggers a Vercel deployment.

### 2026-12-03 (about 19:15 WIB) — Committed locally; PUSH HELD for the owner

- Branch `main`; commit `88f54f674582d274f3c36993a0eda11e63d82f18` (195 files) plus this handoff commit.
- **Not pushed.** The request was to push but not deploy to Vercel, and a push to `main` triggers a Vercel deployment. Owner decision needed.
- Working tree: only the untracked `.mcp.json` remains (deliberately not committed).

### 2026-12-03 (18:53 WIB) — Pushed `main` to GitHub on the owner's instruction

- Branch `main` -> remote `origin` (`denisetiabudii/yp-mms`, stays PUBLIC: BNSP examiners need access). Fast-forward `51835f1..9990a09`; no force, no history change.
- `88f54f674582d274f3c36993a0eda11e63d82f18` feat: database-backed meeting lifecycle and organisation unit lookup
- `9990a0964b13f29ce128809c9db6eff9ba99513d` docs: record the commit and the held push in the session handoff (its "PUSH HELD" note is superseded by this entry)
- https://github.com/denisetiabudii/yp-mms/commit/9990a0964b13f29ce128809c9db6eff9ba99513d
- Verified: remote HEAD equals local; GitHub shows the two commits, 195 files, no `.mcp.json`/`.env`/`.claude`/`.pem`.
- GitHub message on push: "Bypassed rule violations for refs/heads/main: Changes must be made through a pull request."
- Vercel (automatic, accepted by the owner): status success, "Deployment has completed" (11:52:30Z); `yp-mms.vercel.app/login` returns 200. NOT verified: signed-in behaviour on the deployed site, or which Supabase project it uses.
- Working tree after the push: this handoff entry is uncommitted; `.mcp.json` untracked. No database, Vercel setting or visibility change.

### 2026-12-05 (about 09:30 WIB) — S2: in-app notifications and minute drafts implemented; Migrations 16–17 prepared, NOT APPLIED

**Notifications** (`supabase/modules/08-notifications/migrations/20261124000000_notifications.sql`, 762 lines, SHA-256 `17a8bb64198cb2919abeb32364ce69ee2077bd161b839d01ae1a4da18545786d`)
- Tables `notifications`, `notification_reads`; internal `notify_meeting`; `notifications_set_read`. `meeting_create`, `meeting_save`, `meeting_cancel`, `meeting_save_roster`, `meeting_set_notetaker` replaced with ONLY notification calls added (same transaction).
- Demo events/wording: invitation (create, added participant, notulis assigned), schedule/place change, cancellation with reason; actor not notified; recipient-only reads, only while the meeting is visible. Derived "today/tomorrow" reminders. Separate from security incidents and audit.
- App: database feed on `/notifications` (cards, read state, mark all), real header badge (the fixed "3" removed).

**Minute drafts** (`supabase/modules/06-minutes-approval/migrations/20261125000000_minute_drafts.sql`, 239 lines, SHA-256 `11a9fb96881f5b16ddbb6d6166ad0f37e5be41dfa31629bf496d10719cec1e8b`)
- `meeting_minutes` (one per meeting, `row_version`), append-only `minute_events`, `minute_save_draft`. Current notulis only; any non-cancelled meeting; draft/revisi/ditolak; `YP001` on stale; read by whoever may view the meeting; content-free audit.
- Demo versions minutes only on submission, so drafts have history (events) but no versions yet. Submit/review/amend NOT built (S3); controls hidden for database meetings.
- App: database editor on `/minutes/[id]`; stored status on lists/detail; decision owners are chosen from meeting participants (Demo offers all users).

**Modules:** 06 and 08 now implemented with README and `verify.sql`; 08 depends only on 05.

**Passed:** Vitest 653/653; tsc; eslint; db:check; builds with Demo Mode off and on. Module verify.sql 06 and 08: 10 checks each, 0 FAIL (local).
**Simulation only** (real app code, fake Supabase, isolated copy): 17 Production checks; Demo smoke test 4 checks (notifications, minute save and reload).
**Read-only live precondition:** the five meeting functions equal the sources replaced; new objects absent.
**NOT VERIFIED:** anything on the live database; signed-in behaviour; overlapping requests.
**Limits:** feed shows the newest 200; no minute/task notifications yet; no email/push; reminders are computed when pages are read (no scheduler); notification of grant-access is not applicable (no access-grant path in production).
No database write, commit, push or deploy so far.

### 2026-12-05 (about 09:15 WIB) — Migrations 16 and 17 APPLIED to the live preview project

Supersedes "NOT APPLIED" above.
- Approval bridge, pinned files, pending SQL identical to each file. Migration 16: `APPROVE EZUG6S` (SQL, 02:08Z) and `APPROVE 5JP3CR` (Supabase confirmation, 02:09Z). Migration 17: `APPROVE C43KW8` (02:10Z; no separate confirmation). Bridge audit log intact. Migration history table not updated.
- Precheck: the five replaced meeting functions equalled their sources; new objects absent.
- Verified live (read-only): `meeting_create`, `meeting_save`, `meeting_cancel`, `meeting_save_roster`, `meeting_set_notetaker`, `notify_meeting`, `notifications_set_read`, `minute_save_draft`, `minute_text` fingerprints equal the sources; `notify_meeting` and `minute_text` not client-callable; the four new tables have RLS, signed-in SELECT only, no anon access. Existing data unchanged (2 meetings, 44 audit rows); 0 notifications and 0 minutes (no backfill: earlier meetings have no notifications).
- Regression after applying: Vitest 653/653, tsc, eslint, db:check pass.
- Cleanup: bridge stopped; `supabase-bridge` signed out and removed (verified). Provider-side grant revocation not verified.
- **NOT VERIFIED:** signed-in notification and draft behaviour on the live database; second-user visibility there; overlapping requests; live `verify.sql` (writes test data, needs its own approval). The owner's dev server on port 3000 was not responding at 09:15.
- Not committed, pushed or deployed. The deployed site runs the previous commit: its meeting functions now write notifications, but it has no database notification screen or draft saving until this work is released.

### 2026-12-05 (about 09:30 WIB) — Signed-in S2 test: PASSED

**Method:** owner signed in two accounts in turn in a temporary Edge window (Koordinator/Kepala Divisi, then Super Admin as a participant); app screens only; no passwords, cookies or tokens read; each signed out with "Keluar" (this device); window closed and profile deleted.

**VERIFIED on the live preview database**
- Actor: "Rapat besok" derived reminder, details on opening, mark read persists, bell count; no notification for own changes (create, room change, cancel).
- Draft: save, reload, second save without reload; outdated tab refused with the conflict message, typed text kept, newer draft not overwritten; list and meeting detail show "Draf"; no submit or role simulation; read-only after cancellation.
- Recipient: three cards (invitation, schedule/place change, cancellation); opening does not mark read; mark one, mark all, mark unread persist; "Lakukan Tindakan" opens the meeting; draft readable, not editable, with history.
- Database (read-only): 3 notifications; draft v3; 3 content-free "Notulen" audit rows.
**Seen (same as Demo):** a room-only change produces "Jadwal rapat ... berubah menjadi <date time>" without naming the room.
**Test data left:** cancelled meeting `[UJI] S2` with its draft and notifications.
**NOT VERIFIED:** a non-involved user, another unit, Rahasia meetings, notulis reassignment while signed in.

### 2026-12-05 (about 09:45 WIB) — Eight test accounts: SQL route rejected; BLOCKED on a supported provisioning step

- A one-time SQL script writing to Supabase Auth tables was submitted (`UJQWHM`) and **rejected by the owner**. Nothing was created (verified: 2 auth users, no test unit, audit unchanged). Script, pin and its password file deleted; bridge stopped; connection removed. Owner instruction: no direct writes to internal Auth tables.
- **Blocker:** no connected tool calls the Supabase Auth Admin API; the application's only provisioning workflow is an e-mail invitation (needs real mailboxes, gives no preset password); the admin key may not be read or used outside the app's existing workflow. Public signup stays disabled.
- **Prepared:** `.local/TEST_ACCOUNTS.local.md` (8 accounts, unique random passwords, status NOT CREATED), `.local/` added to `.gitignore` and verified with `git check-ignore`; `docs/testing/PRODUCTION_ROLE_TEST_MATRIX.md` (rules, implemented scope, 8 discrepancies, planned accounts).
- **Waiting for owner:** choose (A) owner adds the 8 users in the Supabase dashboard with auto-confirm, then the assistant sets names, roles, `[UJI]` unit and assignments through the app signed in as Super Admin; or (B) approve a temporary Super-Admin-only server action that calls `auth.admin.createUser` inside the app, removed afterwards.
- No account created or verified. No commit, push or deploy.

### 2026-12-05 (about 10:00 WIB) — Eight test accounts created and verified (Option B)

Supersedes the "BLOCKED" entry above.
- Owner approved Option B and signed in as Super Admin. A temporary Super-Admin-only page and server action (development server only) created 8 confirmed accounts with the Supabase Auth Admin API (`createUser`, no e-mail), the units `UJI` > `UJD` > `UJV`, roles and assignments through the existing authorised database functions. No direct Auth-table write; no SQL script; the admin key stayed on the server.
- **Temporary code removed** after use: no files, no references, no `createUser` call in `src`.
- Verified by actual sign-in on the login page, one fresh browser per account: all 8 sign in with the correct role; permissions and refusals recorded in `docs/testing/PRODUCTION_ROLE_TEST_MATRIX.md`.
- Credentials only in `.local/TEST_ACCOUNTS.local.md` (ignored by Git, statuses updated). Not recorded here.
- Data: 10 auth users (8 test, 2 original unchanged); one finished meeting `[UJI] Matriks Peran` with draft and notifications; no refused attempt stored.
- **Risks to the owner:** simple temporary passwords; the test Super Admin has full administration over real users and the test CEO sees Internal meetings of every unit. Deactivate both when testing ends. The deployed site may use the same database.
- No commit, push or deploy.

### 2026-12-05 (about 11:50 WIB) — Migration 18 (meeting access) applied and verified

- Applied to preview `lilwtmuciqsaftoysama` through the approval bridge: owner approved B8TGUQ, then Supabase's confirmation 2TFCTY. SQL = the pinned file `20261126000000_meeting_access.sql`.
- Verified live: the four function bodies match the file; SECURITY DEFINER, empty search_path, no anon execute; two SELECT policies on `meeting_access`; authenticated has SELECT only.
- Verified with signed-in test accounts: uninvolved Super Admin, CEO, Direktur and Kepala Divisi read nothing of a Rahasia meeting; grant and revoke work; audit shows `Rapat Rahasia` with no meeting content or cancel reason.
- App fix (no SQL change): the Production revoke button now asks for confirmation with the same dialog and wording as Demo; regression test added.
- Rollback comment in the migration file is incomplete; the missing statement is in `supabase/modules/05-meetings/README.md`.
- **Open policy risk 1 (same as Demo):** an in-scope Manager, Direktur Unit or Kepala Divisi who only holds a grant can grant others and revoke anyone's grant, including the creator's. No status or creator restriction.
- **Open policy risk 2 (same as Demo):** a Rahasia meeting can end up with nobody able to manage it (creator revoked, remaining manager revokes themselves). Recovery needs a database change.
- Cancellation reasons written to the audit log before this migration remain (audit records are immutable; test data).
- Migration 19 (inactive-account reads) NOT applied; awaiting presentation and owner approval. No commit, push or deploy.

### 2026-12-05 (about 12:45 WIB) — Role and permission gaps closed; migration 19 applied

- Migration 19 (`20261127000000_inactive_account_reads.sql`) applied to preview through the approval bridge (owner approved XUCRAG; no Supabase confirmation was requested). Five policies verified live; 17 policies on those tables, all admin paths go through `is_super_admin()`, which requires a valid session.
- Application changes (uncommitted): Super Admin workflow menus and pages gated; create action hidden and `/meetings/new` redirected for non-creators; access grant/revoke screen with confirmation; deactivation also blocks/unblocks sign-in through the Auth Admin API; neutral message for blocked accounts.
- Results for the six items and all eight roles: `docs/testing/PRODUCTION_ROLE_TEST_MATRIX.md` (including limitations).
- Deactivation retest with the Staff test account: open and old sessions refused, new sign-in refused, reactivation restores new sign-in without reviving old sessions. Account is active again; no password changed.
- Checks: 667 tests, typecheck, lint, db:check pass; builds with Demo Mode off and on passed on the final application code.
- Test data left (all cancelled or finished, no delete function): the `[UJI]` meetings including `[UJI] Matriks Peran`; audit and notification rows remain.
- Temporary `supabase-bridge` connection and its stored login removed; bridge stopped. No temporary provisioning code in `src`.
- **Open:** access tokens of other devices stay valid until expiry after "Keluar dari perangkat lain"; own profile readable by a deactivated token; `my_*` helpers outside migration 19; delegation and no-manager risks.
- Next task requested by owner: codebase structure cleanup and duplication audit. No commit, push or deploy.

### 2026-12-05 — Codebase structure cleanup and duplication audit

- Inventory, decisions, file changes and remaining debt: `docs/audit/CODEBASE_STRUCTURE_AUDIT.md`.
- Consolidated: confirmation flow; notification titles, kind type and date helpers; email input handling and format check; mascot layout; form field and class strings; `byId`, `ROMAN`, `positionId`, `dateOf`, meeting write fields, form error type, meeting manager roles.
- Deleted 6 unreferenced files; moved 1. No database, permission or schema change.
- One behaviour difference: the sign-in email field now tidies pasted addresses like the other sign-in screens.
- Verified: 673 tests, typecheck, lint, db:check, both builds, eight-role browser pass, revoke dialog retest.
- Note: on this machine under load the full test suite took about 8 minutes (it looked like a hang at a 10-minute limit).
- Test account `[UJI]` data and `.local/TEST_ACCOUNTS.local.md` unchanged. No commit, push or deploy.

### 2026-12-05 — Owner decision on lib/search; task closed

- Keep `src/lib/search` as a tested but not yet integrated capability. Integration into the header is deferred until global search behaviour and role-based and confidential-meeting visibility requirements are defined.
- Closing check (read-only): migration 19's policies are live and all eight test accounts are active and not blocked. No tests repeated. No commit, push or deploy.

### 2026-12-05 — Security remediation: migration 20 (session revocation) applied and verified

- Design and root causes: `docs/audit/SECURITY_REMEDIATION_2026-12.md`. Fail closed: a session needs a UUID `session_id` and a valid `amr` time; `iat` is never used.
- Applied to preview through the approval bridge (HM3ZE4; no Supabase confirmation). Eight functions match the file; `ended_sessions` and `session_cutoffs` have RLS, no policies and no client privileges.
- Live with real sessions: both sign-out methods refuse old and refreshed tokens for reads and writes; requester and new sign-ins work; app buttons verified in two browsers; deactivate/reactivate retest passed; all eight accounts sign in and are active.
- **NOT TESTED:** password-recovery and invitation token compatibility (no mailbox for the `.test` accounts; deferred by owner).
- Known limit: signing out directly through the Supabase Auth API, outside the app, does not revoke already issued access tokens.
- Migrations 21 and 22 not applied at the time of this entry. No commit, push or deploy.

### 2026-12-05 (about 17:25 WIB) — Migrations 21 and 22 revised and submitted for approval (NOT applied)

- First version of migration 21 rejected by the owner (WPCWVE, unused). Fixed: authority re-checked after the row lock in every write function that needed it; invariant triggers lock before reading; `meeting_update`/`meeting_set_roster` retired; direct writes revoked from `service_role`; recovery `admin_deactivate_with_replacement` (Demo parity, Users screens).
- Also fixed an **existing** bug live on the preview until migration 21 is applied: `meeting_set_attendance` lets anyone who can view a meeting WITHOUT a notetaker set another person's attendance.
- Evidence: 691 tests; `npm run test:concurrency` 72/72 on PostgreSQL 17.12 (previous design fails it); parity 51 Rahasia, 7 Internal, 17 recovery; rehearsal on the 11 preview meetings.
- Pending: 7F3BC9 (migration 21), RFJBRS (migration 22). Neither applied. Preview verified directly: migration 20 applied; no migration 21/22 objects.
- Environment context only: 12 local Supabase containers (stack "yp-mms", created 2026-11-27) restarted when Docker Desktop was opened for the concurrency tests. They are not work of this task and say nothing about the preview; a read-only check showed neither migration 20 nor 21 objects there. The test container was removed; Docker Desktop is still open.
- No commit, push or deploy.

### 2026-12-05 (about 17:30 WIB) — Migration 21 applied and verified

- Owner approved 7F3BC9 and Supabase's confirmation AW4643. Applied file SHA-256 `2ad3a8367b6c1010…`.
- Verified live: 19 functions match the file; 11 meetings each have their creator as responsible manager; existing rows unchanged; no client or service_role direct writes on the four meeting authority tables; M22 absent.
- Real accounts: attendance of others refused without a notetaker; grant-only manager refused on grant, revoke, manager changes, cancel and notulis; uninvolved Super Admin and CEO see nothing; sole manager cannot remove self; six rounds of simultaneous removals never left the meeting unmanaged; transfer works; audit shows no title; UI shows the controls only to the responsible manager.
- Test data: `[UJI] Rapat Penanggung Jawab` (cancelled).
- Until migration 22 is applied: do not deactivate, re-role or re-assign people who are responsible managers (Dimas for the two Rahasia meetings).
- No commit, push or deploy.

### 2026-12-05 — Security remediation complete: migration 22 applied; final verification

- Migration 22 applied (RFJBRS, Supabase confirmation TYP3BN). Nine functions match the file; five deferred triggers enabled; no unmanaged Rahasia meeting. All three remediation migrations (20, 21, 22) are now on the preview.
- Live: deactivation, role change, assignment removal and direct assignment delete of a sole responsible manager are refused. Super Admin recovery works on the Users screen, gives the admin no access and shows no title; after reactivation the old token stays refused and the responsibility is not restored.
- A unit-level Rahasia meeting where only the director is eligible has no replacement candidate until a Super Admin assigns one.
- Final regression: 691 tests, typecheck, lint, db:check, concurrency 72/72 (PostgreSQL 17), builds with Demo Mode off and on, eight-role browser pass.
- **NOT TESTED:** password-recovery and invitation links under the new session rule (no mailbox). Kepala Divisi and Notulis authority actions were not exercised live under the new rules (automated tests only).
- Accounts: eight test accounts unchanged and active. Dimas is sole responsible manager of four cancelled `[UJI]` Rahasia meetings (each has one eligible replacement). New test data: `[UJI] Rapat Pemulihan A` (set to Internal, cancelled) and `[UJI] Rapat Pemulihan B` (cancelled).
- Documents: `docs/testing/PRODUCTION_ROLE_TEST_MATRIX.md`, `docs/audit/SECURITY_REMEDIATION_2026-12.md`.
- Temporary `supabase-bridge` connection and stored login removed; bridge stopped. Docker Desktop left open.
- All changes remain uncommitted. No commit, push or deploy.

### 2026-12-05 (about 19:20 WIB) — Remaining Production features built; migration catalog (nothing applied, committed or deployed)

**Current state (read this; the summary at the top of this file is old).**
- SELESAI (code and automated tests): minute submit/review/revise/reject/amend with versions; action items (create, progress, evidence, verify, rework, reassign, cancel); notes without assignment; task and approval notifications and reminders; meeting numbers (Demo format); assignment history; absence notes. All workflow screens now read the database instead of sample data. Calendar department filter and archive participant filter (Demo and Production).
- MENUNGGU PERSETUJUAN: five new migrations, none applied, each to be approved separately: `20261201000000_minute_workflow`, `20261202000000_action_items`, `20261203000000_meeting_numbering`, `20261204000000_assignment_history`, `20261205000000_attendance_note`. Until applied, the features stay switched off on the preview.
- BELUM DIVERIFIKASI: none of the new features has run on Supabase or been used signed in.
- Tests: 722 passed (59 files); typecheck, lint, db:check pass; concurrency 72/72 (PostgreSQL 17, existing authority cases only — no new concurrency cases for tasks or approval); builds with Demo Mode off and on pass. Browser: eight roles on the preview (new pages degrade cleanly); Demo walkthrough of minute approval, task create/submit/verify and the new filters.
- Migrations: install guide `supabase/modules/INSTALL.md`, index `supabase/modules/MIGRATION_INDEX.md`. The 22 applied files are byte-identical to the start of the task. **The preview's CLI history table is empty: do not run `supabase db push` against it.**
- Database reads this task: `list_migrations`, `get_project_url`, and signed-in page reads with the test accounts. No writes.
- Not built: header global search (earlier owner deferral), FR-019 templates, FR-020, attachments, meeting-type/settings admin, supervisor structure, meeting deletion, security monitoring. See `docs/production/PRD_FEATURE_TRACKING.md`.
- Decisions for the owner: approve the five migrations (absence notes are readable by anyone who can view the meeting, N10); Demo behaviours now carried into Production although still open (past deadlines refused, single-step approval, task visibility rules); header search.
- Git: `main` at 9990a09, equal to origin; all work uncommitted, including earlier work; `.mcp.json` untracked and untouched.

### 2026-12-05 (about 21:00 WIB) — Migrations 23-27 applied and verified; features live; UI aligned with Demo

**Current state (this replaces the previous entry).**
- SELESAI: all five migrations applied to preview through the approval bridge, one at a time, each verified (function bodies equal the files, privileges, RLS, data unchanged). Approvals: 23 WD7PXM; 24 NEUHNG + Supabase E6GNAD; 25 VGFY4V; 26 HDDQEK; 27 T3CNCD + Supabase PQDJXS. Bridge connection and stored login removed; bridge stopped.
- Live with the eight test accounts: minute submit/revise/reject/approve/amend and versions; tasks, evidence, verification, rework, reassignment, cancellation, notes, deadline reminder and read state; meeting numbers (including two simultaneous creations); assignment history; absence notes; role refusals. API and app screens, with reload checks.
- UI: Production meeting detail uses Demo's cancel dialog and a full-width control panel; participants uses the Demo screen itself; meeting form has Demo's section cards; Users table no longer clips its action buttons; outdated notification footer fixed.
- Final: 722 tests, typecheck, lint, db:check, concurrency 72/72, builds with Demo Mode off and on, eight-role browser pass, Demo walkthrough (minute approval, task flow, participants save, meeting cancel).
- BELUM DIVERIFIKASI: overdue reminder live (test task due 2026-12-07 left open); Kepala Divisi acting on a meeting in its own division and confidential-meeting tasks under the new functions (automated tests only); password reset and invitation links.
- Test data left on preview: `[UJI]` meetings "Rapat Alur Notulen" (approved minute), "Rapat Peserta dan Tugas", "Rapat Bernomor A" (scheduled), "Bernomor B" and "Lewat Formulir" (cancelled), and their tasks and notes. Eight test accounts unchanged (Staff briefly given one extra assignment and restored).
- Remaining differences and PRD gaps: `docs/production/PRD_FEATURE_TRACKING.md`. Header global search still deferred.
- Git: `main` at 9990a09; all work uncommitted. No commit, push or deploy.

## 2026-12-05 (WIB) — Perbaikan 66 temuan audit dan celah PRD: SEDANG BERJALAN (CLI)

Belum selesai. Tidak ada commit, push, atau deploy.

**Database**
- Migrasi baru `20261206000000`–`20261210000000` (batas wewenang, aturan kehadiran, metadata audit dan masuk/keluar, paritas rapat, pelengkap PRD) sudah ditulis dan lolos uji PGlite, **belum diterapkan** ke preview.
- Migrasi 28 menunggu persetujuan pemilik lewat approval bridge; 29–32 menyusul satu per satu.
- Sampai diterapkan, di preview belum berfungsi: "Sampai Selesai", alasan kehadiran dari halaman rapat, rincian pembahasan per agenda (akan dibuang diam-diam oleh database lama), pengaturan Super Admin, metadata audit, pengelompokan peserta.

**Aplikasi (belum diverifikasi di peramban)**
Super Admin tanpa alur kerja; satu aturan kehadiran; cetak notulen berisi peserta dan tindak lanjut; pencarian pengguna; matriks izin; audit masuk/keluar dan saringan peran; Sampai Selesai, pemilih peserta per organisasi, ringkasan perubahan; penugasan di Akun; dialog umpan balik Produksi sama dengan Demo; saringan status rapat di Arsip; rincian per agenda; pengaturan jenis rapat, batas tinjauan, aturan selesai; laporan SLA; saringan unit pada tugas; saringan dan indikator dashboard; batas isian organisasi Demo.

**Pemeriksaan terakhir:** unit 457/457, `tsc`, `eslint`, `db:check`, uji DB terarah (25/25). Belum diulang: seluruh uji DB, konkurensi, build Demo ON/OFF, uji peramban delapan role.

**Sisa:** pencarian header lintas modul, indikator adopsi, detail keputusan, paginasi, runbook, daftar keputusan bisnis, tabel status 66 temuan, adendum PRD dan dokumen terkait.

## 2026-12-06 (WIB) — Perbaikan 66 temuan audit dan celah PRD: SELESAI sejauh yang terdefinisi (CLI)

Menggantikan entri "SEDANG BERJALAN" 2026-12-05. **Tidak ada commit, push, atau deploy.**

**Database pratinjau:** migrasi `20261206000000`–`20261210000000` diterapkan satu per satu lewat approval bridge dengan persetujuan pemilik (3GBQZA; FFQ2SD + konfirmasi 9U5957; FHNNES; C6PN3C; 5MVWSU) dan diverifikasi (isi fungsi cocok, hak akses, pemicu, data). Total 32 diterapkan; 27 yang lama tidak berubah. Satu perubahan data: 16 rapat lama diberi nomor. Bridge sudah dihentikan, login keluar, dan registrasi MCP lokalnya dihapus.

**Status per temuan dan daftar keputusan:** `docs/production/REMEDIATION_STATUS_2026-12-05.md`. Dokumen lain: `PRD_ADDENDUM_v1.1.md` (draf, PRD asli tidak diubah), `OPERATIONS_RUNBOOK.md` (belum pernah diuji coba), matriks role, pelacakan fitur, README modul.

**Pemeriksaan akhir:** 746 uji (61 berkas), `tsc`, `eslint`, `db:check`, konkurensi 76/76, build Demo OFF/ON, dua skrip penelusuran Demo, delapan akun uji di peramban (port 3000), pemeriksaan langsung RPC, lebar 390/768/1440 tanpa luapan, PDF notulen.

**Perubahan perilaku yang perlu diketahui pemilik:**
- Produksi memakai dialog umpan balik yang sama dengan Demo (uji lama yang mewajibkan toast diubah).
- Pencarian header lintas modul dibangun, menggantikan penundaan sebelumnya (mengikuti instruksi paritas).
- Laporan hanya untuk CEO, Direktur Unit, Manager, Kepala Divisi (PRD 13).

**Belum:** keputusan D1–D14; latihan backup/restore, UAT, deployment; email asli (undangan, reset); paginasi sisi server; proteksi kata sandi bocor di Supabase Auth masih mati (pengaturan dasbor, milik pemilik).

**Data uji tersisa di pratinjau:** jenis rapat "Uji Jenis" (nonaktif), rapat "[UJI] Rapat Sampai Selesai (diubah)" (dibatalkan), draf notulen berisi rincian pada "[UJI] Rapat Peserta dan Tugas", aturan penyelesaian unit uji (nilai bawaan). Batas tinjauan dikembalikan ke 2.

**Catatan alat:** salinan build harus dibuat lewat PowerShell `robocopy` lalu diverifikasi dengan `diff`; salinan dari Git Bash pernah gagal diam-diam.

## 2026-12-06 (WIB) — Commit dan push ke `origin/main` (CLI)

Pemilik mengizinkan commit dan push pekerjaan di atas ke GitHub; **tanpa deploy**, tanpa perubahan Supabase. Dikecualikan: `.mcp.json`, `.env*`, `.local/`, `.claude/`, keluaran build. Hash commit: lihat `git log`. Catatan "belum ada commit/push" pada entri sebelumnya berlaku saat entri itu ditulis.


## 2026-12-06 — Item 1–12 + F (CLI, belum di-commit)

Status: kode selesai dan lulus `vitest` (821/821), `tsc`, `eslint`, `db:check`. **Tidak ada commit/push/deploy.**

- Akses: peta rute tunggal (`lib/auth/route-access.ts`), guard di setiap halaman, proxy 403 → `/akses-ditolak`; isolasi lintas-unit tidak dapat direproduksi di DB/server/HTML (bukti di sesi); pertahanan berlapis ditambahkan.
- Pencarian: `SuggestSearch`/`GlobalSearch` seragam (mobile membuka panel, tidak langsung navigasi; hasil difilter per peran; arsip termasuk).
- Form rapat: validasi, fokus ke field pertama yang salah, pemetaan galat server, nilai dipertahankan.
- Cetak/PDF: kop Yuk Peduli, A4, nomor halaman, isian dicetak sebagai teks mengalir (`lib/print-mirror.ts`); perbaikan akhir: bingkai kartu tidak dicetak, opsi kosong dicetak "—", `beforeprint` ganda tidak lagi meninggalkan salinan. Halaman laporan (`buildPrintHtml`) belum memakai logo. Halaman 6 PDF uji panjang belum diperiksa visual ulang.
- Hapus jabatan: dialog konfirmasi; kontras "Belum Konfirmasi"; performa (baseline vs sesudah tercatat; sisa: biaya RLS select rapat, belum ada paginasi server).
- Audit: **Migrasi 20261211000000 (konteks klien) dan 20261212000000 (model aktor) BELUM DITERAPKAN ke preview** — butuh persetujuan lewat approval bridge (login browser + `APPROVE <kode>`). Setelah itu verifikasi md5/hak akses dan uji langsung.
- Notifikasi: label aksi per tipe/izin; alur sandi (undangan/reset) berakhir di login dengan pesan sukses.
- **Belum dikerjakan (butuh keputusan)**: 12B — toast realtime perubahan akun, penyimpanan pekerjaan belum selesai + lanjutkan setelah login, akses sementara (cakupan/durasi/persetujuan/kedaluwarsa).
- Belum dijalankan: build Demo ON/OFF final, verifikasi browser 8 peran untuk matriks notifikasi, laporan UI/UX (item 10), dokumen teknis lengkap.
- Fixture `[UJI-ISO]` sudah di-teardown; instance port 3124 dihentikan. Saran: tambahkan `.mcp.json` ke `.gitignore`.

**Lanjutan 2026-12-06:** ditambahkan `docs/production/ACCESS_SEARCH_PRINT_AUDIT_2026-12-06.md` dan `UIUX_RECOMMENDATIONS_2026-12-06.md`. Tetap belum ada commit/push/deploy; M33/M34 menunggu persetujuan bridge.

**Verifikasi tambahan 2026-12-06:** build produksi Demo OFF dan Demo ON (salinan terverifikasi hash) sukses; rute `/demo/*` ada pada build Demo ON. `npm run test:concurrency` TIDAK dapat dijalankan ulang karena Docker Desktop tidak aktif (terakhir lulus 76/76 pada kode sebelumnya); jalankan ulang setelah Docker menyala.

## 2026-12-06 (WIB) — Migrasi M33–M35 diterapkan; item 12B diimplementasikan (CLI, belum di-commit)

- **Diterapkan lewat approval bridge dan diverifikasi langsung di preview:** `20261211000000_audit_client_context`, `20261212000000_audit_actor_model`, `20261213000000_recoverable_work_and_account_notices` (35 migrasi total; `applied-preview.json` diperbarui). Masing-masing: md5 semua fungsi cocok dengan repositori, hak akses/RLS diperiksa, data lama tidak berubah (389 baris audit, 26 rapat, 10 profil).
- **Insiden proses M35:** pekerja pertama menunggu konfirmasi destruktif milik Supabase (karena `drop function`); saya salah mengiranya macet dan menghentikannya, sehingga tidak ada yang diterapkan. Kondisi basis data diperiksa read-only, dicatat lewat endpoint reconcile broker, lalu permintaan baru disetujui pemilik (persetujuan + konfirmasi Supabase terpisah). Sambungan bridge sudah dihentikan, MCP `supabase-bridge` di-logout dan dihapus.
- **12B:** `work_drafts` (draf server-side milik pengguna), `account_notices` (Realtime), `temp_access` (akses baca satu rapat, persetujuan Super Admin, kedaluwarsa, audit); perbaikan `admin_set_user_assignments` yang tidak memutus sesi. Kode: `src/lib/work-drafts/*`, `src/app/(dashboard)/work-drafts/actions.ts`, `src/components/work/*`, `meetings/new/resume-choice.tsx`, `users/access-requests/*`, perubahan `production-meeting-form.tsx` dan halaman new/edit. Detail dan batas: `docs/production/ACCESS_SEARCH_PRINT_AUDIT_2026-12-06.md` bagian 5.
- **Verifikasi:** `vitest` 834/834, `tsc`, `eslint`, `db:check` bersih; build Demo OFF dan ON sukses; uji peramban draf/akses; uji real-time (perubahan peran akun uji `staff` lalu dikembalikan persis ke `staff`, aktif) → dialog 0,8–1,2 detik. Uji langsung membuat beberapa baris `work_drafts` berstatus dibuang (isi kosong) dan baris audit "Ubah role" untuk akun uji tersebut.
- **Belum/terbatas:** `npm run test:concurrency` tidak dapat dijalankan (Docker tidak aktif); `source` audit (lokasi/perangkat) tetap null di lingkungan tanpa `SUPABASE_SECRET_KEY`; halaman PDF 6 laporan panjang belum diperiksa visual; item 10 sudah berupa laporan (`UIUX_RECOMMENDATIONS_2026-12-06.md`) tanpa desain ulang besar. Tidak ada commit/push/deploy.

## 2026-12-06 (WIB) — Tindak lanjut laporan: concurrency, kunci audit, notifikasi Super Admin, kedaluwarsa otomatis, cetak (CLI, belum di-commit)

- **M36 `20261214000000_access_request_alerts_and_auto_expiry` diterapkan** lewat approval bridge (persetujuan pemilik `CZTFUN`; tidak ada konfirmasi destruktif Supabase) dan diverifikasi langsung: md5 kedua fungsi cocok, hak akses (anon tidak, authenticated hanya `temp_access_pending`, service_role `yp_maintenance_sweep`), `temp_access` di publikasi Realtime, `pg_cron` 1.6.4 terpasang, job `yp-maintenance-sweep` aktif `* * * * *` dan run pertama `succeeded`. 36 migrasi tercatat di `applied-preview.json`. Bridge dihentikan, MCP `supabase-bridge` di-logout dan dihapus.
- **1. Concurrency:** Docker Desktop dinyalakan (terpasang tetapi tidak berjalan). `npm run test:concurrency`: **82/82 lulus** pada PostgreSQL 17 asli, termasuk 6 kasus baru G3 untuk akses sementara. (Container `supabase_*_yp-mms` yang berjalan milik pemilik; tidak disentuh.)
- **2. `SUPABASE_SECRET_KEY`:** dipakai server untuk membaca kunci HMAC (`audit_context_secret`, hanya service_role). Terverifikasi dengan konfigurasi `.env.local` proyek tanpa membaca berkas (server dev port 3125 dijalankan lalu dihentikan): login uji menghasilkan `source` bertanda tangan (device/OS/browser, lokasi "unknown" karena geolokasi hanya dipercaya bila `VERCEL=1`); API langsung dan header palsu menghasilkan `source = null`. Belum diverifikasi di Vercel (tidak ada akses): pastikan variabel terpasang di environment Production/Preview, lalu cek baris "Masuk" terbaru. Langkah rinci: `docs/production/ACCESS_SEARCH_PRINT_AUDIT_2026-12-06.md` §5c.
- **3. Tulis dengan akses sementara:** analisis diberikan ke pemilik; **keputusan belum diambil** (tidak ada kode untuk ini).
- **4. Notifikasi Super Admin real-time:** `AccessRequestAlert` + `AccessRequestWatcher` di layout; terverifikasi di peramban (banner ±3,8 dtk setelah permintaan, hilang setelah keputusan, pengguna lain melihat 0 permintaan).
- **5. Kedaluwarsa otomatis:** dijadwalkan pg_cron; akses berhenti tepat pada `expires_at`. Uji langsung end-to-end: permintaan → persetujuan → baca → cabut → akses berhenti. Satu hibah 1 jam sengaja dibiarkan kedaluwarsa alami (berakhir 2026-12-06T09:53:57Z); pengamat latar belakang mencatat kapan penjadwal menutup dan mengauditnya. **Hasilnya dicatat di entri berikutnya bila sudah selesai.** Data uji tersisa: rapat `[UJI-TA] akses sementara` (dibuat manajer, peserta staf dihapus), draf `meeting_edit` milik staf, dua baris `temp_access`.
- **6. Cetak:** akar masalah halaman 6 kosong ditemukan dan diperbaiki (aturan `break-inside: avoid` pada kotak berbingkai di kartu fleks); PDF panjang kini 9 halaman penuh (diverifikasi dengan merender ke gambar memakai PyMuPDF di venv scratchpad, bukan di proyek). Jalur cetak laporan kini memakai kop surat dan logo resmi; terverifikasi (A4 lanskap, logo, kepala tabel dan nomor halaman di 4 halaman).
- **Verifikasi akhir:** `vitest` 840/840, `tsc`, `eslint`, `db:check` bersih sebelum M36 diterapkan; build Demo OFF sukses pada kode akhir. Tidak ada commit/push/deploy.

## 2026-12-06 (WIB) — Keputusan item 3 dilaksanakan: penyerahan draf ke pengelola rapat (M37) (CLI, belum di-commit)

- Pemilik memilih **Manager hand-off**. **M37 `20261215000000_draft_handoff` diterapkan** lewat bridge (persetujuan `TQ6KMV`, tanpa konfirmasi destruktif) dan diverifikasi langsung: 8 fungsi cocok md5 dengan repositori, RLS aktif dengan satu kebijakan, `authenticated` hanya select, `anon` tidak ada akses, job cron tetap aktif. 37 migrasi di `applied-preview.json`. Bridge dihentikan, MCP di-logout dan dihapus.
- Rancangan dan alasan keamanan: `docs/production/ACCESS_SEARCH_PRINT_AUDIT_2026-12-06.md` §5d (tidak ada hak tulis baru; Super Admin tidak terlibat; aplikasi tidak menerapkan isi draf).
- Verifikasi: `vitest` 851/851, `tsc`, `eslint`, `db:check` bersih; `test:concurrency` 85/85 (3 kasus hand-off baru); uji peramban end-to-end di preview lulus (lihat §5d).
- Data uji tersisa di preview: rapat `[UJI-TA] akses sementara`, draf `meeting_edit` milik staf (aktif), dua baris `temp_access`, satu baris `draft_handoffs` berstatus diterima/ditarik; salinan draf pengelola sudah dibuang.
- Pengamat kedaluwarsa alami akses sementara masih berjalan (berakhir 09:53:57Z); hasilnya akan dicatat setelah selesai. Tidak ada commit/push/deploy.

## 2026-12-06 (WIB) — Kepatuhan PRD v1.0: implementasi (CLI, belum di-commit)

Pemilik meminta implementasi penuh sesuai audit `docs/audit/PRD_COMPLIANCE_AUDIT_2026-12-06.md`. **Tidak ada commit/push/deploy.**

- **Migrasi diterapkan lewat approval bridge (masing-masing disetujui pemilik, diverifikasi langsung di database, lalu bridge ditutup):** M38 `attachments` (RKYART kedaluwarsa tanpa efek karena balasan terlambat; EAMPEY diterapkan), M39 `indexed_search` (GA3SJ6 + konfirmasi Supabase QBGVD9), M40 `templates_and_prd_entities` (GPWZV6), M41 `scheduled_notifications` (QRZS3Y), M42 `system_health` (TE757H), M43 `scalable_visibility` (XC9P6C). Total 43 migrasi di `applied-preview.json`. Hash fungsi cocok untuk semuanya.
- **Temuan penting dari uji volume:** kebijakan RLS rapat tidak skalabel (40–90 dtk pada 10.000 rapat). Diperbaiki di M43 tanpa mengubah aturan akses (bukti kesetaraan: uji 624 pasangan + 88 perbandingan live 0 selisih). Sisa: kebijakan tugas/notifikasi.
- **Fitur:** lampiran notulen dan bukti tugas (bucket privat), arsip server terindeks dengan halaman, template notulen per jenis (+penyunting Super Admin), notifikasi terjadwal real-time, rentang tanggal dan "notulen lengkap" di dasbor, tab "Tugas unit", KPI adopsi, riwayat versi di cetak, kamus role (`/users/roles`), `/organization/health`, Recharts, Zod, React Hook Form (satu formulir), penghapusan fallback dummy (`/modul-belum-tersedia`), `.env.local.example`, `.mcp.json` di `.gitignore`, CI `.github/workflows/ci.yml`, judul halaman unik, sasaran sentuh, perbaikan kontras.
- **Hitungan akhir (≈164 baris):** FI 137, PI 15, NI 8, UV 4 (dari 107/35/17/5). Rincian: `docs/audit/PRD_COMPLIANCE_AUDIT_2026-12-06.md` bagian 0.
- **Verifikasi:** `vitest` 891/891, `tsc`, `eslint`, `db:check` bersih; build Demo ON dan OFF sukses; alur Demo lulus; pemindaian axe dan sapuan responsif (63 kombinasi) bersih dari luapan/label hilang; uji live lampiran (Storage nyata), notifikasi terjadwal real-time, health. Concurrency 85/85 setelah M43; axe-core: 0 pelanggaran pada build akhir (17 halaman x 2 lebar layar).
- **Terbuka/tidak bisa diselesaikan lewat kode:** keputusan §20.2, hosting/domain/Vercel, backup + uji pemulihan, e-mail/Calendar/WhatsApp/AI, tim/komite (PD-9), peran auditor (PD-13), waktu penegakan aturan 10.6 (PD-1; dipantau tidak dihalangi), commit/CI, verifikasi variabel Vercel (gunakan `/organization/health`). Batas lampiran (10 MB, jenis berkas) adalah asumsi.
- **Data uji tersisa di preview:** rapat `[UJI-LAMPIRAN]` dan `[UJI-TA]`, berkas `uji-*.txt` di bucket (dihapus lunak/terdaftar), tugas `[UJI-NOTIF]`, hibah akses sementara, beberapa draf/penyerahan. Server dev milik pemilik (port 3000) tidak disentuh.

## 2026-12-07 (WIB) — Keputusan pemilik A1–A5, B6–B11, item 17 (CLI, belum di-commit; M44–M46 BELUM diterapkan)

Push sebelumnya: `origin/main` = `f01df6c` (atas izin "push github dulu"). Pekerjaan di bawah ini belum di-commit dan belum di-push.

- **Migrasi baru, ditulis dan diuji, menunggu penerapan lewat approval bridge:** M44 `20261222000000_scalable_action_visibility` (07), M45 `20261223000000_prd_business_rules` (06: aturan §10 r6 saat persetujuan, Super Admin baca rapat yang dibagikan, penugasan Auditor + ekspor, `shareable_super_admins`), M46 `20261224000000_teams_committees` (02: tim/komite; pengetatan kebijakan katalog role). Kebijakan bridge `policies/m44.json`–`m46.json` dan prompt `db-worker/prompt-m44..46.txt` sudah dibuat. Snapshot visibilitas sebelum penerapan: `scratchpad/snap-before-m44.json`.
- **Aplikasi:** halaman `/shared-meetings` (Super Admin, hanya baca), Audit Log untuk Auditor (`requireAuditReader`, rute ekspor), panel Auditor di Pengguna, panel Tim di Organisasi, "Tambah dari tim" di form rapat, daftar berjendela (`window.ts`), Zod untuk rapat & tindak lanjut, integrasi (`src/lib/integrations/*`: .ics, Google Calendar, WhatsApp link, e-mail undangan, WhatsApp Cloud API, asisten AI `claude-opus-5-5`), perbaikan a11y (nama grafik, `aria-haspopup` dihapus). Paket baru: `@anthropic-ai/sdk`.
- **Uji:** unit 570/570; DB 347/347 + `rls-all-tables` (tabel ditemukan dari katalog); `tsc`, `eslint`, `db:check` bersih; build produksi (Demo OFF) sukses; axe 0 pelanggaran; sapuan keyboard 19 halaman bersih. Konkurensi (Docker, PostgreSQL 17): 85/85 lulus pada kode baru (migrasi M44–M46 termasuk).
- **Dokumen:** `docs/production/OWNER_DECISIONS_2026-12-07.md` (keputusan & cara kerja, penjelasan B9/B11/C12/C13/Fase 6), `docs/production/INTEGRATIONS_TEST_DRAFT.md` (draf uji pemilik), audit kepatuhan bagian 0b.
- **Belum:** penerapan M44–M46 (perlu login bridge oleh pemilik + APPROVE per migrasi), pembaruan `applied-preview.json` setelah penerapan, uji pembaca layar manual, domain/hosting/backup (klien). Tanpa commit/push/deploy.

## 2026-12-09 (WIB) — M44, M45, M46 diterapkan ke preview (CLI, belum di-commit)

- **M44** `scalable_action_visibility` (persetujuan `5NQ6YV`, 2026-12-07): 3 fungsi cocok md5; kebijakan baru aktif; snapshot 8 role 104 perbandingan, 0 selisih.
- **M45** `prd_business_rules`: permintaan pertama (`BBK5Y7` + konfirmasi Supabase `FVE7JZ`) **tidak terlaksana** — sesi CLI berakhir sebelum konfirmasi diteruskan dan konfirmasi kedaluwarsa. 2026-12-09 diperiksa langsung (0/5 fungsi, `audit_viewers` tidak ada, pemicu lama masih ada), dicatat lewat `supervisor reconcile`, lalu diterapkan ulang (`BYARY6` + konfirmasi Supabase `D5U5VQ`). Terverifikasi: 7 fungsi cocok md5, pemicu `meeting_minutes_follow_up_guard` aktif, `meeting_access_people_guard` dihapus, `audit_viewers` RLS dan tanpa akses anon, kebijakan Audit Log = Super Admin atau Auditor. Snapshot: satu selisih (notifikasi staf) dijelaskan oleh 2 notifikasi "terlambat" dari penjadwal pada 2026-12-07 09:00Z, sebelum M45.
- **M46** `teams_committees` (`ENMSGY` + konfirmasi Supabase `BBBJXX`): 2 fungsi cocok md5, `teams`/`team_members` RLS, tanpa tulis langsung, kebijakan katalog role kini mensyaratkan sesi sah. Snapshot 104 perbandingan, 0 selisih.
- `applied-preview.json` = 46 migrasi. Catatan: berkas M45 dan M46 berakhir baris CRLF; sidik jari dicatat setelah normalisasi LF sesuai konvensi uji (`ed083070…`, `5cf635ea…`); byte yang dijalankan sama dengan yang disetujui (SHA-256 mentah `2110372d…`, `76a9fb77…`).
- Bridge dihentikan, MCP `supabase-bridge` di-logout dan dihapus. Server lokal port 3124 dihentikan. Belum ada commit/push/deploy.

## 2026-12-09 (WIB) — Demo menyusul fitur baru; data uji preview dibiarkan (CLI, belum di-commit)

- Push sebelumnya: `origin/main` = `1d42bd8` (atas izin "push github dulu"; GitHub memberi peringatan aturan PR tetapi menerima push).
- **Item 11 dibatalkan pemilik:** data uji preview tidak dihapus — database dan Vercel saat ini untuk pengembangan; uji harian memakai hosting, domain, dan database klien.
- **Item 6 selesai (Demo = Produksi):** domain `canReadSharedMeeting`, `isAuditor`, `canReadAuditLog`; perintah `setAuditor`, `saveTeam`, `setTeamMembers`; `grantMeetingAccess` menerima Super Admin aktif. Halaman Demo `/demo/shared-meetings` (+ rincian), Audit Log untuk Auditor (`DemoAuditReaderOnly`), panel Auditor (Pengguna), panel Tim (Organisasi), "Tambah dari tim" di form rapat Demo. Tampilan rincian bersama `shared-meeting-view.tsx`; `AuditorPanel` kini menerima aksi lewat properti.
- **Uji:** unit 574/574 (baru: `demo-owner-decisions.test.ts`), kesesuaian visibilitas Demo–DB mencakup berbagi ke Super Admin, `tsc`/`eslint` bersih, build Demo ON sukses, uji peramban Demo 13/13 (scratchpad `ui2/demo-owner.mjs`).

## 2026-12-09 (WIB) — Fitur tersisa diselesaikan dan panduan uji (CLI, belum di-commit; M47 BELUM diterapkan)

- Push sebelumnya: `origin/main` = `c90ea0e`.
- Keputusan pemilik (rinci di `docs/production/OWNER_DECISIONS_2026-12-09.md`): editor peran = kamus (A); e-mail + WhatsApp untuk semua notifikasi; Google Calendar cukup .ics + tautan; form rapat & undangan ke React Hook Form + Zod.
- **M47** `20261225000000_notification_channels` (08): `notification_channels`, `set_my_notification_channels`, `notifications.dispatched_at`, `notification_outbox_claim` (service_role). Uji `tests/db/notification-channels.test.ts`. **Belum diterapkan** ke preview (menunggu bridge).
- Aplikasi: `src/lib/integrations/dispatch.ts` (+ `after()` di layout dan aksi), rute `/api/notifications/dispatch` (CRON_SECRET; publik di proxy), form **Saluran notifikasi** (Produksi + Demo), `invite-email.ts` dihapus. Form rapat & undangan memakai React Hook Form (`form-schema.ts`, `invite-form-schema.ts`); dua bug lama form rapat diperbaiki (konfirmasi hilang; alasan perubahan pada draf baru).
- Uji: unit 583/583, DB 349/349 (sebelum perbaikan form), `tsc`/`eslint` bersih; uji peramban form 10/10 di server dev pemilik (port 3000, tidak dihentikan). Data uji baru: 3 rapat `[UJI-RHF] Formulir baru` di database pengembangan.
- Dokumen baru: `docs/PANDUAN_UJI_ALUR_BISNIS.md`.

- **M47 ditunda (2026-12-09):** login bridge gagal berulang (Supabase menampilkan "OAuth authorization request already approved" dan tidak mengalihkan ke `localhost`, sehingga kode tidak diterima). Tidak ada perubahan database. Bridge dihentikan, MCP di-logout dan dihapus. Berkas `policies/m47.json` dan `db-worker/prompt-m47.txt` sudah siap; ulangi prosedur bridge (login lewat jendela Samaran/browser lain) lalu terapkan M47 dan catat di `applied-preview.json`. Sampai itu, aplikasi berjalan normal tanpa M47: bagian "Saluran notifikasi" tidak tampil dan e-mail/WhatsApp otomatis belum terkirim.

- **M47 DITERAPKAN (2026-12-09):** lewat bridge (login berhasil dengan jendela Samaran), persetujuan `APPROVE 4JNNFX` dari pemilik, sha256 `83e49f41…2d370842`. Terverifikasi: tabel `notification_channels` (RLS aktif, hanya kebijakan select-own, anon tidak punya akses), `notifications.dispatched_at`, `set_my_notification_channels` (authenticated), `notification_outbox_claim` (hanya service_role). Dicatat di `applied-preview.json` (47 entri) dan `migration-catalog.test.ts`. Bridge dihentikan, MCP di-logout dan dihapus.
- **Optimasi performa (2026-12-09):** keterangan loading kontekstual untuk navigasi dan semua Server Action (`navigation-progress.tsx`, `busy-label.ts`), `router.refresh()` ganda dihapus, pemeriksaan modul rapat diingat per proses, pembacaan detail rapat paralel, `staleTimes` (cache klien 30 dtk), bug template notulen untuk jenis rapat baru diperbaiki. **Menunggu M48 (belum ditulis):** `visible_people` kuadratik (0,7–1,5 dtk/panggilan) dan `can_manage_meeting` per rapat di halaman Peserta; proxy melakukan 2 panggilan DB per permintaan (profil + is_session_valid) dan belum diubah.

- **M48 dan M49 DITERAPKAN (2026-12-10):** lewat bridge, persetujuan `APPROVE S3HRMQ` (M48, sha256 `5d052456…706af3`) dan `APPROVE ZUQYT8` (M49, sha256 `b1b60414…7fe53`). M48: `can_manage_meetings` massal (halaman Peserta) dan `visible_people` ditulis ulang; M48 saja TIDAK mempercepat `visible_people` (diagnosis awal keliru). M49: konteks hak dihitung sekali (pola RLS) — inilah yang mempercepatnya (sekitar 0,75–1,1 dtk menjadi 0,16–0,6 dtk dari komputer pengembang, mayoritas sekitar 0,2 dtk). Daftar nama dan hak kelola identik dengan sebelum M48 untuk 8 akun uji. Katalog `applied-preview.json` 49 entri. **Belum dikerjakan:** `action_visible_people` memakai pola per baris yang sama (`can_view_action`, `can_view_meeting`); proxy masih 2 panggilan DB per permintaan.

- **M50 DITERAPKAN (2026-12-10):** penanggung jawab utama, izin akses lihat/edit, notifikasi pengajuan dan penyerahan. Percobaan pertama (`APPROVE U4HAX4`) GAGAL tanpa perubahan (55006: pemicu tertunda pada database berisi data); diperbaiki (pengisian data dipindah ke akhir, ada uji peningkatan `primary-manager-upgrade.test.ts`) lalu diterapkan dengan `APPROVE 9JG5D3` + konfirmasi Supabase `APPROVE EP35WR`, sha256 `b3073e78…329a1e44`. Verifikasi: 37 rapat masing-masing punya satu penanggung jawab utama; hak lihat, atur akses, dan notifikasi 8 akun uji tidak berubah; hak ubah berkurang sesuai aturan baru (Direktur -16, Manager -1). Katalog 50 entri.

- **M51 DITERAPKAN (2026-12-10):** pembatalan rapat hanya oleh penanggung jawab utama; Super Admin diberi tahu bila penanggung jawab utama dinonaktifkan atau tidak lagi berperan pengelola. Persetujuan `APPROVE 5DT2QH`, sha256 `72d42541…1d8cccd3`. Tidak ada rapat lama yang perlu diberitahukan saat diterapkan. Katalog 51 entri. Bersamaan: bug alasan perubahan setelah draf dipulihkan diperbaiki, toast simpan, utama di urutan atas, judul notifikasi sesuai isi, layar tunggu saat server lambat. **Batas:** pencabutan penempatan unit saja belum memicu notifikasi koordinasi.

- **M52 DITERAPKAN (2026-12-10):** koordinasi Super Admin untuk rapat tanpa penanggung jawab utama yang layak, dan daftar calon penanggung jawab yang hanya berisi yang layak. Persetujuan `APPROVE CXDH27` + konfirmasi Supabase `APPROVE KVW9NH`, sha256 `80cd2659…c1aa08e7`. Super Admin tetap tidak melihat rapat (0 rapat), non-SA ditolak (42501). Saat ini tidak ada rapat yang perlu dikoordinasikan, jadi alur pengalihan oleh SA baru teruji otomatis (belum di browser). Katalog 52 entri.

- **M53 DITERAPKAN (2026-12-10):** penanda penanggung jawab utama tidak aktif (batas awal 7 hari, tanpa menonaktifkan akun), halaman Koordinasi Rapat, pengganti menjadi utama, nama akun nonaktif. Persetujuan `APPROVE BXQN49` + konfirmasi Supabase `APPROVE 4G5UD8`, sha256 `d100de14…c34296b`. Terverifikasi: 10 akun aktif punya catatan aktivitas, tabel tertutup bagi klien, tugas terjadwal terakhir berhasil, halaman koordinasi tampil dengan data nyata (akun Rina nonaktif: 1 rapat). Verifikasi wajah DITUNDA (lihat `docs/production/FACE_VERIFICATION_OPTIONS.md`). Katalog 53 entri.

- **Pemeriksaan keamanan + M54 DITERAPKAN (2026-12-11):** lihat `docs/audit/SECURITY_CHECK_2026-12-11.md`. Lampiran: karantina `attachments-quarantine` + pemeriksaan isi semua jenis. Persetujuan `APPROVE 9PY756` + konfirmasi `APPROVE 9ABX52`, sha256 `26799687…c1f23a07`. Terverifikasi ujung-ke-ujung. **Sisa:** berkas yang diunggah tetapi tidak pernah diperiksa menumpuk di karantina (belum ada pembersih); bukan antivirus. Katalog 54 entri.

- **M55 DITERAPKAN (2026-12-11):** lampiran notulen hanya ditambah/dihapus notulis selama notulen dapat diisi (bukan pengelola); `can_manage_meeting` tidak lagi memberi hak berdasarkan jabatan (hanya penanggung jawab layak atau pemegang izin edit); Demo (`canManageMeeting`) disamakan. Persetujuan `APPROVE NT6P2G`, sha256 `0b01975d…5f631dc1`. Terverifikasi lewat definisi fungsi di database. Melihat rapat tetap menurut jabatan dan penugasan (tidak berubah).

- **Rancangan jabatan per node + Super Admin bertingkat (2026-12-11):** `docs/production/DESIGN_POSITIONS_PER_NODE_AND_SCOPED_ADMIN.md` (bagian 3.1-3.10, tahap A-H, keputusan terbuka #1-#12). Tahap A = M56.
- **M56 DITERAPKAN (2026-12-11, Tahap A):** `node_positions` (jabatan per node, terikat role), penugasan baru divalidasi (jabatan harus tersedia di node dan role cocok dengan role akun), fungsi `admin_save_node_position`, `admin_remove_node_position`, `admin_assignment_mismatches`. Persetujuan `APPROVE ADWWAD` + konfirmasi Supabase `APPROVE 77ZVGN`, sha256 `bcb827ae…a6b54ca3`. Terverifikasi: 79 baris, semua node punya jabatan, semua penugasan lama tercakup, 3 penugasan lama belum selaras (deni manager/CEO di Grup; alex1 notulis/Koordinator di Keuangan; Fajar Nugroho pimpinan_rapat/Koordinator di [UJI] Unit Pengujian) untuk dikoreksi pemilik. UI: kartu "Jabatan per Unit" di Organisasi, dropdown jabatan per node di Pengguna dan Undang, Demo setara.

- **M57 dan M58 DITERAPKAN (2026-12-11):** M57 (Tahap B1) role akun mengikuti jabatan: `derived_account_role`, pemicu `user_assignments_sync_role`, `admin_set_user_role` dibatasi (hanya Super Admin diberikan/dicabut), `admin_realign_account_roles`; migrasi TIDAK mengubah role akun yang sudah ada (akun lama diselaraskan lewat tombol di kartu Jabatan per Unit, setelah pemilik meninjau). M58 batas umur sesi 8 jam (`session_max_hours`, `admin_set_session_max_hours`, `is_session_valid` menolak sesi lebih tua). Persetujuan `APPROVE BM595J` (M57, sha256 `3ce6696b…5e74d214`) dan `APPROVE 78P9J9` (M58, sha256 `79f4108d…ee2b6c61`). B2 (cakupan per penugasan) belum dikerjakan; lihat rancangan bagian 3.2a.

- **M59 DITERAPKAN (2026-12-11, Tahap B2):** hak berbasis role memakai cakupan dari penugasan yang jabatannya memberi role itu (`user_assignment_roles`, `user_role_scope`, `my_role_scope`); dipakai `is_eligible_manager`, `can_create_meeting_at`, `can_view_meeting` + kebijakan `meetings_select`, `visible_people`, `my_scope_people`, `in_my_scope`. Persetujuan `APPROVE 86R5GM`, sha256 `48ec699f…c3e8c640`. Terverifikasi: 9 akun aktif non-Super Admin, cakupan Internal dan cakupan pengelola identik sebelum dan sesudah (0 berubah), karena akun yang belum selaras tetap memakai role akun sampai diselaraskan. Demo setara (`assignmentRoles`, `roleScope` di policy.ts).

- **M60 dan M61 DITERAPKAN (2026-12-11, Tahap C dan G):** M60 Super Admin bertingkat (`admin_scopes`, `org_nodes.admin_depth`, `is_super_admin()` = Super Admin Grup gagal-tertutup, `is_any_super_admin`, `my_admin_nodes`, `can_admin_node/user`, `admin_set_node_admin`, `admin_remove_node_admin`, `admin_set_unit_admin_depth`; fungsi pengelolaan pengguna/struktur/jabatan dibatasi cakupan) — persetujuan `APPROVE M5D94S` + konfirmasi Supabase `APPROVE A2TMKA`, sha256 `44b996aa…21111858`. M61 persetujuan CEO (`admin_approvals`, `admin_reauth`, `admin_request_approval`, `admin_decide_approval`, `approval_record_reauth` hanya service_role; pencabutan/nonaktif/hapus/ubah cakupan Super Admin wajib persetujuan) — `APPROVE R9H3BM` + `APPROVE 6VHZEX`, sha256 `52bc49b9…20085b26`. Terverifikasi: 2 Super Admin aktif keduanya Grup (0 cakupan), fungsi dan RLS terpasang, tiga fungsi gated, `approval_record_reauth` tertutup bagi klien. Aplikasi: halaman Persetujuan Admin (SUPABASE_SECRET_KEY wajib agar penyetujuan dengan kata sandi berfungsi di Produksi). Belum: audit log per unit, pemberitahuan peringatan global khusus Super Admin Grup, penyetuju per unit selain CEO.

- **M62, M63, M64 DITERAPKAN (2026-12-12):** M62 persetujuan untuk SEMUA perubahan hak akses oleh Super Admin, penyetuju menurut kewenangan (Direktur/Mudir unit untuk perubahan di unitnya; CEO atau wakil CEO untuk tingkat grup/Super Admin/Auditor/koordinasi rapat; Super Admin Grup lain bila tidak ada CEO atau wakil): `approval_descriptor`, `require_admin_approval(text, jsonb)`, `admin_request_approval(text, jsonb, text)`, `approval_delegates` (+ `admin_set_approval_delegate`, `approval_delegate_candidates`); 13 fungsi pelaksana digerbang. Aplikasi mengajukan permintaan otomatis saat YP403 (`lib/admin-rpc.ts`). `APPROVE S3U95W` + konfirmasi `APPROVE MJCAGK`, sha256 `75e18964…eea9e3ae`. M63 jabatan Notulis di default semua tingkat (`APPROVE 2R2H26`, `a11852af…968a493e`). M64 memulihkan baris master jabatan "Notulis" yang ternyata sudah tidak ada di database (terhapus lewat Master Jabatan) dan menawarkannya di 22 node, hak akses Staff (`APPROVE RX3EJU`, `9bd52045…36b2dab1`). "Kepala Divisi" juga tidak ada di master jabatan; belum dipulihkan. Pohon Hak Akses: Organisasi → Pohon Hak Akses (Produksi dan Demo).

- **M65 DITERAPKAN (2026-12-12, Tahap H):** perpindahan personel antar unit: `staff_transfers`, `transfer_open/nominate/source_decide/execute/cancel/list/candidates`, `can_act_for_node`, `scoped_admins_of`, `group_admin_ids`; empat tindakan persetujuan baru (`mutasi_butuh`, `mutasi_lepas`, `mutasi_eksekusi_induk`, `mutasi_eksekusi_tujuan`). Persetujuan `APPROVE CGNCEM`, sha256 `d8d5ae93…72eeb0ee`; tanpa konfirmasi tambahan Supabase. Terverifikasi: tabel RLS aktif, 10 fungsi, batasan tindakan memuat mutasi, pendeskripsi memuat mutasi, 0 baris. Halaman Mutasi Personel (Produksi dan Demo). **Akun uji skenario dibuat** lewat `scripts/dev/seed-transfer-scenario.mjs` (8 akun: Admin Unit A/B, Direktur A/B, Manager A1-A3, Staf Unit B; unit [UJI-H] Unit A, Departemen A1, Unit B); kata sandi hanya di `.local/TEST_ACCOUNTS.local.md`. Sisa rancangan: Tahap E (anak tidak mengakses data induk, cakupan rapat per node), Tahap F (minimal tiga pengguna induk), audit log per unit.

- **M66 DITERAPKAN (2026-12-12, Tahap E):** hak turun ke anak, tidak naik ke induk: rapat Umum menurut cakupan PENUGASAN (node penugasan dan turunannya), bukan seluruh unit; `meetings.scope_nodes` (node turunan yang disertakan rapat) + `meeting_set_scope_nodes` + pemicu validasi; `can_view_meeting_ctx`, `can_view_meeting`, kebijakan `meetings_select`, `visible_people` diganti. Persetujuan `APPROVE NVCQJ8`, sha256 `54015095…1f963a43`; tanpa konfirmasi tambahan. Terverifikasi: kolom, 2 fungsi, pemicu, fungsi konteks memakai scope_nodes dan tidak lagi per unit; semua 5 rapat Umum yang ada dimiliki departemen/divisi (dampak kecil: hanya departemen saudara yang tidak saling melihat lagi). UI: kartu "Cakupan rapat" di detail rapat (Produksi dan Demo). Keputusan yang dapat dikoreksi pemilik: departemen saudara tidak saling melihat rapat Umum. Belum: pilih cakupan di formulir pembuatan rapat, rapat tingkat grup, dropdown orang per node, Tahap F (minimal tiga pengguna induk), audit log per unit.

- **M67 DITERAPKAN (2026-12-12, Tahap F):** setiap rapat berstatus dijadwalkan wajib menyertakan minimal tiga pengguna aktif dari node induk langsung (kurang dari tiga: semuanya; tanpa pengguna: tanpa kewajiban). `parent_node_users`, `meeting_parent_quorum`, `meetings_parent_quorum_check` + dua pemicu kendala tertunda (rapat dan peserta). Persetujuan `APPROVE XJZCGD`, sha256 `be356e0b…990c9864`; tanpa konfirmasi tambahan. Terverifikasi: 3 fungsi, 2 pemicu. UI: pemberitahuan dan tombol "Tambahkan yang kurang" di formulir rapat (Produksi dan Demo). Panduan uji 1.4f. Sisa: pilih cakupan di formulir pembuatan rapat, rapat tingkat grup, dropdown orang per node, audit log per unit, Kepala Divisi master jabatan.

- **Cakupan rapat di formulir pembuatan (2026-12-12, tanpa migrasi baru):** formulir Produksi dan Demo menampilkan kotak "Cakupan rapat (opsional)" (departemen/divisi di bawah penyelenggara, berjenjang; hilang bila Rahasia; hanya saat membuat). Setelah rapat dibuat, cakupan disimpan lewat `saveMeetingScopeAction` (Produksi) / `setMeetingScopeNodes` (Demo); bila gagal, rapat tetap dibuat dan pengguna diberi tahu. Pembantu bersama `src/lib/scope-options.ts` (`scopeOptionsBelow`) dan `ScopeCheckboxList` dipakai juga oleh kartu cakupan di halaman rapat. `DirectoryUnit.sub` kini membawa `parentId`. Tes: `tests/unit/scope-options.test.ts`. Panduan uji 1.4e langkah 7. Catatan: formulir Produksi belum menampilkan pemberitahuan kekurangan pengguna induk (Tahap F); database menolak dengan pesan jelas.

- **Pemberitahuan pengguna induk di formulir Produksi (2026-12-12, tanpa migrasi baru):** formulir Produksi (buat dan ubah) kini menampilkan "Wajib menyertakan minimal N pengguna dari [induk]: sudah M" dengan tombol "Tambahkan yang kurang", memakai `parentQuorumFor` yang sama dengan Demo. `DirectoryUnit.parent` (grup induk unit) ditambahkan di `buildDirectory`; penempatan orang dari `assignable_people_nodes` sudah memuat pengguna di node grup (aktif, bukan Super Admin), sama dengan hitungan database. Tes di `tests/unit/meeting-data-database.test.ts`. Menggantikan catatan "belum menampilkan pemberitahuan" pada entri cakupan formulir.

- **Dropdown orang per node (2026-12-12, tanpa migrasi baru):** pilihan pimpinan, notulis, moderator, dan pemilik agenda (Produksi dan Demo) dikelompokkan per node organisasi memakai `<optgroup>`: node penyelenggara lebih dulu, lalu unit lain, lalu "Tanpa penempatan"; tiap orang sekali. Semua orang tetap dapat dipilih (lintas unit sah, keputusan #5). Komponen `src/components/meetings/person-options.tsx` (`PersonOptions`) memakai `groupAllPeopleByOrg`; tes `tests/unit/person-options.test.ts`. Daftar peserta sudah berkelompok sejak sebelumnya.

- **Audit log per unit (2026-12-12, M68 `20270115000000_audit_per_unit`, DITERAPKAN: `APPROVE E4YYF6`, sha256 `a0bfe065…166e60`; tanpa konfirmasi tambahan; terverifikasi kolom, 2 fungsi, pemicu, kebijakan memakai `audit_in_my_scope`):** kolom `audit_logs.scope_nodes` (node yang disentuh kejadian, diisi pemicu `audit_logs_scope` dari penugasan pelaku, penugasan akun sasaran, node pemilik rapat sasaran, node sasaran; dicatat saat kejadian), `audit_in_my_scope(uuid[])`, kebijakan `audit_logs_select_admin` kini juga membuka baris yang beririsan dengan `my_admin_nodes()` bagi Super Admin Unit; `admin_log_audit_export` terbuka bagi Super Admin Unit (baris tetap dibatasi kebijakan). Baris lama tidak diubah (hanya terlihat Super Admin Grup dan Auditor); kejadian tanpa pelaku/sasaran bernode (pengaturan global) hanya terlihat Super Admin Grup dan Auditor. UI: keterangan cakupan di halaman Audit Log (Produksi), Demo menyaring dengan `auditVisibleTo` dan menyimpan `scopeNodes` pada tiap entri. Tes: `tests/db/audit-per-unit.test.ts`, tambahan di `tests/unit/demo-scoped-admin.test.ts`; `tests/db/modules.test.ts` mengecualikan kolom `scope_nodes` dari sidik jari upgrade. Panduan uji 1.4h.

- **Peringatan global hanya ke Super Admin Grup (2026-12-12, M69 `20270116000000_global_alerts_group_admins`, DITERAPKAN: `APPROVE BP7NAR`, sha256 `205bcddd…e636ea`; tanpa konfirmasi tambahan; terverifikasi ketiga fungsi memakai `group_admin_ids()`):** `temp_access_notify`, `notify_primary_unavailable`, `notify_idle_primaries` kini mengirim lewat `group_admin_ids()` (super_admin tanpa cakupan), bukan ke semua akun super_admin; Super Admin Unit tidak lagi menerima peringatan yang tidak dapat ia tindaklanjuti. Pemberitahuan lama tidak diubah. Tes `tests/db/global-alerts.test.ts`; panduan uji 1.4i. Sisa: rapat tingkat grup, Kepala Divisi master jabatan, penyetuju per unit selain CEO (#12).

- **Rapat tingkat grup (2026-12-12, M70 `20270117000000_group_level_meetings`, DITERAPKAN: `APPROVE BKU298`, sha256 `63dcc766…77a0`; tanpa konfirmasi tambahan; terverifikasi kedua fungsi tidak lagi menolak grup):** `meetings_guard` tidak lagi menolak node grup; `can_create_meeting_at` memperbolehkan node grup (hak tetap pada role pengelola yang bertugas di grup; CEO tidak otomatis). UI Produksi: `MeetingDirectory.group` (diisi bila `can_create_meeting_at(grup)` benar) dan opsi "(tingkat grup)" di isian unit; kotak cakupan memakai seluruh pohon. Demo: `canCreateMeetingAt` menerima grup, prop `groupNode` pada formulir. Tes: `tests/db/group-level-meetings.test.ts`, `tests/unit/demo-group-meeting.test.ts`, tambahan di `meeting-data-database.test.ts`; `meetings-rls.test.ts` tidak lagi menolak grup di tingkat tabel. Panduan uji 1.4j. Sisa: Kepala Divisi master jabatan, penyetuju per unit selain CEO (#12).

- **Persetujuan untuk SEMUA tindakan Super Admin (2026-12-12, Tahap I, M71 `20270118000000_approval_all_admin_actions`, DITERAPKAN: `APPROVE 6HCDW3` + konfirmasi destruktif Supabase `APPROVE F7WZZT` (hanya DROP POLICY/CONSTRAINT), sha256 `972c1321…aa92`; terverifikasi 2 pemicu, 3 fungsi, 3 kebijakan lama hilang, fungsi pengaturan menuntut persetujuan, batasan memuat tindakan baru):** 11 jenis tindakan baru (`tambah_node`, `ubah_node`, `aktif_node`, `tambah_jabatan_master`, `ubah_jabatan_master`, `hapus_jabatan_master`, `ubah_pengaturan`, `simpan_jenis_rapat`, `simpan_tim`, `anggota_tim`, `ubah_profil_akun`): batasan `admin_approvals_action_check`, `action_label`, `approval_descriptor` diperluas; 10 fungsi admin_* menuntut persetujuan (pengaturan, jenis rapat, tim, `admin_update_user` dengan pengecualian akun baru <= 5 menit); pemicu `org_nodes_approval` dan `positions_approval` (invoker, hanya penulisan langsung oleh Super Admin: `current_user = 'authenticated'`, `pg_trigger_depth() = 1`) menggerbang tulis langsung ke org_nodes dan positions lewat `approval_gate_direct`; kebijakan tulis langsung `settings_update_admin`, `meeting_types_insert_admin`, `meeting_types_update_admin` dicabut. App: `writeGated` di `lib/admin-rpc.ts` (YP403 → permintaan otomatis), `organization/actions.ts`, `users/actions.ts`; label di `lib/admin-approval.ts`. Demo: `gate()` pada addOrgNode, renameOrgNode, setOrgNodeActive, setReviewSla, setCompletionRule, saveMeetingType, saveTeam, setTeamMembers, updateUserProfile + `describeApproval`. Tes: `tests/db/admin-all-actions.test.ts`, `tests/unit/demo-approval-all-actions.test.ts`; verify.sql modul 02, 04, 05 disesuaikan; `modules.test.ts` mengecualikan `settings_update_admin`. Gambar: `docs/diagram/POHON_STRUKTUR_DAN_PERSETUJUAN.svg/.png`. Juga: tombol "Mengerti" pemberitahuan akun di dasbor kini menghilangkan kartu seketika (`NoticeCard`), tidak menunggu server dan render ulang. Panduan uji 1.4k. Sisa: Kepala Divisi master jabatan, penyetuju per unit selain CEO (#12).

- **Master jabatan "Kepala Divisi" dipulihkan (2026-12-12, M72 `20270119000000_restore_kepala_divisi_position`, DITERAPKAN: `APPROVE TCVSK9`, sha256 `99c209f2…59ee`; tanpa konfirmasi tambahan; terverifikasi 1 baris master, 25 dari 25 node menawarkannya dengan hak akses kepala_divisi):** membuat ulang baris master bila tidak ada (terhapus lewat Master Jabatan sebelum dipakai; dev saat ini hanya punya CEO, Direktur, Koordinator, Manager, Mudir, Notulis, Rodox, Staff) lalu `seed_node_positions` untuk semua node (hak akses Kepala Divisi; di grup, unit, departemen, dan divisi). Idempoten; jabatan lain dan penugasan tidak disentuh. Tes `tests/db/restore-kepala-divisi.test.ts`. Catatan: jabatan uji "Rodox" masih ada di master (belum ditawarkan di node; hapus lewat Master Jabatan, kini butuh persetujuan CEO/wakil).

- **Penyetuju per unit (2026-12-12, keputusan #12, M73 `20270120000000_unit_approvers`, DITERAPKAN: `APPROVE ZRT98C`, sha256 `8100f7a5…1451`; tanpa konfirmasi tambahan; terverifikasi tabel dengan RLS, 7 fungsi, `admin_approver_eligible` memuat klausa wakil unit):** tabel `approval_unit_delegates`; fungsi `is_approval_chief`, `unit_approver_eligible`, `unit_approver_units`, `unit_approver_candidates`, `admin_set_unit_approver`, `unit_approver_nodes`, `is_unit_approver`; `admin_approver_eligible` ditambah klausa wakil unit (seluruh node terdampak di dalam unit wakil, bukan khusus CEO). Direktur/Mudir unit atau CEO/wakil menunjuk Direktur/Manager/Kepala Divisi di unit itu; berhenti otomatis bila nonaktif/role berubah/tidak lagi bertugas. App: kartu `UnitApproverSettings` di `persetujuan-admin` (`setUnitApproverAction`), `requireApprover` (guards), `APPROVAL_PAGE_ROLES` (route), `getFeatureAccess().unitApprover` + `granted` menu. Demo: `unitApprovers` pada DemoDb, `setUnitApprover`, `unitApproverOverview`, `canApproveFor`. Tes: `tests/db/unit-approvers.test.ts`, `tests/unit/demo-unit-approvers.test.ts`; `route-access.test.ts` disesuaikan. Panduan uji 1.4l; gambar diperbarui. Semua butir rancangan sudah selesai; sisa hanya uji manual di browser dan keputusan terbuka lain di dokumen rancangan.

- **Pohon struktur hidup + daftar pengguna per unit (2026-12-12, tanpa migrasi baru):** `lib/access-tree.ts` `layoutDiagram` (tata letak murni dari data organisasi, uji `tests/unit/access-tree-diagram.test.ts`); komponen `StructureDiagram` (tab Diagram pada Pohon Hak Akses, `components/settings/access-tree.tsx`); **tampilan awal Pengguna & Hak Akses** = `components/users/unit-tree-navigator.tsx` (+ `unit-tree-link.tsx` untuk Produksi, state untuk Demo), kartu `unit-overview.tsx` (Super Admin, Belum ditugaskan), logika `lib/users-overview.ts` (`buildUnitOverview`, `usersInScope`, `scopeTitle`; uji `users-overview.test.ts`, `unit-tree-navigator.test.ts`). Produksi: `/users?unit=<id|super-admin|belum-ditugaskan>` menyaring di server; `?q=` tetap lintas unit; Super Admin Unit dengan satu unit langsung dibuka. Demo: state `scope`. Panduan uji 1.4m.

- **Uji langsung di browser (2026-12-12, dev server lokal + Edge terhubung ke database dev, akun uji `.local/TEST_ACCOUNTS.local.md`):** terverifikasi (a) tampilan awal Pengguna & Hak Akses berupa pohon struktur hidup (25 node; pohon besar kini terbuka sampai unit, `defaultCollapsed`), klik unit membuka daftar hanya untuk unit itu (`?unit=`), Super Admin Unit langsung masuk ke unitnya; (b) tab Diagram di Pohon Hak Akses; (c) wakil penyetuju unit: Direktur Unit A menunjuk Manager A1, menu dan halaman Persetujuan Admin muncul bagi Manager A1 saja (Manager A2 mendapat \"Akses ditolak\"), pencabutan menghilangkan menu; (d) lingkaran persetujuan organisasi end-to-end: Super Admin mengganti nama [UJI-H] Departemen A1 -> permintaan otomatis -> disetujui Manager A1 dengan kata sandinya sendiri -> perubahan dapat diulang -> berhasil; diulang untuk mengembalikan nama (nama asli sudah dipulihkan); (e) audit log Super Admin Unit A: keterangan cakupan dan 14 kejadian (bukan seluruhnya); (f) formulir rapat Manager A1: pilihan cakupan berisi departemen di bawah unit, pemberitahuan pengguna induk (\"minimal 2 dari Yuk Peduli Grup\" untuk unit, \"minimal 1 dari [UJI-H] Unit A\" untuk departemen), dropdown pimpinan dikelompokkan per node. Temuan dan perbaikan: label header Super Admin Unit kini \"Super Admin Unit · <unit>\" (sebelumnya \"Super Admin Grup\"); bagian peran kosong disembunyikan pada daftar per unit; ukuran awal diagram tidak lagi mengecil sampai tak terbaca. Catatan: Edge yang dijalankan di latar menganggap tab `hidden` sehingga React tidak membuka batas streaming; pengemudi uji harus memanggil `Page.bringToFront` + `Emulation.setFocusEmulationEnabled`. Server dev Next mencetak argumen server action (termasuk kata sandi penyetuju) di terminal; hanya di mode dev. Belum diuji: rapat tingkat grup (tidak ada akun pengelola di grup), unduh CSV, notifikasi.

- **Filter penyelenggara di formulir rapat (2026-12-12, tanpa migrasi baru):** `MeetingDirectory.creatableNodes` diisi dari RPC `my_role_scope(['direktur_unit','manager','kepala_divisi'])` (cakupan yang sama dengan `can_create_meeting_at`); `organizerChoices` (lib/meeting-data/directory.ts) membatasi dropdown unit dan departemen/divisi pada node yang boleh dipakai, dan bila unit itu sendiri tidak boleh jadi penyelenggara pengguna wajib memilih departemen/divisi (otomatis terpilih bila hanya satu; \"Seluruh unit\" disembunyikan). Penyelenggara rapat yang sedang diubah selalu ikut. Tanpa data cakupan (fungsi belum ada) tidak ada penyaringan; basis data tetap menegakkan. Demo: prop `allowedNodeIds` dari `canCreateMeetingAt`. Terverifikasi di browser: Manager A1 hanya melihat [UJI-H] Unit A dan Departemen A1 (terpilih otomatis); Direktur Unit A melihat Unit A dengan \"Seluruh unit\" dan Departemen A1. Uji: `tests/unit/meeting-data-database.test.ts`.

- **Rapat tingkat grup diuji langsung di browser (2026-12-12):** akun uji baru `mgr_grup` (Manager Grup (uji), Manager di node GRUP; dibuat dengan `scripts/dev/seed-group-manager.mjs`, kata sandi hanya di `.local/TEST_ACCOUNTS.local.md`). Terverifikasi: formulir menawarkan \"Yuk Peduli Grup (tingkat grup)\"; kotak cakupan memuat seluruh unit dan departemen; tanpa pemberitahuan pengguna induk; rapat Umum \"[UJI] Rapat tingkat grup\" tersimpan dengan nomor `YP/GRP/UMUM/001/XII/2026`, node pemilik bertipe grup, cakupan [UJI-H] Unit A; Direktur Unit A (di node yang disertakan) dapat membuka rapat itu; Manager A1 (departemen DI BAWAH unit yang disertakan, tidak disertakan sendiri) dan Direktur Unit B mendapat \"Data tidak ditemukan\"; Manager Grup melihat kartu cakupan dengan Unit A tercentang; rapat dibatalkan lewat UI (status `dibatalkan`) sebagai pembersihan. Perbaikan kecil: pada rapat tingkat grup, orang yang bertugas di grup tampil PERTAMA di dropdown (\"Tingkat grup (pimpinan grup)\"), bukan di ujung daftar. Uji `tests/unit/org-selection-group-level.test.ts`.

- **Uji browser: unduh CSV audit dan notifikasi (2026-12-12):** CSV: Super Admin Unit A mengunduh 21 baris (sama dengan jumlah di halaman; tanpa kejadian Unit B), Super Admin Grup 991 baris, Manager mendapat 403 \"Anda tidak berwenang mengekspor audit log.\"; setiap ekspor tercatat (`Ekspor`, tanpa node sehingga hanya terlihat Super Admin Grup/Auditor). Notifikasi: wakil penyetuju menerima \"Anda ditunjuk...\", \"Ada permintaan persetujuan yang menunggu keputusan Anda...\" dan \"Penunjukan Anda ... dicabut\"; Super Admin Unit A tidak lagi menerima peringatan global (M69 terbukti). TEMUAN: (1) semua notifikasi persetujuan berjudul sama \"Pengajuan dan penyerahan\" -> kini punya judul sendiri (`lib/notifications.ts`, uji `notification-title.test.ts`); (2) BUG lama: notifikasi berjenis akses (entity_type `akses`: akses sementara, penyerahan draf, koordinasi rapat, persetujuan, wakil penyetuju) tidak pernah dapat ditandai dibaca karena `notifications_set_read` memeriksa `can_view_meeting(meeting_id)` yang salah untuk meeting_id kosong -> M74 `20270121000000_notifications_read_access_kind` (DITERAPKAN: `APPROVE VK5944`, sha256 `593e9639…32f6`; tanpa konfirmasi tambahan; terverifikasi fungsi memuat pengecualian entity_type akses); uji `tests/db/notifications.test.ts`. Catatan: tautan \"Lihat Pengajuan\" pada notifikasi persetujuan masih menuju Dasbor, bukan Persetujuan Admin.

- **Tautan notifikasi persetujuan + uji ulang tandai dibaca (2026-12-13, tanpa migrasi baru):** notifikasi persetujuan (permintaan menunggu, disetujui, ditolak, penunjukan wakil) kini membuka Persetujuan Admin (tombol \"Lihat Persetujuan\"), bukan Dasbor; pencabutan penunjukan dan notifikasi akses lain tetap ke Dasbor (`lib/notification-data/model.ts`, uji `tests/unit/approval-notification-target.test.ts`). Terverifikasi di browser setelah M74: \"Tandai semua dibaca\" mengosongkan 4 notifikasi Manager A1 dan 8 notifikasi Super Admin Grup; tautan dari notifikasi \"disetujui\" membuka Persetujuan Admin.

- **Delapan perbaikan dari pemilik (2026-12-13; M75 `20270122000000_invite_password_gate`, M76 `20270123000000_approval_rules_and_grants`, M77 `20270124000000_account_archive`; DITERAPKAN 2026-12-13 ke database dev: `APPROVE U8ATUN` (M75), `APPROVE A8VNKA` + konfirmasi `K2ACWX` (M76), `APPROVE XGBC6E` + konfirmasi `RDNSRJ` (M77); terverifikasi 3 tabel dengan RLS, 14 fungsi, anon tidak dapat memberi izin; gerbang sandi diuji pada layanan masuk nyata; kode di-push `db79957`):** (1) BUG KEAMANAN TERBUKTI: tautan undangan yang diklik membuka aplikasi tanpa kata sandi, karena GoTrue mengisi hash acak sementara sehingga `my_password_set()` benar. M75: tabel `account_password_pending` + pemicu pada auth.users, `is_session_valid()` menolak, proxy/layout mengarahkan ke halaman kata sandi; kirim ulang untuk akun yang sudah mengklik memakai email pembuatan kata sandi. (2) M76: perubahan akun CEO hanya disetujui CEO itu sendiri; akun belum pernah ditugaskan dapat dihapus/dinonaktifkan/dibetulkan tanpa persetujuan; undangan wajib persetujuan (`admin_authorize_invite`, tiket undangan); jalur darurat 24 jam bila tidak ada penyetuju sama sekali; izin di muka dari CEO (`admin_grants`: jenis, unit, turunan, sampai 90 hari; tidak mencakup urusan Super Admin, akun CEO, pengangkatan CEO); kartu izin di Persetujuan Admin; toast hasil keputusan. (3) M77: hapus akun = serah terima pekerjaan berjalan (`admin_ask_handover`), lalu arsip bila beriwayat (login dan email dicabut, nama tetap). Keputusan pemilik: darurat tunda 24 jam, arsipkan akun, urusan Super Admin di luar izin borongan. Mode Demo BELUM mengikuti aturan baru ini. Tes: `tests/db/invite-password-gate.test.ts`, `approval-rules.test.ts`, `proxy.test.ts`. Urutan pasang: commit/push lalu terapkan M75, M76, M77 lewat approval bridge (undangan gagal tertutup sampai M76 terpasang). Panduan uji 1.4n.

- **Uji browser M75–M77 di Vercel (2026-12-13, tanpa perubahan kode):** LULUS: kartu izin CEO (beri, tampil di Super Admin, cabut); nonaktifkan/aktifkan dalam unit berizin tanpa persetujuan, di luar unit tetap minta persetujuan; dialog hapus akun berpekerjaan ditolak dengan rincian + tombol serah terima; nonaktifkan akun CEO hanya dapat diputuskan CEO itu; undangan menunggu persetujuan (akun tidak dibuat, email tidak terkirim); kotak "Berhasil" saat menolak; tautan undangan tanpa sandi selalu dialihkan ke halaman kata sandi. BELUM diuji di browser: pengiriman undangan setelah disetujui (menghindari email ke alamat palsu), arsip akun sampai selesai, jalur darurat (tercakup tes otomatis). Jejak uji: 3 permintaan ditolak, 1 izin dicabut, 1 notifikasi serah terima ke akun uji Andi Saputra.

- **Sepuluh perbaikan dari pemilik (2026-12-13; M78 `20270125000000_ceo_approval_and_unit_proposals`, M79 `20270126000000_super_admin_exclusive_and_handover_links`; kode di-push `8b89a1d`; DITERAPKAN 2026-12-13 ke database dev: `APPROVE S5VMWZ` + konfirmasi `TZ393G` (M78), `APPROVE 9A2STE` + konfirmasi `AJZ734` (M79); terverifikasi 11 fungsi, 4 kolom, 2 pemicu, tanpa jabatan tersisa pada Super Admin (satu penugasan uji "Staff @ [UJI-H] Unit B" dilepas), anon tidak dapat mengusulkan):** (1,2,9) notifikasi berjudul dan bertombol langsung (`notifications.title/links`, satu tombol per tindakan, nama unit), halaman rincian `/persetujuan-admin/[id]`, daftar berkelompok dan disaring dengan keputusan massal; (3) panduan tiga langkah pada hapus akun + notifikasi serah terima bertombol; (4) sesi tautan undangan tanpa kata sandi diakhiri saat pindah halaman (tidak lagi terjebak), tombol batal; (5) cakupan Super Admin tertulis (label role kini "Super Admin", cakupan terpisah); (6) menjadi Super Admin melepas semua jabatan/penunjukan, ditolak bila masih ada pekerjaan berjalan; M79 juga MENGHAPUS penugasan akun Super Admin yang sudah ada; (7) "Posisi Anda" pada pohon; (8) panel pengaturan dapat diciutkan; (10) keputusan pemilik: pimpinan unit mengusulkan, CEO memilih, Super Admin melaksanakan (7 hari); Direktur/wakil unit TIDAK lagi memutuskan. Mode Demo belum mengikuti. Panduan uji 1.4o. Belum diuji di browser.

- **Uji browser M78–M79 di Vercel (2026-12-13):** LULUS: Direktur Unit A mengirim dua usulan sekaligus; notifikasi CEO berjudul nama unit dengan dua tombol; halaman rincian; setujui lewat rincian, tolak lewat centang di daftar; Super Admin Unit A melaksanakan; notifikasi balik ke pengusul; akun uji Manager A3 dinonaktifkan lalu dipulihkan lewat alur yang sama; cakupan Super Admin di daftar pengguna; "Posisi Anda" di pohon; panduan hapus akun berpekerjaan; panel pengaturan terciutkan. TEMUAN, sudah diperbaiki dan di-push: teks Pohon Hak Akses masih menyebut Direktur menyetujui; notifikasi lama tentang personel bertombol "Buka Mutasi Personel" (ditolak untuk CEO); "Posisi Anda" belum tampil di daftar pengguna Super Admin Unit. BELUM diuji di browser: undangan lewat usulan, hapus akun lewat usulan, jebakan kata sandi (tercakup tes otomatis).

- **Notifikasi sesuai hak, perbaikan bug, dan performa (2026-12-13; M80 `20270127000000_relevant_notifications`, M81 `20270128000000_proposal_delete_and_expiry`, M82 `20270129000000_visibility_performance`; kode di-push `727250c`; DITERAPKAN 2026-12-13 ke database dev: `APPROVE YWCAVN` + `5GFF2T` (M80), `XBJ3Z9` + `FEVYMB` (M81), `23HSN9` (M82)):** M80: notifikasi "menunggu tindakan" hanya tampil selama penerimanya masih dapat bertindak (kebijakan baris) dan menghapus sisa lama yang tidak relevan (temuan: 17 pada Direktur/Manager, ratusan "menunggu" basi). M81: usulan hapus di unit dengan Super Admin sendiri sebelumnya tidak dapat dilaksanakan siapa pun; permintaan lewat masa tampil "Kedaluwarsa". Aplikasi: nama undangan usulan dinormalkan dan divalidasi; galat YP409 tampil di halaman Organisasi; angka lonceng tidak lagi memuat daftar nama pada tiap halaman. M82: pemeriksaan penanggung jawab rapat (~0,3 dtk) dan nama pada tugas (~0,4 dtk) dihitung sekali per panggilan; tes membuktikan hasil identik. Terukur sesudahnya: penanggung jawab rapat 272–320 → 4–13 ms, nama pada tugas 335–430 → 64–119 ms, baca notifikasi 35–96 ms; notifikasi "menunggu" tidak relevan 0 (CEO 102 → 25). Belum diuji di browser.

- **Pengukuran dan percepatan halaman utama (2026-12-13; M83 `20270130000000_selectable_people_performance`; kode di-push `31f4d6d`; M83 DITERAPKAN 2026-12-13: `APPROVE ZQWZM8`; di database `action_people` sebagian Manager 1,5–1,8 dtk → ~20 ms, akun lain ~50 ms, hasil sama):** diukur di Vercel (22 halaman, 3 peran): halaman administrasi dan notifikasi 0,7–1,5 dtk, halaman alur rapat 1,5–1,9 dtk. Penyebab: `action_people()` (dimuat di tiap halaman alur rapat) 1,5–1,8 dtk di database untuk sebagian Manager; pembacaan data berurutan. Perbaikan: M83 hanya memeriksa rapat tempat pengguna tercatat (tes: hasil identik); pembacaan data dan pemeriksaan hak di layout dijalankan bersamaan; pustaka grafik dasbor dimuat setelah halaman tampil (grafik diverifikasi tampil pada build lokal). 1204 tes lulus, build berhasil. Waktu sesudahnya BELUM diukur di Vercel.

- **Ukur ulang setelah M83 (2026-12-13, Vercel, 5 kali per halaman, nilai tengah):** akun Manager yang diukur sebelumnya tidak terdampak M83, waktunya tetap (alur rapat 1,6–2,1 dtk; administrasi 1,0–1,5 dtk; selisih masih dalam naik-turun jaringan). Akun terdampak (Manager A1): dasbor 1,1 dtk, rapat 1,2 dtk (tidak ada angka browser sebelumnya; di database `action_people` 1,5 dtk → 20 ms; akun ini belum punya data rapat). Sisa waktu: balasan pertama 0,4–0,9 dtk, lalu pemuatan seluruh data alur kerja; di database, saat kueri berjalan bersamaan, `action_visible_people` ~0,3 dtk paling lambat. Langkah berikutnya yang masuk akal: tiap halaman alur rapat hanya memuat data yang dipakainya (perubahan lebih besar).

- **Data per halaman (2026-12-13, tanpa migrasi; di-push `4a36387`):** `loadWorkflowData(need)` hanya membaca bagian yang dipakai layar (daftar rapat dan kalender: tanpa sumber data alur kerja; notulen: +notulen; persetujuan notulen: +nama; dasbor: +tugas; keputusan: +daftar pilihan; tindak lanjut: tanpa notulen); pembacaan dimulai bersamaan dengan pembacaan halaman (`prefetchWorkflowData`). Halaman rincian, laporan, dan pencarian tetap memuat semuanya. 725 tes unit dan build lulus; isi 21 halaman (3 akun) pada build lokal sama persis dengan situs sebelumnya. Angka "sebelum" di Vercel (5 kali, nilai tengah sampai isi tampil) 1,4–2,3 dtk, disimpan di scratchpad `uat/c/before.json`; "sesudah" menunggu push.

- **Hasil ukur data per halaman (2026-12-13, Vercel, 21 halaman, 3 akun, 5 kali, nilai tengah sampai isi tampil):** rata-rata 1,73 → 1,74 dtk: TIDAK ADA percepatan yang terukur secara keseluruhan. Rapat (1,83 → 1,59) dan Kalender (1,69 → 1,44) sedikit lebih cepat; halaman lain dalam naik-turun pengukuran (kode yang sama berayun sampai ~1 dtk antar putaran; putaran pertama sesudah deploy jauh lebih lambat karena server dingin). Isi semua halaman sama. Kesimpulan: sisa waktu bukan lagi terutama jumlah data yang diminta; lanjutkan hanya dengan pengukuran waktu di sisi server, atau saat data nyata sudah ada.

- **Tombol, kontras, hierarki teks, dan dasbor (2026-12-13, tanpa migrasi; KODE LOKAL, belum di-commit):** tombol tindakan yang masih polos diberi gaya baku (`btn-*`: bahaya merah, tambah hijau, dst.); kontras diukur di peramban pada 66 tampilan (gelap dan terang): 238 temuan → 24, sisanya tanda +/− di lingkaran putih (diukur terhadap latar halaman) dan ikon peringatan pada node nonaktif; blok "Hierarki teks" di `globals.css`; Dasbor disusun ulang bergaya TailAdmin (kartu angka berikon, panel 12 kolom, bilah kemajuan, daftar 5 teratas lewat `components/ui/short-list.tsx`, teks dipotong dua baris); daftar "pekerjaan belum selesai" 3 teratas; teks kotak pilihan ditengahkan. 725 tes unit, lint, build lulus; diperiksa pada build lokal (termasuk lebar ponsel).

- **Uji di Vercel dan perbaikan ikon tombol (2026-12-13):** di situs: kontras teks sama dengan build lokal (24 temuan sisa), "Lihat semua" dasbor berfungsi, teks pilihan di tengah. TEMUAN: warna teks lama menimpa warna tombol baku pada 27 tombol (ikon halaman Organisasi nyaris tak terlihat di mode terang, kontras 1,0–2,9); diperbaiki sekali di `globals.css` (kelas tombol digandakan tiga kali). Sesudahnya semua tombol baku lolos di build lokal. Di-push.

- **Kerangka aplikasi, tahap 1 dari gabungan TailAdmin / next-shadcn (2026-12-14, tanpa migrasi; di-push):** menu samping setinggi layar dengan logo, bisa diciutkan jadi ikon (3,5rem) dan diingat lewat cookie; header hanya menutupi area isi; lebar isi maksimum 96rem. Menu dan hak akses tidak berubah. 725 tes unit dan build lulus; tangkapan layar di `.local/tangkapan-kerangka/`. Tahap berikut (belum dikerjakan): tabel halaman Pengguna bergaya data table, lalu merapikan dasbor.

- **Tahap 2, tabel Pengguna bergaya data table (2026-12-14, tanpa migrasi; di-push):** urut per nama/peran/terakhir masuk, halaman 10/25/50, pilih kolom, saklar "Kelompokkan per peran" (akordeon lama), hapus saringan, inisial pengguna, aksi satu baris; logika murni di `src/lib/data-table.ts` (uji `tests/unit/data-table.test.ts`); tanpa pustaka baru. 728 tes unit, lint, build lulus; urut, halaman, kolom, kelompok, form ubah, dan panduan hapus dicoba di build lokal. Tangkapan layar `.local/tangkapan-tabel/`.

- **Tahap 3, merapikan dasbor (2026-12-14, tanpa migrasi; di-push):** judul dan saringan sebaris, pemberitahuan di bawah judul (hanya terbaru + "Lihat semua"), kartu angka sejajar, grafik utama lebih tinggi, daftar dua kolom tanpa celah, keterangan PRD dan catatan kaki usang ("akan diterapkan lewat RLS") diganti. 728 tes unit, lint, build lulus. Tangkapan layar `.local/tangkapan-dasbor/`.

- **Grafik dan popup notifikasi (2026-12-14, tanpa migrasi; di-push bersama tahap 3 dasbor):** Tren Rapat jadi grafik garis; Rapat per Unit jadi donat dengan legenda berangka (maksimal 5 unit + "Lainnya", warna tetap per unit; warna lolos validator di kedua tema); lonceng header membuka popup 8 notifikasi terbaru, rincian dibuka di tempat dengan tombol tujuan, "Lihat semua notifikasi" menuju halaman (Mode Demo tetap langsung ke halaman). 728 tes unit, lint, build lulus; dicoba di build lokal termasuk ponsel. Tangkapan layar `.local/tangkapan-grafik-notif/`.

- **Tren Rapat dua garis (2026-12-14, tanpa migrasi; di-push):** "Selesai" dan "Dibatalkan" per bulan (dijadwalkan/berlangsung belum dihitung), legenda berjumlah, garis dibatalkan putus-putus. 728 tes unit, lint, build lulus; dicek di build lokal terang dan gelap.

- **Teks tanpa "PRD" (2026-12-14, tanpa migrasi; di-push bersama grafik dua garis):** penyebutan PRD dihapus dari teks layar (tindak lanjut, keputusan, notifikasi, matriks hak akses termasuk baris "Dasar:", Mode Demo); komentar kode tetap. Uji penjaga `tests/unit/no-internal-document-names.test.ts`. 729 tes unit, lint, build lulus.

- **Contoh pohon akses dengan peran, "Peta peran" (2026-12-14, tanpa migrasi; di-push):** tab baru di Organisasi > pohon akses (Produksi, tampil pertama; Diagram dan Daftar tetap ada; Mode Demo tidak berubah). `src/components/settings/role-tree.tsx`: tiap kotak memuat orang dan peran berwarna, sorot per peran, cari unit, buka/ringkas cabang, peta mini. Pustaka baru `@xyflow/react` dan `@dagrejs/dagre` (MIT). Cakupan mengikuti hak akses (Super Admin Unit hanya melihat unitnya). 729 tes unit, lint, build lulus; dicoba di build lokal terang, gelap, ponsel. Tangkapan layar `.local/tangkapan-pohon/`.

- **Keamanan masuk, audit paket, dan rapikan tampilan (2026-12-14; di-push; M84 dan M85 SUDAH DITERAPKAN 2026-12-14 dengan persetujuan pemilik, terverifikasi; bridge ditutup):** login Google (tombol muncul hanya bila `NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED=true`), verifikasi 2 langkah TOTP, daftar perangkat di Akun Saya, atur ulang 2 langkah oleh Super Admin Grup. TEMUAN: pendaftaran umum Supabase masih terbuka (`disable_signup: false`), sementara akun baru otomatis berprofil staff aktif; belum ada akun daftar sendiri (dicek hanya-baca). Sudah dimatikan pemilik (diverifikasi `disable_signup: true`); M84 juga menutupnya di database. Penyedia Google aktif (status Testing) dan flag Vercel terpasang. Paket: 0 temuan malware (OSV), tanda tangan registry terverifikasi, `vitest` dinaikkan ke 4.1.12 (npm audit 0), `.npmrc` `min-release-age=7`. Galat hidrasi header di ponsel diperbaiki; kartu dibuat putih (gaya TailAdmin); teks keputusan panjang dipotong. 1214 tes lulus + 1 hitungan katalog diperbaiki dan diulang; 730 tes unit, lint, build lulus; 26 halaman x desktop/ponsel tanpa galat konsol; kontras 66 tampilan sisa 12 temuan kecil. Login Google, 2 langkah, dan daftar perangkat BELUM diuji di peramban (menunggu konfigurasi dan migrasi). Panduan: `docs/PANDUAN_LOGIN_KEAMANAN.md`.

- **Uji di situs dan perbaikan kartu 2 langkah (2026-12-14; di-push):** dengan akun uji Staff di Vercel: pasang authenticator, masuk ulang diminta kode, halaman lain tertutup sebelum kode, kode salah ditolak, daftar perangkat dan "Keluarkan" berjalan, verifikasi dimatikan lagi (tidak ada faktor tersisa). Bug: sesudah dimatikan, kartu menampilkan formulir QR dan pesan lama; diperbaiki di `security-cards.tsx` (juga tata letak label kode), diverifikasi di build lokal. Login Google sampai selesai BELUM dicoba (butuh akun Google pemilik). Verifikasi 2 langkah tidak diuji untuk alur ganti/reset kata sandi.

- **Tampilan ponsel, animasi tombol, Bantuan, dan detail perangkat (2026-12-14; di-push; tanpa migrasi):** ponsel memakai navigasi bawah 5 tombol (tombol Akun paling kanan memuat menu lain, tema, keluar); menu samping dan menu akun header disembunyikan di ponsel (Mode Demo tidak berubah). Tombol beranimasi sesuai jenis aksi saat menunggu server (`lib/busy-label.actionKind`, `globals.css`). Halaman `/bantuan`: panduan per peran (`src/lib/help/guide.ts`, perbarui bila fitur berubah) dan asisten "Tanya cara pakai" (Groq; mati sampai `HELP_ASSISTANT_ENABLED=true` dan `GROQ_API_KEY` diisi pemilik; BELUM diuji dengan kunci asli). Perangkat: Windows 10/11 dan model Android lewat Accept-CH (hanya untuk masuk berikutnya). 734 tes unit, lint, build lulus; dicoba di build lokal ukuran ponsel untuk Manager, CEO, Super Admin.

- **Toast Sonner (2026-12-14; di-push):** jendela umpan balik di tengah layar diganti toast `sonner@2.0.8` (MIT; 0 temuan OSV) di Produksi dan Demo; berhasil hilang 6 detik, gagal/menunggu persetujuan tetap sampai ditutup. Dua tes yang mengunci perilaku lama disesuaikan. Jawaban asisten bantuan kini tanpa tanda `**`. 734 tes unit, lint, build lulus; tampilan toast BELUM dilihat di peramban. Asisten "Tanya cara pakai" sudah diuji di situs (menjawab benar; di luar panduan menjawab belum tahu).

- **Pohon React Flow, loading, dan notifikasi selesai (2026-12-14; di-push; tanpa migrasi):** pohon di Pengguna & Hak Akses kini React Flow; tab Diagram dilebur ke Peta peran (tanda peringatan dan jalur persetujuan dipertahankan), Daftar tetap. Garis pindah halaman memakai `@bprogress/core`; layar tunggu memakai `ldrs` dengan penjelasan per halaman (`src/lib/loading-text.ts`). Notifikasi yang pekerjaannya sudah selesai memberi penjelasan dan mengarah ke tujuan atau daftarnya (`src/lib/notification-done.ts`). Paket: audit 0, tanda tangan registry terverifikasi, OSV 0; isi `ldrs`, `sonner`, `@bprogress/core` diperiksa (tanpa skrip pasang, paket turunan, atau panggilan jaringan). Dicoba di build lokal.

- **Peserta rapat, pilih orang, filter unit, dan pengajuan rapat lintas unit (2026-12-14; di-push; M86 SUDAH DITERAPKAN 2026-12-14 dengan persetujuan pemilik, terverifikasi; bridge ditutup):** form rapat memisahkan "Wajib diundang dari <atasan>" dari "Peserta lain"; pilihan orang dibatasi unit penyelenggara ke bawah (juga di Manajemen Peserta); pimpinan/notulis/moderator/pemilik agenda memakai kotak pilih yang bisa dicari (Base UI). Kartu angka halaman Rapat mengikuti filter unit saja. Halaman `/pengajuan-rapat`: pengelola unit mengajukan, tingkat grup menjadwalkan atau menolak (migrasi `20270203000000_meeting_requests`, M86). Pembatasan peserta baru di tampilan, BELUM ditegakkan database. 757 tes (unit, pengajuan, katalog, modul), lint, build lulus. Draf rapat uji milik akun Manager masih tersimpan.

- **PWA, tampilan tablet, dan lingkup peserta di database (2026-12-14; di-push; M87 SUDAH DITERAPKAN 2026-12-14 dengan persetujuan pemilik, terverifikasi; bridge ditutup):** manifest dan ikon bertuliskan YP-MMS (tanpa service worker); di bawah 1024 px memakai navigasi bawah, di bawah 1280 px tabel menjadi kartu berlabel (`responsive-tables.tsx`); M87 `20270204000000_participant_scope` menolak peserta BARU di luar unit penyelenggara (peserta lama dibiarkan). Dicek di 820x1180 dan 1180x820 pada build lokal; pemasangan di perangkat asli belum dicoba.

- **Meneruskan pengajuan rapat (2026-12-15; di-push; M88 SUDAH DITERAPKAN 2026-12-15 dengan persetujuan pemilik (termasuk konfirmasi Supabase), terverifikasi; bridge ditutup):** CEO mendapat tombol "Teruskan ke pembuat rapat" (catatan opsional) selain "Tolak"; pembuat rapat tingkat grup dan pengaju diberi tahu; pengajuan tetap menunggu sampai dijadwalkan atau ditolak. Migrasi `20270205000000_meeting_request_forward`.

- **Sapaan, kartu "Hari Ini", ringkasan pagi, dan Dasbor Admin (2026-12-15; BELUM di-commit; M89 BELUM diterapkan):** sapaan sesuai jam perangkat dan akun baru; kartu "Hari Ini" di Dasbor; migrasi `20270206000000_morning_digest` (notifikasi ringkasan 07.00 WIB, hanya jumlah). Halaman `/dasbor-admin` menjadi halaman awal Super Admin: hal yang menunggu, jumlah akun, login gagal 24 jam, unit dengan hak akses belum lengkap, aktivitas administrasi; tanpa isi rapat. Tombol Mode Demo tidak lagi menutupi tombol Akun di ponsel. Tes unit, ringkasan pagi, modul, dan katalog lulus; lint dan build lulus; dicek di build lokal (Super Admin, Manager, Staff; desktop dan ponsel). Super Admin Unit belum dicoba di peramban.

- **Panduan environment (2026-12-15; di-push):** `docs/PANDUAN_ENVIRONMENT.md` (status setelan Vercel Production, cara isi di Vercel dan lokal). Baris `GROQ_API_KEY` ganda di `.env.local.example` dihapus. Catatan: WhatsApp otomatis mengirim teks biasa (perlu templat Meta sebelum diaktifkan). Commit `1019126` (sapaan, Hari Ini, Dasbor Admin) sudah di-push; M89 BELUM diterapkan.

- **M89 ringkasan pagi (2026-12-15):** SUDAH DITERAPKAN dengan persetujuan pemilik, terverifikasi (fungsi tertutup bagi klien, cron 07.00 WIB aktif); bridge ditutup.

- **Database kosong (2026-12-15; belum di-commit):** `docs/PANDUAN_DATABASE_BARU.md`, skrip `npm run db:first-admin -- <berkas-env>` (dua Super Admin awal, karena sebelum ada CEO persetujuan butuh Super Admin Grup lain), perbaikan `db:apply` di Windows. Teruji di database uji kosong (`tests/db/first-admin.test.ts`) dan skrip terhadap server tiruan; BELUM dicoba di proyek Supabase baru sungguhan; `psql` belum terpasang di komputer pemilik. Catatan M89 (applied-preview, hitungan 89) juga belum di-commit.

- **Pemasangan awal wajib (2026-12-15; belum di-commit, M90 BELUM diterapkan):** migrasi `20270207000000_initial_setup` (tabel `system_setup` tertutup bagi klien; `initial_setup_state`/`initial_setup_appoint_ceo`, hanya Super Admin Grup tunggal, sekali, permanen) dan halaman `/pemasangan-awal`. `db:first-admin` kini membuat SATU Super Admin dan menolak bila sudah ada akun (menggantikan rencana dua admin). Halaman belum dilihat di peramban (butuh proyek Supabase kosong).

- **Panduan presentasi klien (2026-12-15; belum di-commit):** `docs/PANDUAN_PRESENTASI_KLIEN.md`, disusun dari PRD v1.0 asli (di luar repo, folder Downloads pemilik). Tes M90: 761 lulus + 1 daftar pengecualian diperbaiki, modul 11/11, build lulus. Data uji di database masih berjudul asal-asalan; bersihkan sebelum presentasi.

- **Panduan geladi bersih (2026-12-15; belum di-commit):** `docs/PANDUAN_GELADI_BERSIH.md` (proyek Supabase baru + Vercel Production, dengan cara kembali). `db:apply` kini memaksa UTF-8; jalur psql ke Supabase sungguhan belum pernah diuji.

- **Bug pencarian global (2026-12-15; di-push):** Enter tanpa kecocokan tidak lagi melempar ke halaman Notulen; tetap di halaman dengan pesan "Tidak ada hasil". Label pencarian menjadi "Cari rapat, notulen, tugas". 747 tes unit, lint, build lulus; dicek di build lokal desktop dan ponsel.

- **Aturan baru rapat (2026-12-15; di-push; M91 dan M92 BELUM diterapkan, M90 juga belum):** (1) M91 `20270208000000_all_levels_above_know`: rapat wajib menyertakan minimal 3 (atau semua yang ada) pengguna dari SETIAP tingkat di atas penyelenggara sampai grup, dipilih pembuat rapat; CEO dan Super Admin tidak dihitung; fungsi `meeting_ceo_ids` untuk formulir; peserta dari semua tingkat atas diizinkan (M87 diperluas). (2) M92 `20270209000000_ceo_sees_all_meetings`: CEO otomatis melihat SEMUA rapat termasuk Rahasia (keputusan pemilik; menggantikan PRD 5.1; perlu dikonfirmasi klien, PRD 20.2 no.1); hak mengubah tidak berubah. (3) UI: saringan Unit > Departemen/Divisi bersama (`UnitDepartmentFilter`) di Persetujuan, Notulen, Keputusan, Rapat, Tindak Lanjut; pilihan cakupan `Seluruh ... dan semua turunannya` dengan centang berjenjang. Tes unit/modul 772 lulus, 5 berkas tes database disesuaikan (74 lulus), build lulus; dicek di browser (CEO dan Manager). Aturan DB baru belum dicoba di database nyata.

- **M90, M91, M92 DITERAPKAN (2026-12-15 sore, dengan persetujuan pemilik per migrasi, terverifikasi; bridge ditutup):** halaman Angkat CEO terkunci (tanda selesai sudah ada), kuorum semua tingkat di atas rapat, dan CEO melihat semua rapat termasuk Rahasia kini aktif di database `lilwtmuciqsaftoysama`. Rapat lama tidak diperiksa ulang. Geladi bersih di proyek baru dijadwalkan besok.

- **Penanggung jawab rapat terlihat (2026-12-15; belum di-commit, M93 BELUM diterapkan):** migrasi `20270210000000_meeting_responsible_names` (`meeting_responsible_names`, hanya nama, bagi yang boleh melihat rapat), baris "Penanggung jawab rapat" di rincian rapat (produksi dan Mode Demo). Tes baru `tests/db/meeting-responsible-names.test.ts`. Sebelum M93 diterapkan barisnya tidak tampil di produksi.

- **M93 DITERAPKAN (2026-12-15 sore, dengan persetujuan pemilik, terverifikasi; bridge ditutup):** `meeting_responsible_names` aktif; baris "Penanggung jawab rapat" muncul di rincian rapat produksi.

- **Pelaku pengajuan rapat, tombol Undang, info Rapat Dibagikan (2026-12-15; belum di-commit sampai dicatat; M94 BELUM diterapkan):** migrasi `20270211000000_request_actor_names` (daftar pengajuan memuat `decider_name`/`decided_at`; notifikasi menyebut siapa yang menolak, menjadwalkan, meneruskan; bentuk hasil berubah sehingga ada DROP FUNCTION, perlu konfirmasi kedua Supabase). Kartu pengajuan menampilkan `Ditolak/Dijadwalkan oleh X, waktu` dan `Dibatalkan oleh pengaju`. Tombol Undang Pengguna memakai `createButtonClass` (ikon, satu baris) di produksi dan demo. Halaman Rapat Dibagikan (produksi dan demo) memuat Penanggung jawab rapat, Dibagikan oleh, dan catatan. 765 tes lulus, build lulus.

- **M94 DITERAPKAN (2026-12-15 sore, dengan persetujuan pemilik termasuk konfirmasi kedua Supabase untuk DROP FUNCTION, terverifikasi; bridge ditutup):** daftar pengajuan rapat memuat pelaku (`decider_name`, `decided_at`); notifikasi menyebut nama yang menolak, menjadwalkan, dan meneruskan.

- **Uji alur bisnis dan kartu angka (2026-12-15 malam; di-commit lokal):** matriks 17 akun x 24 halaman sesuai matriks hak akses; alur rapat > notulen > revisi > persetujuan > tindak lanjut > verifikasi lulus di build lokal terhadap database nyata (data uji baru: rapat `[UJI] Rapat Koordinasi` YP/UJI/UJD/030/XII/2026 dan tugas `Menyusun jadwal penyaluran bantuan pangan`). Kartu angka di Rapat, Notulen, Persetujuan, Tindak Lanjut kini bisa diklik untuk menyaring daftar (`PickableStat`). Panduan uji dikoreksi (amandemen, bukti, verifikasi, laporan, akun Unit B). Akun `staf.unit.b` sebenarnya Super Admin Unit. Belum diuji: lampiran, AI, cetak PDF, akses sementara (2.6), integrasi, mutasi personel, persetujuan admin 1.4*.

- **M95 DITERAPKAN (2026-12-15 malam, dengan persetujuan pemilik, terverifikasi; bridge ditutup):** `meeting_viewer_names` (nama orang di rapat bagi yang boleh melihat rapat) memperbaiki tanda "—" pada Rapat Dibagikan bagi Super Admin Unit; waktu selesai terbuka tidak lagi tampil 1970.

- **Uji Super Admin (2026-12-15 malam):** halaman admin x 16 tanpa galat (desktop dan ponsel); tambah unit/departemen/divisi, nonaktif berantai, tim, persetujuan CEO (kata sandi salah ditolak), bagikan rapat ke Super Admin dan cabut, lampiran (jenis terlarang, isi palsu, hapus), Rahasia dilihat CEO di situs online. Bug diperbaiki: Rapat Dibagikan menampilkan 1970 dan tanda hubung (M95). Data uji tersisa: node `[UJI-S] Unit/Dept/Divisi Super` (nonaktif), tim `[UJI-S] Komite Uji`, rapat `[UJI] Rapat Koordinasi`. Belum diuji: akses sementara 2.6, penyerahan draf 2.7, mutasi personel, wakil penyetuju, Super Admin Unit bersertifikasi, integrasi, cetak PDF, Auditor.

- **Perbaikan UX kecil (2026-12-15 malam):** hapus lampiran kini minta konfirmasi; daftar izin akses tidak menawarkan CEO; asisten Bantuan menjelaskan siapa yang bisa membuat rapat; Kesehatan Sistem menyebut Mode Demo dengan judul yang tidak bertentangan. 747 tes unit lulus.

- **Uji lanjutan di situs online (2026-12-16 pagi):** ringkasan pagi 07.00 WIB berjalan (5 notifikasi, hanya angka); cetak notulen bersih; Auditor (tugaskan dan cabut lewat persetujuan CEO; menu Audit Log muncul dan hilang); izin di muka CEO (aktif = tanpa persetujuan, dicabut = minta persetujuan lagi); tolak persetujuan; .ics, Google Calendar, WhatsApp (Rahasia netral). Temuan: tolak persetujuan tanpa kolom alasan dan notifikasi tanpa nama penolak/penyetuju (perlu migrasi). Data uji tersisa: tim `[UJI-S] Komite Uji` dan `[UJI-S] Komite Izin`. Belum diuji: akses sementara 2.6, penyerahan draf 2.7, mutasi personel, wakil penyetuju.

- **M96 DITERAPKAN (2026-12-16 siang, dengan persetujuan pemilik termasuk konfirmasi kedua Supabase, terverifikasi; bridge ditutup):** menolak persetujuan admin wajib beralasan (>=5 karakter), alasan disimpan (`decision_note`), notifikasi ke pemohon menyebut nama penyetuju/penolak dan alasan; kolom alasan di Persetujuan Admin (kotak masuk dan pusat persetujuan).

- **M97 DITERAPKAN (2026-12-16 siang, dengan persetujuan pemilik, terverifikasi; bridge ditutup):** Audit Log memuat pengaju dan penyetuju: baris Setujui/Tolak ("Pengaju: X · Penyetuju/Penolak: Y") dan setiap baris tindakan yang dijalankan dengan persetujuan, izin di muka, atau jalur darurat diberi "[Pengaju: … · Penyetuju: …]". Dibuktikan dengan satu siklus nyata (tim `[UJI-S] Komite Audit`). Mutasi personel diuji sampai penolakan unit sumber; temuan: panduan 1.4d usang (persetujuan kini di CEO).

- **Perbaikan UX 16 Des 2026 (terverifikasi di situs live):** (1) pembuat rapat tidak lagi dapat notifikasi "tanggung jawab baru" untuk rapat buatannya sendiri (`access-watcher.tsx`); (2) pengalihan halaman kini menampilkan toast alasan lewat `?info=` (`redirect-notice.tsx`; Staf/CEO dari `/meetings/new`, Staf dari `/reports`); (3) tombol `btn-*` di layar sentuh minimal 40px (`globals.css`). Belum dikerjakan: dropdown PIC menampilkan semua orang (butuh keputusan aturan bisnis), judul notifikasi kabur (di database, butuh migrasi).

- **CEO tidak lagi ditawarkan sebagai PIC (16 Des 2026, keputusan pemilik: CEO pengendali, bukan pelaksana; terverifikasi di situs live):** pilihan PIC di Buat Tindak Lanjut dan Ubah Penugasan menyaring CEO (`isCeo` dari RPC `meeting_ceo_ids` di `workflow-data/server.ts`). Verifikator dan pendukung tetap boleh CEO. Hanya penyaringan tampilan; database belum menolak CEO sebagai PIC (butuh migrasi bila ingin ditegakkan). Tes `production-role-gaps` disesuaikan dengan redirect `?info=`.

- **Uji akun `alex@gmail.com` (16 Des 2026, terverifikasi di situs live):** akun ini dibuat pemilik langsung dari dashboard Supabase (di luar aplikasi), karena itu kata sandinya (8 karakter, angka saja) tidak diperiksa oleh aturan aplikasi (`src/lib/auth/password.ts`: minimal 10, huruf dan angka). Semua jalur di aplikasi (ganti kata sandi, reset/undangan, `first-admin.mjs`) sudah menegakkan aturan itu; login tidak memeriksa kata sandi lama. Tindakan manusia: ganti kata sandi akun itu, dan samakan pengaturan Supabase → Authentication → Password security (panjang minimum 10). Teks Bantuan diperbaiki dari "minimal 8" menjadi "minimal 10".
- **Buat Rapat, tingkat tanpa anggota:** unit LAZ Yuk Peduli tidak punya anggota terdaftar, jadi aturan anggota wajib melewati tingkat itu dan hanya tingkat grup yang wajib (Manager Grup). Bukan bug. Ditambahkan keterangan "Tingkat X belum punya anggota terdaftar…" (`emptyLevelNames` di `domain/org-selection.ts`). Catatan penamaan dari pemilik: LAZ Yuk Peduli adalah unit, Yuk Peduli (Grup) adalah grup induk. Anggota wajib dan peserta baru muncul setelah unit dipilih (perilaku yang benar).

- **Uji akses sementara (2.6) dan penyerahan draf (2.7) di situs live, 16 Des 2026: lolos.** Alur: Direktur membuat rapat Rahasia `[UJI] Rapat Rahasia Akses Sementara` (id `a2c2a8b4-e35a-4447-baeb-817dbd43505a`), menambah Manager sebagai penanggung jawab; Manager mengubah judul (draf tersimpan otomatis), dicabut, dasbornya menampilkan "Pekerjaan belum selesai" dengan Ajukan Akses/Serahkan/Buang; Super Admin menerima notifikasi dan menyetujui; Manager membaca rapat tetapi halaman ubah menolak ("Anda tidak berwenang"); setelah dicabut rapat "Data tidak ditemukan" dan notifikasi tercatat; penyerahan draf muncul di Direktur sebagai "Draf diserahkan kepada Anda" dan Terima membuka formulir tanpa mengubah rapat. Temuan: Durasi di Permintaan Akses Sementara bawaannya 24 jam (lebih longgar dari panduan 1 jam; pertimbangkan bawaan 1 jam). Panduan 2.6/2.7 diperbaiki. Data uji tertinggal: rapat itu, draf Direktur (hasil Terima), draf Manager.

- **Bawaan Durasi akses sementara diubah dari 24 jam menjadi 1 jam (16 Des 2026, keputusan pemilik; prinsip hak akses paling sempit):** `access-requests-view.tsx`. Pilihan tetap 1, 4, 24, 72 jam. Tidak ada perubahan database.

- **Uji kontras tema terang/gelap di situs live, 16 Des 2026:** 66 pengukuran halaman (4 akun), tema berganti benar, tidak ada teks utama di bawah 4,5. Lima kelompok teks kecil di bawah 4,5 diperbaiki: lencana "n/m dipilih" mode gelap (`org-people-picker.tsx`, `dark:bg-black/25`), teks kartu diagram Pengguna (`unit-tree-navigator.tsx`, `text-slate-700`), atribusi React Flow (`globals.css`, tetap tampil). Perlu diukur ulang setelah deploy (`scratchpad/uat/t/contrast.mjs <keluaran.json>`).

- **Pembuat rapat otomatis ikut dan dihitung kuorum (16 Des 2026, keputusan pemilik: pembuat bingung bila harus memilih dirinya sendiri):** di `production-meeting-form.tsx`, untuk rapat baru, pembuat (bila ada di daftar orang yang dapat dipilih) ditandai terkunci "Sudah ikut sebagai pembuat rapat" di daftar wajib diundang, dihitung memenuhi kuorum tingkatnya, dan ditambahkan ke `participantIds` saat simpan. Tanpa migrasi. Penyunting rapat yang sudah ada tidak terpengaruh. Perlu diverifikasi di situs live (Direktur membuat rapat di Departemen: namanya terkunci di tingkat unit).

- **Pembuat rapat disembunyikan dari daftar wajib (usul pemilik, 16 Des 2026):** menggantikan versi "terkunci di daftar". Di `production-meeting-form.tsx` + `required-attendees.tsx`: pembuat rapat baru tidak lagi tampil sebagai pilihan di tingkat atas penyelenggara; ia tetap dihitung (kuorum tingkat dikurangi satu) dan ditambahkan ke peserta saat simpan, dengan keterangan hijau "Anda sendiri berasal dari X … otomatis ikut … (penanggung jawab awal)". Bagian "Peserta lain" juga menjelaskan hal yang sama. Tanpa migrasi. Perlu diverifikasi di live.

- **Uji eksekusi mutasi personel di situs live, 16 Des 2026: lolos.** Kebutuhan Manager untuk [UJI-H] Unit B (Super Admin Unit B, disetujui CEO) -> calon Manager A1 dari Unit A (Super Admin Grup) -> Setujui pelepasan (Super Admin Unit A, wajib catatan keputusan 5-300 karakter, disetujui CEO) -> Laksanakan perpindahan (Super Admin Grup; dua persetujuan "(induk)" dan "(tujuan)", keduanya di CEO) -> status Selesai. Terverifikasi di database: Manager A1 (uji) kini satu penugasan di [UJI-H] Unit B; tidak ada sesi aktif; audit memuat Kebutuhan personel, Calon mutasi, Setujui pelepasan, Mutasi personel dengan label Pengaju/Penyetuju (M97). Temuan: (1) panduan 1.4d menyebut Direktur Unit A/B sebagai penyetuju, kenyataannya semua di CEO; panduan diperbaiki. (2) Daftar calon tidak disaring menurut jabatan yang diminta (kebutuhan Manager menampilkan Direktur Unit A sebagai calon). Data uji tertinggal: Manager A1 (uji) kini di Unit B (pindahkan kembali lewat mutasi bila perlu), permintaan mutasi berstatus Selesai.
- **Pemeriksaan celah Vite (berita CVE-2026-140097, 16 Des 2026):** proyek hanya memakai Vite 8.4.1 sebagai dependensi dev dari Vitest 4.1.12 (tanpa server dev Vite, tanpa konfigurasi host, tanpa @vitest/ui); aplikasi memakai Next.js. npm audit 0 kerentanan; tidak ada port node yang mendengar di luar localhost; penanda "_sw_rpc" tidak ditemukan di proyek maupun paket Vite/Vitest; hanya .env.local.example yang dilacak Git. ID CVE/GHSA tidak dapat diverifikasi di basis data advisori (hanya laporan berita); versi terbaru Vite 8.4.4 tersedia, bisa diperbarui sebagai kehati-hatian.

- **Pembaruan dependensi dan calon mutasi (16 Des 2026, atas permintaan pemilik):** (1) Vite 8.4.1 -> 8.4.2 dan Vitest 4.1.12 -> 5.1.2 (`package.json`, `package-lock.json`); tes unit 747/747, tes katalog DB 3/3, `npm audit` 0. Vite berhenti di 8.4.2 karena konfigurasi npm mesin ini `min-release-age=7` (hanya paket berumur minimal 7 hari; perlindungan rantai pasok, sengaja dipertahankan). (2) Daftar calon mutasi disaring menurut jabatan yang diminta (`transfer-board.tsx`, `matching`), dengan keterangan bila unit sumber tidak punya personel berjabatan itu; hanya penyaringan tampilan, fungsi `transfer_candidates` tidak berubah.

- **M98 DISIAPKAN, BELUM DITERAPKAN (16 Des 2026): wakil CEO ikut memproses pengajuan rapat lintas unit** (`20270215000000_ceo_deputy_meeting_requests.sql`, modul 05-meetings, sha256 `9903a6f3e4f702384025bb5e595e58ee7cd2a76cdb2592098f3569283347e774`). Mengganti tiga fungsi tanpa tabel baru: `meeting_request_processor` (CEO, wakil CEO di `approval_delegates`, atau pembuat rapat tingkat grup), `meeting_request_create` (wakil CEO ikut menerima "Pengajuan rapat lintas unit"), `meeting_request_forward` (CEO atau wakil CEO boleh meneruskan). Menjadwalkan tetap hanya dengan rapat tingkat grup buatan pemanggil. Tes baru di `tests/db/meeting-requests.test.ts` ("wakil CEO diberi tahu…"). Perlu: persetujuan pemilik (kode APPROVE) lewat approval bridge, lalu hash ke `applied-preview.json`, `toHaveLength` di `migration-catalog.test.ts` jadi 98, jalankan tes meeting-requests + katalog.

- **M98 DITERAPKAN (16 Des 2026 sore, dengan persetujuan pemilik 9FPSKN; bridge ditutup; terverifikasi):** `meeting_request_processor`, `meeting_request_create`, `meeting_request_forward` kini memuat logika wakil CEO di database dev. Hash masuk `applied-preview.json`, jumlah katalog 98. Tes: `meeting-requests` 6/6 (termasuk tes wakil CEO), `migration-catalog` + `modules` lolos. Belum diuji lewat UI di situs live.

- **Pemeriksaan dependensi dari paket mencurigakan (16 Des 2026): bersih.** 33 dependensi langsung, 735 paket di lockfile. Semua `resolved` dari registry.npmjs.org dan punya hash integritas; satu-satunya skrip instalasi `fsevents` (opsional macOS); tidak ada nama yang mirip paket populer (jarak edit 1); `npm audit` 0. Ditinjau manual: `cn` (nama lama sejak 2013, kini dikelola `shadcn`, repositori `shadcn-ui/cn`, dipakai komponen UI) sah; `@tailwindcss/turbopack` dikelola Tailwind Labs sah; `@supabase/ssr` diterbitkan lewat GitHub Actions (trusted publishing, tanpa pengelola manusia) sah; `server-only` stub resmi React/Next tanpa repositori, wajar. Catatan: `eslint` 9.39.5 berstatus usang (tidak lagi didukung; bukan celah keamanan), rencanakan pindah ke eslint 10 bersama `eslint-config-next`. Perlindungan: `min-release-age=7` di npm mesin ini.

- **Uji alur wakil CEO (M98) di situs live, 16 Des 2026: lolos.** CEO menunjuk Direktur Unit B (uji) sebagai wakil (Persetujuan Admin > Wakil CEO). Sebelum ditunjuk halaman Pengajuan Rapat wakil berjudul "Pengajuan saya"; sesudahnya "Pengajuan yang masuk" dengan tombol "Teruskan ke pembuat rapat" dan "Tolak". Wakil menerima notifikasi "Pengajuan rapat lintas unit", meneruskan (pembuat rapat tingkat grup menerima "CEO meneruskan pengajuan rapat", pengaju menerima "Pengajuan rapat diteruskan"), dan menolak dengan alasan (pengaju melihat "Ditolak oleh Direktur Unit B (uji) ... Alasan"). Setelah CEO mencabut, wakil kembali ke "Pengajuan saya". Temuan kecil: kartu menulis nama wakil tanpa keterangan "wakil CEO" (mis. "Ditolak oleh Direktur Unit B (uji)"), judul notifikasi tetap "CEO meneruskan..."; perbaikan butuh perubahan fungsi `meeting_request_list`/judul (migrasi). Data uji tertinggal: dua pengajuan "[UJI] Pengajuan uji wakil CEO A/B" (A diteruskan, B ditolak). Status wakil sudah dicabut.

- **M99 DISIAPKAN, BELUM DITERAPKAN (16 Des 2026): keterangan "wakil CEO" pada pengajuan rapat** (`20270216000000_request_deputy_label.sql`, modul 05-meetings, sha256 `d89a23bea6420df11ff33f405643aa8168b8d1c308c2044d099a1a9707597c2e`). Menambah dua kolom penanda (`meeting_requests.forwarded_as_deputy`, `decided_as_deputy`, default false) yang diisi saat tindakan; `meeting_request_list` menambahkan " (wakil CEO)" pada nama pelaku (kolom hasil tidak berubah, jadi UI tidak berubah); `meeting_request_forward` memberi judul notifikasi "Wakil CEO meneruskan pengajuan rapat" bila oleh wakil; `meeting_request_decide` menyebut wakil CEO di notifikasi dan audit. Tes DB `meeting-requests` diperluas. Perlu persetujuan pemilik via approval bridge, lalu hash ke `applied-preview.json`, `toHaveLength` katalog jadi 99, jalankan tes meeting-requests + katalog + modules.

- **M99 DITERAPKAN (16 Des 2026 malam, dengan persetujuan pemilik XZPCE3; bridge ditutup; terverifikasi):** kolom `forwarded_as_deputy` dan `decided_as_deputy` ada di `meeting_requests`; `meeting_request_list/decide/forward` memuat logika keterangan wakil CEO. Hash masuk `applied-preview.json`, katalog 99. Tes: `meeting-requests` 6/6, katalog dan modul lolos. Belum diperiksa tampilannya di situs live (perlu menunjuk wakil lagi).

- **Beban pemeriksaan akses dikurangi (16 Des 2026, keputusan pemilik "gas 1"):** `access-watcher.tsx` sebelumnya menjalankan sekitar 4-5 query tiap 5 detik per tab, termasuk tab tersembunyi. Kini: tiap 5 detik hanya sasaran halaman rapat/notulen/tugas yang dibuka (satu query; di Audit Log ditambah `is_auditor`); pemeriksaan lain (penanggung jawab, izin akses, Auditor di halaman lain) tiap 30 detik (`SLOW_EVERY_MS`) dan penuh seketika saat tab dibuka lagi, fokus kembali, atau jaringan pulih. Tab tersembunyi tidak bertanya ke server, tetapi `failClosed()` tetap berjalan sehingga isi Rahasia disembunyikan setelah 12 detik tanpa konfirmasi dan dikonfirmasi ulang saat tab dibuka lagi. Perlu diverifikasi di live (jumlah permintaan dan pencabutan akses tetap terdeteksi cepat).
- **Region (catatan 16 Des 2026):** header live `x-vercel-id: sin1::bom1::...` berarti tepi Singapura dan fungsi aplikasi di Mumbai (bom1). Region Supabase dev belum diketahui (cek dashboard: Settings > General). Pindah region Supabase tidak bisa pada proyek yang ada; caranya proyek baru di Singapore (sesuai PANDUAN_GELADI_BERSIH) lalu atur region fungsi Vercel ke sin1 bersamaan dengan pindah. Jangan ubah region Vercel sebelum region database diketahui.

- **Pengawas akses ringan, terverifikasi di situs live (16 Des 2026):** permintaan ke Supabase per tab: Dasbor terlihat 65 detik = 6 (perkiraan sebelumnya ±39); halaman rapat terlihat 31 detik = 9, 6 di antaranya pemeriksaan sasaran (sebelumnya ±24); tab tersembunyi 21 detik = 0; tab dibuka lagi langsung 4 permintaan (pemeriksaan penuh). Pencabutan akses tetap cepat: di halaman rapat yang dibuka, isi membeku 4,7 detik setelah dicabut; di Dasbor, toast/pembaruan hak 19,9 detik (batas 30 detik). Data uji: izin akses eksplisit Manager pada rapat `[UJI] Rapat Rahasia Akses Sementara` diberikan lalu dicabut dua kali (kini tidak ada).
- **Region, fakta dari dashboard (16 Des 2026):** database Supabase `yp-mms` di South Asia (Mumbai), compute Nano, organisasi paket Free, label branch "main PRODUCTION", belum ada cadangan; fungsi Vercel di bom1 (Mumbai). Keduanya sudah sejajar, jadi region Vercel tidak diubah sekarang. Pindah ke Singapore: buat proyek Supabase baru di Singapore dan ubah Function Region Vercel (Project Settings > Functions, Hobby hanya 1 region, perlu deploy baru) ke Singapore bersamaan.

- **Uji beban baca-saja di situs live, 16 Des 2026 (Supabase Free/Nano Mumbai, Vercel Hobby bom1, data uji):** 13 sesi akun uji diambil sekali lalu dipakai pengguna virtual (jeda 2-6 detik, jauh lebih rapat dari manusia), skrip `scratchpad/uat/t/load.mjs`. Hasil (halaman berhasil): 10 pengguna virtual = 116 permintaan, 0 gagal, tengah 1,8 dtk, p95 3,1 dtk; 25 = tengah 7,9 dtk, p95 22 dtk, 1 timeout dari 127; 50 = tengah 18,7 dtk, 42 timeout (30 dtk) dari 158. Throughput mentok sekitar 1,5-1,8 halaman/dtk. Log Supabase: waktu jawab PostgREST rata-rata 192 ms (10) -> 745-1237 ms (25) -> 2329 ms (50), maks 34 dtk; jadi penyebabnya database Nano jenuh, bukan server aplikasi. Temuan: satu halaman memicu sekitar 22 query REST (±8.800 query dalam 6 menit uji); yang terbanyak `meetings`, `action_items`, `profiles`, `rpc/is_session_valid` (2 per halaman), `meeting_minutes`, `rpc/is_auditor`, `notification_reads`, `rpc/my_password_set`, `notifications`, `rpc/visible_people`. Peluang berikutnya (kode, tanpa Redis): gabungkan/hapus query kerangka per halaman (`is_session_valid` dua kali, `my_password_set`, `is_auditor`, `is_unit_approver`, `notification_reads`) dan cache per permintaan. Perkiraan setara pengguna nyata (1 halaman/20 dtk): 10 virtual ≈ 35 orang nyaman, 25 ≈ 90 melambat, 50 ≈ 200 runtuh. Belum diuji di paket berbayar. Tambahan: 29 respons 403 pada `rpc/action_people` (kemungkinan peran tanpa hak, perlu dicek apakah dipanggil sia-sia).
- **Panduan presentasi:** `docs/PANDUAN_PRESENTASI_KLIEN.md` bagian 7 kini memuat "Mengapa database berbayar dibutuhkan" (perumpamaan, cara kerja, hasil uji, empat alasan, biaya per hari, kalimat siap ucap, jawaban keberatan). Angka kapasitas paket berbayar sengaja tidak disebut sampai diuji.

- **M100 DISIAPKAN, BELUM DITERAPKAN (16 Des 2026): konteks sesi dalam satu panggilan** (`20270217000000_session_context.sql`, modul 01-auth-session, sha256 `2916f90e4456f838acd65fe86185ce79d409ed8306ac8eea3ece2d90280a1235`). Fungsi `session_context()` (security invoker, hanya authenticated) mengembalikan jsonb: profil, `my_password_set`, `is_session_valid`, cakupan admin (hanya Super Admin), `is_auditor` (bukan Super Admin), `is_unit_approver` (Manager/Kepala Divisi), dan ada-tidaknya penugasan. Kode: `loadSessionContext()` di `src/lib/auth/session.ts` dipakai `getSessionState` dan `getFeatureAccess` (`workflow-access.ts`); bila fungsi belum ada atau gagal, kembali ke kueri terpisah seperti sebelumnya, jadi kode aman dipush sebelum migrasi diterapkan. Estimasi: kerangka halaman dari ±6 kueri (proxy 2 tetap) menjadi 1. Tes DB baru `tests/db/session-context.test.ts` (6) lolos di PGlite; tes unit 747 dan modul lolos. Perlu: persetujuan pemilik via approval bridge, lalu hash ke `applied-preview.json`, katalog 100, ulangi uji beban (`scratchpad/uat/t/load.mjs`) untuk membuktikan. Catatan: uji beban memuat dokumen penuh tiap permintaan (terberat); navigasi klik di Next.js tidak merender ulang layout, jadi beban pengguna nyata lebih ringan dari angka uji.

- **M100 DITERAPKAN (16 Des 2026 malam, dengan persetujuan pemilik NZ7R57; bridge ditutup; terverifikasi):** `public.session_context()` ada di dev (bukan security definer, EXECUTE hanya authenticated + peran internal, memuat semua pemeriksaan). Hash di `applied-preview.json`, katalog 100; tes katalog, modul, dan `session-context` lolos (20). Kode `loadSessionContext` sudah ter-push (a700ed4) dan kini memakai fungsi itu. Belum terbukti di live: ulangi `scratchpad/uat/t/load.mjs`.
- **Konfigurasi Auth Supabase (dari tangkapan layar pemilik, 16 Des 2026):** Site URL `https://yp-mms.vercel.app`; Redirect URLs hanya `https://yp-mms.vercel.app/**` dan `http://localhost:3000/**` (tanpa wildcard domain luas: aman). Saran: pada proyek produksi sungguhan hapus entri `http://localhost:3000/**`; saat pindah domain ganti Site URL dan entri pertama. Pemeriksaan open redirect kode: semua pintu `?next=` lewat `safeNextPath`, 16 varian serangan tetap di domain sendiri, ada tes di `tests/unit/proxy.test.ts`. Token login proyek memakai ES256 (bukan RSA); berita RSA Des 2026: belum ada pembobolan RSA-2048 yang terkonfirmasi (sumber vendor, perlu dicek ke NIST/CISA).

- **Deploy M100 dan temuan prefetch (16 Des 2026):** push `a700ed4` (18.58 WIB) TIDAK memicu deploy Vercel (deploy terakhir saat itu 18.48 untuk `2b166e6`; sebabnya tidak diketahui); push `eeec26a` (19.19) memicu deploy Ready 39 dtk dan log Supabase kemudian menunjukkan `rpc/session_context` dipanggil (5 kali, 185 ms, 200). Pelajaran: setelah push, verifikasi deploy (`npx vercel ls yp-mms --scope deni-3484`) dan bukti kode berjalan sebelum uji beban. Uji beban ke-2 (`load-run2.log`) TIDAK VALID: kode lama masih berjalan dan database melambat sendiri (rata-rata 1 dtk pada ±880 kueri/menit dibanding 0,19 dtk pada 2.348/menit di uji ke-1; dugaan CPU burst Nano habis, belum dibuktikan; cek grafik CPU di dashboard Supabase). Ulangi setelah database pulih.
- **Temuan beban tersembunyi: prefetch tautan menu.** Satu kali membuka Dasbor memicu 22 permintaan RSC prefetch ke halaman menu (diukur dengan CDP); tiap permintaan menjalankan proxy (2 kueri: `profiles` + `is_session_valid`) sehingga ±44 kueri ekstra per tampilan halaman, dan tidak ikut dalam uji beban (yang memuat dokumen tanpa prefetch). Perbaikan: `prefetch={false}` pada tautan di `app-sidebar`, `mobile-nav`, `app-header`, `notification-menu`. Verifikasi setelah deploy: jalankan `scratchpad/uat/t/v2.mjs` (harus ~0 "RSC prefetch").

- **Prefetch dimatikan di seluruh aplikasi (16 Des 2026):** deploy `7997495` (menu saja) menurunkan prefetch Dasbor hanya 22 -> 18 (sisanya tautan di isi halaman). Kini semua `<Link>` memakai `src/components/plain-link.tsx` (prefetch mati bawaan, dapat ditimpa) dan `AppLink` bawaannya prefetch mati; 46 berkas diubah impornya dari `next/link`. Tes unit 747/747, tsc dan lint bersih. Verifikasi setelah deploy: `scratchpad/uat/t/v2.mjs` harus ~0 "RSC prefetch".
- **Diagnosa database dari tangkapan layar grafik CPU pemilik + pg_stat (16 Des 2026):** dugaan "CPU burst Nano habis" TIDAK didukung: grafik CPU 18.42-19.42 menunjukkan idle ±75-100% dengan lonjakan kecil IOwait (±25-30%), rasio cache 100%, database 22 MB (tanpa baca disk), `max_connections` 60, shared_buffers 224MB. Kueri rata-rata cepat (`is_auditor` 10 ms, `is_session_valid` 8 ms, `my_password_set` 5 ms; maks beberapa detik saat berebut). Akumulasi panggilan: `is_auditor` 93.402, `is_session_valid` 109.650, `touch_last_seen` 3.377 (sebagian besar akibat polling lama sebelum pengurangan). `yp_maintenance_sweep` 14.638 panggilan @41 ms (cron; wajar bila tiap menit). Dugaan baru, belum dibuktikan: antrean di pool koneksi PostgREST/Supavisor pada Nano, bukan SQL lambat. Perlu bukti: tangkapan layar Observability > Database Connections dan API Gateway (waktu respons) saat uji beban.

- **Laporan "klik Simpan rapat tidak terjadi apa-apa" di HP (17 Des 2026, akun `manager.a1`):** tidak berhasil ditiru; akun hasil mutasi dikenali benar (Unit B) dan berhasil membuat rapat pada viewport ponsel (`6e7c05de`, "Rapat uji dari HP", data uji). Log: tidak ada `meeting_create` dari akun itu sebelum uji (hanya draf tersimpan s.d. 10.40 WIB; `meeting_create` 10.42 milik `alex1`), jadi ketukannya tertahan di perangkat. **Catatan kesalahan:** skrip uji mengklik "Buang dan mulai baru" sehingga draf percobaan pengguna (row_version 25) terhapus. Perbaikan umpan balik di `production-meeting-form.tsx`: setiap kegagalan menyimpan memunculkan toast + daftar masalah tepat di atas tombol; panggilan server dibungkus try/catch (`unstable_rethrow`) dengan pesan "Server tidak dapat dihubungi…". Belum diverifikasi di live. Masih perlu dari penguji: jenis HP/peramban, tangkapan layar, dan apakah keyboard masih terbuka saat mengetuk Simpan.

- **Pencarian global di desktop (17 Des 2026, permintaan pemilik):** dipindah ke sebelah tombol menu samping (`app-header.tsx`: area kanan `lg:flex-1`, pencarian `lg:mr-auto`), supaya posisinya tidak bergeser oleh panjang nama akun. Ponsel/tablet tidak berubah. Belum diverifikasi visual di live.

- **Verifikasi live 17 Des 2026 (deploy `30cf0fb`, Ready):** permintaan RSC prefetch saat membuka Dasbor 0 (sebelumnya 22); pencarian desktop mulai di x=304 tepat setelah tombol menu samping (x=292) untuk dua akun dengan lebar profil berbeda (173 vs 161 px); di viewport ponsel, Simpan pada formulir kosong memunculkan toast terlihat dan ringkasan "Rapat belum tersimpan" di atas tombol. Penguji memakai Infinix Note Edge, Chrome, PWA, keyboard tertutup; tidak ada service worker (PWA tidak menyimpan versi lama) dan draf tersimpan sampai 10.40 membuktikan server action berjalan saat itu; penyebab ketukan tidak sampai masih belum diketahui, minta penguji mencoba lagi setelah menutup penuh PWA.

- **Uji beban ke-3 (17 Des 2026 11.28-11.38 WIB, `load-run3.log`, setelah session_context dan tanpa prefetch):** 10 virtual = 97 permintaan, 0 gagal, p50 2,0 dtk, p95 6,4; 25 = 126, 0 gagal, p50 8,2, p95 15,7; 50 = 113, 66 timeout, p50 24. Dibanding uji ke-1 (1,8/3,1; 7,9/22, 1 gagal; 18,7, 42 gagal) TIDAK ada perbaikan yang berarti di uji ini; plafon tetap ±1,5 halaman/dtk. Uji memuat dokumen tanpa prefetch, jadi manfaat penghapusan prefetch tidak tercermin. Kueri per halaman turun ±22 -> ±18. Bukti antrean: saat tahap 25/50, pool PostgREST 11 koneksi dengan 9-10 sibuk (total koneksi 29/60, tanpa tunggu kunci). Belum pasti apakah akarnya ukuran pool atau CPU (cek grafik CPU 11.33-11.38). Sasaran berikutnya terbesar: angka lonceng di header (`loadNotificationFeed`: notifications, notification_reads, meeting_minutes, action_items, meetings x2) sekitar 7 dari 18 kueri per halaman; opsi satu fungsi database untuk jumlah belum dibaca (perlu migrasi).

- **Bukti antrean dari tangkapan layar pemilik (17 Des 2026, Database Connections saat uji ke-3):** saat tenang (11.33) 0-1 kueri aktif; saat beban (11.34-11.36) 10-12 kueri aktif (setara seluruh pool PostgREST, peran `authenticator` 11 koneksi), total koneksi hanya 26-29/60, kueri terblokir 0, idle in transaction 0-2, kueri terlama 5-19 dtk. Kesimpulan: batasnya jalur API (pool ±11) yang penuh dan tiap kueri berjalan lama saat berbarengan (indikasi CPU Nano; grafik CPU 11.33-11.38 akan memastikan), BUKAN batas `max_connections` dan bukan kunci.

- **Grafik CPU 17 Des 11.33-11.37 (tangkapan layar pemilik): CPU database jenuh saat uji beban** (user sampai ±70%, idle mendekati 0 di puncak). Ini meralat kesimpulan 16 Des bahwa CPU bukan penyebab (grafik kemarin juga sempat menyentuh idle 0; salah baca). Rantai: CPU Nano habis -> tiap kueri lama -> pool PostgREST ±11 penuh -> antre. Catatan biaya: compute bawaan Pro (Micro) tetap CPU berbagi; CPU khusus baru mulai Large (±US$110/bln, kredit US$10). Panduan presentasi diberi catatan agar tidak menjanjikan kapasitas dari paket US$25 saja; angka harga perlu dicek ulang di halaman resmi.

- **Bantuan sebagai panel mengambang (17 Des 2026, permintaan pemilik):** tombol "?" di header (`app-header`, hanya produksi lewat `helpButton`) membuka `components/help/help-panel.tsx`: tidak mengunci halaman, tetap terbuka saat berpindah halaman, bisa diperkecil/ditutup (Esc), digeser lewat bilah judul (klik ganda mengembalikan), membuka bagian panduan sesuai halaman. `HelpView` mendapat mode `compact` dan `openId`. Halaman `/bantuan` tetap ada. Belum diverifikasi di live.

- **Buat Rapat: jabatan rapat dan pembuat otomatis tercentang (17 Des 2026, permintaan pemilik):** pimpinan, notulis, moderator, dan pembuat rapat tampil tercentang dan terkunci (di daftar wajib bila berada di tingkat atas, selainnya di blok "Sudah ikut"), dan tidak ditawarkan lagi di "Peserta lain" (hitungan "n dipilih" tidak memasukkan mereka). Menggantikan cara 16 Des (pembuat disembunyikan dari daftar wajib; prop `creatorNote` dihapus). Belum diverifikasi di live.

- **Peringatan hilang begitu isian diperbaiki (17 Des 2026, permintaan pemilik, seluruh aplikasi):** (1) Buat/Ubah Rapat: daftar "Rapat belum tersimpan" mengikuti galat saat ini, pesan server hilang saat isian diubah, toast ditutup otomatis bila tidak ada masalah. (2) Buat Tindak Lanjut, ajukan notulen, progres tugas: galat per kolom dihitung ulang saat diketik (hanya hilang bila sudah benar). (3) Pesan hasil kirim lain ditandai `data-form-error` dan disembunyikan saat isian di bagian yang sama diubah oleh `components/feedback/clear-stale-errors.tsx` (dipasang di layout akar), muncul lagi saat dikirim ulang. Peringatan non-isian (kuorum, keamanan, hak akses) tidak disentuh. Formulir Mode Demo yang lama tidak diubah semua. Belum diverifikasi di live.

- **Uji live 17 Des (deploy `e699903`):** login (pesan salah sandi hilang saat diketik, muncul lagi saat dikirim ulang), Buat Tindak Lanjut (galat berkurang satu per satu), Buat Rapat (daftar berkurang, toast tertutup) lolos. **Ditemukan dan diperbaiki (`ffd7679`, belum di-push):** galat "Pimpinan rapat wajib dipilih" tetap tampil setelah pimpinan dipilih karena kunci galat (`leader`, `startTime`, `participants`) beda dengan nama isian (`leaderId`, `start`, `participantIds`); sekarang `form.trigger()` memvalidasi seluruh formulir setiap perubahan. Verifikasi ulang di live setelah push. Draf uji tertinggal di akun Manager, Manager A2, Manager A3.

- **Terverifikasi di live (deploy `414bf13`, 17 Des):** Buat Rapat, akun Direktur Unit B tanpa draf: 6 masalah -> 5 (judul) -> 1 (unit, tanggal, lokasi, agenda) -> 0 setelah pimpinan dipilih, toast tertutup.

- **Pembatasan dropdown orang (17 Des 2026, permintaan pemilik):** notulis dan izin akses eksplisit di detail rapat dibatasi `participantScope` (unit penyelenggara + turunan + tingkat atas); PIC/pendukung/verifikator tindak lanjut yang berasal dari rapat dibatasi `peopleInMeetingScope` (data `assignable_people_nodes`; instruksi tanpa rapat tidak disaring); Buat Rapat: sebelum unit dipilih daftar orang kosong dengan petunjuk. Super Admin (hanya baca) tetap ada di izin akses. Penyaringan tampilan saja. Belum diverifikasi di live. Terbuka: pemilik melaporkan manajer "unit uji A" ditolak membuat rapat seluruh unit; data: tidak ada Manager di tingkat Unit A (Manager A2/A3 di Departemen A1; A1 pindah ke Unit B), dan `can_create_meeting_at` hanya mengizinkan cakupan penugasan ke bawah. Menunggu konfirmasi aturan.

- **Aturan wewenang dipertahankan; pilihan yang tak berhak disembunyikan (17 Des, keputusan pemilik):** manajer departemen tetap hanya untuk departemen dan turunannya. Di Buat Rapat, baris kosong "Pilih departemen/divisi…" tidak lagi bisa dipilih bila pengguna tidak berhak atas seluruh unit; bila hanya satu departemen/divisi yang boleh, langsung terpilih. Semua turunan yang berhak tetap ditawarkan. Belum diverifikasi di live.

- **Terverifikasi di live (deploy `6951605`, 17 Des):** Manager A2: tanpa unit, pimpinan berbunyi "Pilih unit penyelenggara dahulu"; departemen hanya "[UJI-H] Departemen A1" (terpilih, tanpa baris kosong). Detail rapat Departemen Pengujian (Direktur): notulis berisi Dimas, Fajar, Manager Grup, Rina, dan dua akun CEO; izin akses berisi Dimas + Super Admin. Terbuka: apakah CEO dikeluarkan dari pilihan notulis (dan pimpinan/moderator).

- **Klasifikasi rapat, aturan pemilik (17 Des 2026). Tahap 1 (formulir, tanpa migrasi) SELESAI:** rapat Umum baru: "Peserta lain" tidak dipilih, semua orang di unit penyelenggara + turunan (tanpa CEO) otomatis diundang saat simpan; Internal/Rahasia: notulis hanya dari yang diundang (formulir dan "Tetapkan notulis"); CEO tidak ditawarkan sebagai notulis. Belum diverifikasi di live.
  **Tahap 2 (belum, butuh migrasi + persetujuan):** Umum: semua pemegang jabatan notulis yang HADIR bisa menulis notulen; Internal: hanya yang diundang yang melihat (staf tak diundang tidak), notulis tak diundang/tak hadir hanya melihat, notulis tak hadir dipilih ulang; Rahasia: hanya yang diundang melihat detail, hanya yang HADIR melihat/menulis notulen. Tetap: anggota wajib dan hak CEO. Belum dijawab: atasan tak diundang pada Internal (usul: tidak melihat); pimpinan tak hadir di Rahasia (usul: diganti sebelum rapat diselesaikan). Menyimpang dari PRD §15.1, perlu konfirmasi klien.

- **Tahap 1 terverifikasi di live (deploy `e53711a`, 17 Des):** rapat uji `[UJI] Rapat Umum undangan otomatis` (`db80b2f0…`) di Departemen Pengujian tersimpan dengan Andi dan Dimas diundang otomatis, ditambah pimpinan (Fajar), anggota wajib (Manager Grup), dan pembuat (Rina). Formulir Internal: pencarian peserta tampil, pilihan notulis hanya yang diundang.

- **Jawaban pemilik untuk tahap 2 (17 Des 2026):** (1) Atasan yang TIDAK diundang ke rapat Internal BOLEH melihat (perilaku sekarang dipertahankan untuk pengelola dalam cakupan). (2) Pimpinan yang tidak hadir di rapat Rahasia DIGANTI dulu (pengganti yang menyetujui), tetapi pimpinan yang tidak hadir itu TETAP bisa melihat, berbeda dengan notulis (notulis yang tidak hadir tidak bisa melihat notulen Rahasia). Staf yang tidak diundang tetap tidak melihat Internal.

## 2026-12-17 — Tahap 2A klasifikasi (M101) dan perbaikan Audit Log (M102): siap, BELUM diterapkan, belum di-commit

- **M101** `20270218000000_confidential_minute_access`: notulen rapat Rahasia (isi, versi, riwayat, lampiran setelah ada notulen) hanya untuk peserta
  berstatus Hadir/Online/Terlambat, pimpinan (juga yang sudah diganti), CEO, akses eksplisit/sementara, dan notulis yang ditunjuk selama belum
  tercatat Izin/Sakit/Tidak hadir. Detail rapat tetap terlihat oleh undangan. Isi notulen Rahasia tidak lagi diindeks pencarian.
  Umum dan Internal tidak berubah. Konsekuensi: pembuat rapat/atasan yang tidak tercatat hadir juga tidak membaca notulen Rahasia.
- **M102** `20270219000000_audit_actor_restore`: M97 (sudah diterapkan) menimpa `audit_logs_enrich` dengan versi lama; email pelaku, pemrakarsa,
  akun sasaran, dan rujukan sesi tidak tercatat sejak 2026-12-16 (255 baris saat diperiksa). M102 memulihkannya; baris lama tidak diisi ulang.
- **Pelajaran:** sebelum `create or replace`, ambil definisi TERBARU; jalankan `npx vitest run tests/db` (bukan hanya tes unit) untuk setiap migrasi.
- Hasil: tes database 516/516 lulus, `db:check` sinkron.
- **Berikutnya:** izin pemilik untuk commit/push dan terapkan M101 + M102 lewat jembatan persetujuan; lalu tahap 2B (siapa yang boleh menulis notulen).

**Pembaruan 2026-12-17:** M102 (APPROVE 9B2KPX) dan M101 (APPROVE 25TS6E) sudah diterapkan ke database dev dan diverifikasi (aturan baca memakai
`can_view_minute`, isi notulen Rahasia tidak ada di indeks, pemicu pimpinan lama ada, fungsi audit memuat lagi email/pemrakarsa/sasaran/sesi).
Jembatan persetujuan dihentikan dan koneksinya dihapus. Belum: cek tampilan untuk undangan yang tidak hadir di situs live; tahap 2B.

## 2026-12-17 — Tahap 2B klasifikasi (M103): siapa yang menulis notulen

- Notulis yang ditunjuk dapat menulis selama tidak tercatat Izin/Sakit/Tidak hadir; rapat Umum juga semua peserta berjabatan Notulis yang tercatat
  Hadir/Online/Terlambat. Rapat Rahasia: pimpinan yang tercatat tidak hadir harus diganti (tombol di detail rapat) sebelum notulen disetujui.
- Halaman notulen menjelaskan bila notulen Rahasia disembunyikan. Tes: database 519/519, unit 747/747.
- Penerapan M103 ke database dev: lihat catatan di bawah. Belum: uji alur 2A/2B di situs live.
- M103 diterapkan ke database dev (APPROVE YJVFXC) dan diverifikasi; jembatan dihentikan dan koneksinya dihapus. Menunggu pemilik: apakah notulis yang ditunjuk harus sudah tercatat hadir sebelum boleh mengajukan.

## 2026-12-17 — M104 dan M105

- **M104:** pemilik memutuskan notulis yang ditunjuk "harus tercatat hadir" (Hadir/Online/Terlambat) untuk menulis notulen; pengecualian baca Rahasia
  untuk notulis yang belum diabsen dihapus. Unggah bahan rapat tidak diperketat. Mengisi kehadiran menaikkan versi rapat (perlu diingat di tes).
- **M105:** Super Admin unit lain tidak dapat diberi izin akses; seunit/di atas/di bawah dan Grup tetap dapat. Izin lama tidak dicabut. Batasan untuk
  pegawai biasa masih hanya di daftar pilihan (belum ditolak database).
- Tes: database 520/520, unit 747/747. Penerapan: lihat catatan di bawah.
- M104 (APPROVE V4R7K4) dan M105 (APPROVE VRE949) diterapkan ke database dev dan diverifikasi; tidak ada izin lama lintas unit untuk admin. Jembatan dihentikan. Belum: uji alur 2A/2B di situs live.

## 2026-12-17 — Uji situs live aturan klasifikasi tahap 2: lulus

- Rahasia: notulis belum hadir tidak bisa membaca/menulis; setelah hadir bisa dan mengajukan; undangan tidak hadir hanya detail rapat; pimpinan
  "Tidak hadir" ditolak saat menyetujui, diganti lewat detail rapat, pimpinan baru menyetujui, pimpinan lama tetap membaca.
- Umum: notulis lain (jabatan Notulis) baru bisa menulis setelah hadir; manager yang hadir tetap hanya baca.
- Izin akses pada rapat Unit Pengujian tidak memuat Admin Unit A/B. Kasus positif admin seunit tidak diuji di live (tes database saja).
- Data uji: rapat `[UJI] Rahasia tahap 2` (baru, notulen disetujui); pada `[UJI] Rapat Umum undangan otomatis` notulis diganti ke Rina.

## 2026-12-17 — M106: batas unit izin akses juga ditolak database

- Pemilik meminta batas unit pegawai biasa dikunci di database. Ini membalik aturan lama "izin lihat boleh ke luar cakupan"; Mode Demo dan
  skenario bersama (`tests/parity/ownership-scenarios.ts`) disamakan. Izin lama tidak dicabut. Jalur pemulihan Super Admin
  (`admin_grant_meeting_access`) tidak diubah. Tes: database 521/521, unit 747/747.
- M106 diterapkan ke database dev (APPROVE V8S4AQ) dan diverifikasi; tidak ada izin lama ke luar unit. Jembatan dihentikan dan koneksinya dihapus.

## 2026-12-18 — Alat backup dan dokumen keamanan (belum di-commit)

- Dibangun `scripts/backup/` (lib.mjs, cli.mjs) dan perintah `npm run backup | backup:latihan | backup:pulihkan | backup:status | backup:demo`.
  Alur: snapshot satu waktu (hanya membaca) → enkripsi AES-256-GCM → karantina → uji pulih otomatis ke Postgres sementara di Docker → arsip sehat atau tahan.
  Pemeriksaan: galat pemulihan, relasi sah, jumlah baris sama dengan sumber, data anjlok >20% dan Audit Log berkurang dibanding salinan sehat terakhir.
  Pemulihan menolak database tujuan yang sudah berisi. Peragaan `backup:demo` lulus 7 langkah di database tiruan (106 migrasi).
- Peragaan menangkap satu masalah alat sendiri (ekstensi pg_trgm di skema berbeda) dan diperbaiki: manifest mencatat ekstensi sumber.
- BELUM terbukti: backup/pemulihan database Supabase sungguhan (skema auth), lampiran storage, penjadwalan, salinan luar lokasi terkunci,
  akun database khusus baca, peringatan otomatis. Dokumen: `docs/PANDUAN_ALAT_BACKUP.md`, `PANDUAN_BACKUP_SEDERHANA.md`,
  `RENCANA_TANGGAP_INSIDEN.md`, `PANDUAN_UJI_SERANGAN_SENDIRI.md`.
- Celah yang ditemukan saat menyusun panduan uji: kehadiran diisi sendiri oleh peserta (bisa membuka notulen Rahasia); dugaan: meeting_set_notetaker
  tidak memeriksa unit/undangan di database. Keduanya menunggu uji B1 dan B5 dan keputusan pemilik.
- Docker Desktop dinyalakan oleh sesi ini untuk peragaan dan dibiarkan menyala.

## 2026-12-18 — M107 sampai M109, kata sandi bocor, panduan uji serangan baru

- **M107** (`20270224000000_attendance_validation`): kehadiran yang diisi sendiri baru dihitung setelah divalidasi penanggung jawab
  (`meeting_confirm_attendance`, kolom `attendance_confirmed_by/at`; otomatis sah bila diisi penanggung jawab atau jalur sistem; yang sudah ada
  sebelum migrasi dianggap sah). Dipakai oleh `can_view_minute`, `can_write_minute`, `meeting_replace_absent_leader`. UI: badge "menunggu validasi"
  dan bagian Validasi di kontrol rapat. **Aplikasi membaca kolom baru di detail rapat, jadi M107 HARUS diterapkan sebelum kode dipush.**
- **M108** (`20270225000000_notetaker_checks`): `meeting_set_notetaker` menolak CEO/Super Admin, orang di luar unit, dan (Internal/Rahasia) yang tidak diundang.
- **M109** (`20270226000000_close_helper_functions`): izin panggil `meeting_node_users`, `parent_node_users`, `meeting_ancestor_nodes`, `meeting_parent_quorum`
  dan `audit_logs_scope` dicabut dari pengguna (sebelumnya membocorkan daftar anggota unit lain dan jumlah peserta rapat).
- App: pemeriksaan kata sandi bocor gratis (HIBP, 5 karakter hash) di ganti/reset kata sandi (`src/lib/auth/pwned.ts`).
- Pemeriksaan ulang (advisor + pemindaian fungsi): celah tersisa ada di `docs/PANDUAN_UJI_SERANGAN_SENDIRI.md` bagian A2. Yang paling penting dan hanya bisa
  ditutup pemilik: minimal kata sandi di dashboard Supabase masih 8 (set 10).
- Alat backup (`scripts/backup`) dan dokumen backup/insiden ikut di-commit. Tes: unit 750/750; database 526/526 setelah perbaikan.
- M107 (APPROVE F25H53), M108 (APPROVE 7PHDF3), M109 (APPROVE MBYWNC) diterapkan ke database dev dan diverifikasi; semua kehadiran lama sah, jembatan dihentikan. Kode dipush setelahnya (urutan penting).

## 2026-12-18 — Penjadwalan backup gratis

- `scripts/backup/jalankan-backup.ps1` dan `jadwal-windows.ps1` (Task Scheduler, tiap 6 jam, peringatan lewat balon Windows dan PERINGATAN-BACKUP.txt). Diuji: jalur gagal
  meninggalkan peringatan, pasang/status/hapus bersih. BELUM dipasang sungguhan (butuh .env.backup pemilik).
- Templat `docs/templates/backup-workflow-repo-privat.yml` untuk repo PRIVAT terpisah (repo aplikasi publik: log dan artifact terlihat umum, jadi tidak dipakai).
- Panduan: bagian 6 di `docs/PANDUAN_ALAT_BACKUP.md`.

- Tes pengaman permukaan fungsi `tests/db/function-exposure.test.ts` (fungsi berwenang penuh tanpa pemeriksaan wewenang harus ada di daftar tinjauan; anon hanya fungsi label; fungsi anggota unit tertutup; ada uji mutasi). Belum di-commit.

## 2026-12-19 — M110 (kewenangan kehadiran tiga tingkat) dan M111 (rapat terkunci)

- **M110** (`20270227000000_attendance_by_responsible_only`): penanggung jawab utama mengubah dan memvalidasi semua kehadiran; penanggung jawab biasa dan moderator hanya
  peserta yang bukan penanggung jawab atau moderator; selain itu hanya kehadiran sendiri, satu kali, lalu terkunci dan menunggu validasi. Fungsi baru `can_set_attendance`,
  `can_manage_attendance_of`, `attendance_editable`. Membersihkan kehadiran penanggung jawab utama yang sempat dicatat orang lain.
- **M111** (`20270228000000_meeting_lock`): rapat terkunci tidak dapat diubah apa pun oleh siapa pun (pemicu pada meetings dan tabel anak). Kunci manual hanya oleh penanggung
  jawab utama setelah rapat selesai dan notulen disetujui (atau dibatalkan); kunci otomatis opsional lewat `app_settings.meeting_auto_lock_days` (bawaan mati). Tindak lanjut tidak
  ikut terkunci. Tidak ada buka kunci di aplikasi; darurat lewat perubahan database yang disetujui (lihat ROLLBACK di berkas migrasi dan RENCANA_TANGGAP_INSIDEN). Fungsi
  `meeting_lock`, `meeting_lock_info`, `meeting_locked`, `my_meeting_roles` (pengelompokan peran di halaman Manajemen Peserta).
- Aplikasi memanggil `attendance_editable` (M110) dan `meeting_lock_info`/`my_meeting_roles` (M111): sebelum migrasi tersedia, layar jatuh ke perilaku aman (tidak terkunci, peran dasar).
  Urutan pasang: M110, M111, baru push.
- Tes: unit 750/750; database 538/538 (setelah perbaikan daftar fungsi pada tes upgrade).
- **Berikutnya (M112, belum dibuat):** perubahan penanggung jawab biasa dan moderator memerlukan persetujuan penanggung jawab utama (mirip CEO dan admin): database menolak
  (kode YP003), aplikasi mengajukan permintaan, penyetuju utama menyetujui lalu perubahan dijalankan dengan jejak "Pengaju · Penyetuju". Aturan: satu permintaan aktif per hal yang
  sama (yang baru menggantikan yang lama) supaya tidak ada tumpukan perubahan berulang.
- M110 (APPROVE 7SUS4S + konfirmasi Supabase TEU8VZ) dan M111 (APPROVE 464A2R) diterapkan ke database dev dan diverifikasi; jembatan dihentikan. Kode dipush setelahnya.

## 2026-12-19 — Tombol berubah bentuk dan M112 (persetujuan penanggung jawab utama)

- Komponen `ActionButton` (`src/components/ui/action-button.tsx`) dengan mesin keadaan murni: awal, lingkaran memuat, hijau selesai, kembali; gagal kembali ke awal dan pesan galat tetap
  tampil; klik saat memuat diabaikan; `role="status"`; animasi mati bila "kurangi gerakan". Terpasang di Simpan kehadiran (penanggung jawab utama), Validasi, Validasi semua, Tetapkan notulis,
  dan Mulai/Selesaikan rapat. Diuji di situs live (urutan keadaan terbukti). Belum dipasang di Kunci rapat (lewat dialog), formulir, dan draf notulen.
- **M112** (`20270301000000_meeting_change_approval`, DITERAPKAN ke dev 2026-12-19 dalam 4 berkas (…000000 tabel dan fungsi permintaan, …000001 sampai …000003 pagar YP003); dipecah karena berkas 60 KB ditolak jembatan persetujuan ("invalid result"), batas aman sekitar 20 KB per berkas): perubahan penanggung jawab biasa dan moderator (kehadiran orang lain, daftar peserta, ubah rapat,
  notulis, pimpinan pengganti, izin akses, mulai/selesaikan rapat, cakupan, validasi kehadiran) ditolak database dengan kode `YP003`, aplikasi mengajukannya sebagai permintaan
  (`meeting_change_request`), penanggung jawab utama memutuskan (`meeting_change_decide`) dan perubahannya dijalankan sekali dengan jejak "Pengaju · Penyetuju". Satu permintaan aktif
  per hal yang sama (indeks unik, yang baru menggantikan yang lama), kedaluwarsa 7 hari atau bila rapat berubah (ubah rapat, daftar peserta). UI: bagian "Permintaan perubahan" di detail rapat.
  Pesan "Permintaan sudah diajukan;" dikenali toast yang ada sebagai "Menunggu persetujuan".
- Tes lama yang menguji aturan sebelumnya disesuaikan (ownership memakai alur permintaan, conflict-code dan roster stale memakai penanggung jawab utama). Mode Demo tidak diperbarui (keputusan pemilik).
- Catatan jembatan persetujuan: berkas pin besar (60 KB) gagal dua kali dengan "Permission prompt tool returned an invalid result" dan kode persetujuan hangus; pecah migrasi besar jadi berkas <= ~17 KB. Skrip yang pernah dikirim ke worker harus direkonsiliasi (`supervisor.mjs reconcile <sha> --checked "<catatan>"`) setelah DB dicek sebelum dicoba lagi.

## 2026-12-19 — Struktur uji disamakan dengan PRD, akun baru, uji live M112
- **Data DEV dirapikan (disetujui pemilik, lewat jembatan persetujuan):** `supabase/data-fixes/20261219_struktur_prd.sql` (uji kering dulu, lalu asli) menghapus 24 node non-PRD (semua `[UJI…]`, "asli rongawi", "Ngawi" dan turunannya, "ROHNGAWI" dan turunannya, "sfjk", "scdr"), 51 rapat uji beserta isinya, dan 10 jenis rapat sampah. Sisa: Grup; unit LAZ, Badan Wakaf, TKQ, RTQ, Kemasjidan; departemen LAZ Fundraising (divisi ADS, CMS, CRM), Program, Keuangan, CRM, Marketing; 5 jenis rapat PRD; 7 rapat (Grup, Keuangan, divisi CRM). `20261219_selaraskan_akun_lama.sql` memindahkan akun lama: Unit A (uji) = LAZ, Unit B (uji) = Badan Wakaf. Skrip data-fix BUKAN migrasi (tidak masuk katalog).
- **18 akun baru** dengan nama seperti orang sungguhan (`scripts/dev/prd-accounts.mjs` daftar, `scripts/dev/seed-prd-accounts.mjs` pembuat akun Auth lewat kunci rahasia lokal; kata sandi hanya di `.local/TEST_ACCOUNTS.local.md`). Penugasannya dibuat oleh skrip SQL yang disetujui. Akun lama dipindah, tidak dihapus; "Dimas Pratama" hanya Manager Program.
- **Satu-satunya unit dengan semua peran:** LAZ › Program (Rina Direktur LAZ; Dimas Manager; Fajar Koordinator/pimpinan; Andi Notulis; Eko dan Maya Staff) + Manager Grup (uji) sebagai peserta wajib tingkat grup. CEO tidak masuk kuorum induk.
- **M112 diterapkan** (4 berkas karena berkas 60 KB gagal dikirim jembatan) dan **diuji live dengan akun sungguhan** lewat REST: PJ biasa ditolak YP003 → permintaan; permintaan kedua menggantikan; PJ biasa tidak bisa memutuskan; PJ utama setuju/tolak; pengaju batalkan; kehadiran berubah setelah setuju. Rapat uji: `[UJI] Rapat persetujuan penanggung jawab` id `9c01aeaf-99c7-4850-b161-a1ea131395a5` (Program; PJ utama Dimas; PJ biasa Manager Grup (uji)). Kunci argumen permintaan: `user`, `status`, `note` (alasan Izin/Sakit wajib di `note`).
- **Panduan uji alur bisnis ditulis ulang:** bagian 0.1b memuat peta unit × peran dan nama akun; skenario lama memakai nama PRD; bagian baru 2.8 (kehadiran tiga tingkat, persetujuan PJ utama, kunci rapat, pengelompokan daftar rapat).
- Belum: uji UI penuh untuk panel "Permintaan perubahan" dengan peramban; akun "(uji)" lama masih bernama generik.

## Catatan 2026-12-19 (sore): penyempurnaan alur, aturan tampilan diselaraskan ke database (M113)
- **Form rapat:** notulis bisa dipilih sejak unit dipilih (database sudah menjadikannya peserta otomatis); tombol "Tambahkan anggota" tim menampilkan hasilnya; pembuat rapat tetap terkunci sebagai peserta di Ubah Rapat (hanya tampilan, sengaja tidak di database). Tim/komite tetap jalan pintas tanpa aturan akses baru (keputusan pemilik; lintas unit tertutup tidak dibangun karena membuka banyak celah).
- **Kehadiran:** panel "Kehadiran peserta" di detail rapat untuk penanggung jawab/moderator (simpan beberapa orang sekaligus, satu panggilan per orang yang berubah); halaman Manajemen Peserta kini hanya revisi bagi penanggung jawab dan informasi bagi peserta biasa (mode database saja).
- **Cetak:** Firefox menaruh seluruh isi (satu elemen grid) di halaman 2; grid dijadikan blok saat cetak (`globals.css`). Diukur 3 halaman menjadi 2 di Firefox, Edge tidak berubah.
- **Notulen:** penanggung jawab keputusan dipilih dari peserta rapat dan bukan penulisnya (pemilik lama tetap tampil dengan tanda). Persetujuan: tab awal "Perlu saya tinjau" bila ada, selain itu "Semua" (hanya produksi).
- **Tindak lanjut:** kotak "Peran Anda" + lencana peran di daftar (`src/lib/action-roles.ts`); form yang tidak boleh dipakai dimatikan sebagai hanya-lihat. Hak sebenarnya tetap dijaga database.
- **M113 `20270302000000_ui_rules_enforced_in_database` diterapkan ke dev (jembatan, persetujuan C2QT9P):** pemicu `meeting_minutes_decision_owner_guard` (pemilik keputusan baru harus peserta dan bukan penyimpan) dan `meetings_notetaker_role_guard` (CEO tidak bisa jadi notulis lewat buat/ubah rapat). Hanya penetapan baru yang diperiksa. Satu rapat lama masih bernotulis CEO (tidak diubah). Hasil audit: lingkup peserta, hak tindak lanjut, dan wewenang kehadiran sudah dijaga database.
- **Berbagi rapat:** tautan tidak membawa akses (diuji live dengan tiga akun di luar hak: tidak ada judul bocor, ics 404/403, respons identik dengan rapat yang tidak ada). Teks WhatsApp untuk rapat Internal kini netral seperti Rahasia.
- Belum: uji live panel kehadiran dan kotak peran tindak lanjut dengan akun Eko, Fajar, Dimas, Maya; fungsi database untuk membatasi pemilik keputusan ke lingkup unit (butuh fungsi baru).

## Catatan 2026-12-19 (malam): rapat uji bernotulis CEO dihapus; uji live panel kehadiran dan kotak peran
- **Rapat uji "Mifta cantik"** (Rahasia, CRM, bernotulis CEO) dihapus dari dev lewat jembatan (persetujuan AHUFW4 + konfirmasi Supabase QWW6E9; skrip `supabase/data-fixes/20261219_hapus_rapat_uji_mifta.sql`). Penggantian notulis lebih dulu dicoba (persetujuan 5558WN) tetapi dibatalkan seluruhnya oleh kuorum tingkat atas (rapat lama hanya 2 peserta; aturan diperiksa tiap kali baris rapat diubah), database tidak berubah. Sekarang 9 rapat dan tidak ada yang bernotulis CEO.
- **Uji live lolos:** panel kehadiran (Dimas utama, Manager Grup penanggung jawab biasa → permintaan persetujuan, Eko hanya melihat di Manajemen Peserta), kotak peran + lencana + form hanya-lihat tindak lanjut (PIC, verifikator, pengelola, hanya lihat; siklus sampai Selesai). Dua perbaikan dari uji itu sudah di-deploy: baris yang menunggu persetujuan kembali ke status sebenarnya, dan kalimat "giliran" tidak lagi menyebut giliran pengelola.
- **Data uji tersisa:** tindak lanjut "[UJI] Tindak lanjut uji peran" (Selesai) dan satu permintaan kehadiran "Eko menjadi Izin" yang menunggu di rapat "[UJI] Rapat persetujuan penanggung jawab".
- **Halaman alur satu halaman** untuk belajar/paparan klien: `docs/ALUR_APLIKASI_SATU_HALAMAN.md`.

## Catatan 2026-12-19 (malam): M114 pemilik keputusan dibatasi ke lingkup unit, diterapkan ke dev
- **M114 `20270303000000_decision_owner_unit_scope` diterapkan (jembatan, persetujuan DJCRNR, tanpa konfirmasi kedua):** penjaga pemilik keputusan (M113) dilonggarkan dari "harus peserta" menjadi "peserta, atau orang di lingkup unit rapat (unit itu, turunannya, tingkat di atasnya sampai grup); rapat Rahasia tetap hanya peserta"; tetap bukan penyimpannya sendiri; pemilik lama tidak diperiksa ulang. Fungsi baru `minute_owner_candidates(p_meeting)` (nama + jabatan + apakah peserta) untuk layar notulen, karena notulis bukan pengelola dan tidak boleh memanggil `assignable_people`.
- **Diuji dengan akun nyata lewat API:** Andi dan Dimas (Program) mendapat peserta + Eko + CEO (tingkat grup) dan tidak ada orang unit lain; Direktur dan Notulis Badan Wakaf ditolak "Rapat tidak ditemukan"; anon 401. Delapan tes PGlite aturan ini lulus.
- **Layar:** dropdown dikelompokkan "Peserta rapat" dan "Di lingkup unit (belum peserta)"; pemilik lama di luar lingkup tampil di kelompok sendiri; sebelum migrasi diterapkan layar memakai daftar peserta saja.
- Belum: uji live dropdown di editor notulen yang masih draf (notulen rapat uji yang ada sudah Disetujui, jadi hanya terbaca).
- **Uji live dropdown pemilik keputusan (rapat uji baru "[UJI] Rapat uji dropdown pemilik keputusan", Program, Internal; Eko sengaja bukan peserta):** sebagai Andi, dropdown menampilkan kelompok "Peserta rapat" (tanpa Andi sendiri) dan "Di lingkup unit (belum peserta)" (CEO, Dimas, Eko), tanpa orang unit lain; memilih Eko tersimpan dan tetap setelah muat ulang. Lewat API database menolak Direktur Badan Wakaf (unit lain) dan Andi sendiri, menerima Dimas dan Eko. Rapat itu kini jadi rapat uji ke-10 (satu draf notulen dengan satu keputusan, pemilik Eko).
