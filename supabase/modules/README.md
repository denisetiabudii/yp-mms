# Paket basis data berbasis fungsi (`supabase/modules`)

Seluruh pekerjaan basis data diorganisasi **per fungsi bisnis**. Setiap modul adalah paket lengkap: `manual.sql` (operasi manual), `migrations/` (perubahan skema bertahap), `verify.sql` (verifikasi struktur + perilaku), `README.md`. Tidak ada direktori global manual/verify/migrasi sebagai sumber utama.

## Peta modul dan ketergantungan

```
00-platform ─┬─> 01-auth-session ─┬─> 02-organization ─┬─> 03-user-management
             │                    │                    └─> 04-audit-security ─┐
             │                    └───────────────────────────────────────────┴─> 05-meetings ─┬─> 06-minutes-approval ─┬─> 07-decisions-actions ─┬─> 08-notifications
             │                                                                                   │                        └─> 09-archive-retention  └─> 10-reporting-dashboards
```
Sumber kebenaran: `modules.json` (id, ketergantungan, status). Tidak ada tabel atau aturan bisnis yang diduplikasi antarmodul; fungsi bersama punya satu implementasi (catatan tata letak di README 02, 03, 04).

Panduan instalasi: [INSTALL.md](INSTALL.md). Daftar semua migrasi, tujuan, prasyarat, dan urutan: [MIGRATION_INDEX.md](MIGRATION_INDEX.md).

| Modul | Migrasi | Terapan di Supabase pratinjau |
|---|---|---|
| 00-platform | — (shim) | disediakan penyedia |
| 01-auth-session | 4 | ya |
| 02-organization | 3 | ya |
| 03-user-management | 1 | ya |
| 04-audit-security | 2 | ya (pemantauan independen belum dibuat) |
| 05-meetings | 13 | ya |
| 06-minutes-approval | 2 | ya |
| 07-decisions-actions | 1 | ya |
| 08-notifications | 1 | ya |
| 09, 10 | 0 | tidak ada objek basis data |

## Alur migrasi (satu sumber kanonik)
1. **Kanonik:** `modules/<modul>/migrations/<14 digit>_<nama>.sql`. Urutan global = menurut nomor versi.
2. **Rata (untuk Supabase CLI):** `supabase/migrations/` DIHASILKAN: salinan byte-identik. Jangan disunting. `npm run db:assemble` menghasilkan; `npm run db:check` memastikan tidak ada selisih (juga diuji).
3. **Perintah tunggal yang menjalankan seluruh urutan** pada PostgreSQL mana pun (butuh `psql`): `npm run db:apply -- --url "$DATABASE_URL"` (tambahkan `--with-platform-shim` pada PostgreSQL non-Supabase). Runner melacak yang sudah diterapkan di `yp_meta.migrations` (checksum), menolak berkas yang berubah setelah diterapkan, dan idempoten.
4. **Database yang sudah dibangun manual (mis. pratinjau Supabase, migrasi 1-7):** `npm run db:apply -- --url "$DATABASE_URL" --baseline-through 20261115000000` mencatat 1-7 sebagai terapan TANPA menjalankannya, lalu menerapkan sisanya. (Teruji pada PostgreSQL dalam memori; belum pada Supabase.)
5. **Rencana tanpa menjalankan:** `npm run db:plan` (daftar) atau `--dry-run`.

Nama berkas lama → baru: `(1)20261111000000_auth_profiles` → `20261111000000_auth_profiles`; `(2)login_attemps` → `20261111000100_login_attempts`; `(3)account_security` → `20261111000200_account_security`; `(4)20261112000000 org structure` → `20261112000000_org_structure`; `(5)…`, `(6)…` hanya tanpa awalan. **Isi tidak berubah** (checksum identik; diverifikasi).

## Verifikasi
- Per modul: jalankan `modules/<modul>/verify.sql` sendiri-sendiri. Keluaran: (module, kind, name, status, detail); `kind` = `structure` atau `behavior`; status = PASS / FAIL / NOT VERIFIED.
- Global: `modules/verify-all.sql` (DIHASILKAN dari verify.sql tiap modul menurut urutan ketergantungan; `npm run db:sync`). Ringkasan per modul: PASS / FAIL / PARTIAL (ada NOT VERIFIED) / NOT VERIFIED, dengan jumlah pemeriksaan struktural dan perilaku.
- Uji perilaku memakai pengguna sementara pada sub-transaksi yang selalu dibatalkan; tidak ada data uji yang tersimpan. Pembantu uji tunggal di `_verify_preamble.sql` (disisipkan otomatis ke setiap verify.sql).
- Tes otomatis (PGlite): `tests/db/modules.test.ts` (instalasi baru, tiap modul mandiri, global, kontrol negatif, jalur upgrade), `tests/db/meetings-*.test.ts`, `tests/db/foundation.test.ts`.

## Pemetaan basis data ke kebutuhan bisnis
| Kebutuhan (PRD) | Modul | Dukungan basis data |
|---|---|---|
| FR-001 login, status aktif, sesi | 01 | ya |
| PRD §5/§6 peran, organisasi, cakupan | 01, 02, 03 | ya |
| FR-016, §15.3 audit | 04 | ya (audit bisnis); pemantauan independen belum |
| FR-005, FR-006, FR-017, §15.1 | 05 | ya |
| FR-007, FR-011 notulen & persetujuan | 06 | ya |
| FR-008, FR-009, FR-010 | 07 | ya |
| FR-014 notifikasi | 08 (tugas: 07) | ya (dalam aplikasi) |
| FR-012 arsip & pencarian | 09 | layar arsip membaca tabel modul lain; pencarian global belum; retensi belum diputuskan |
| FR-013, FR-018 dasbor & laporan | 10 | dihitung di aplikasi dari data modul lain |

## Portabilitas
Ketergantungan khusus penyedia: peran `anon/authenticated/service_role`, skema `auth`, `auth.uid()`, `auth.jwt()`, trigger pada `auth.users`, RPC PostgREST. Lihat `docs/production/PORTABILITY_AND_SUPABASE_DEPENDENCIES.md`. Semua DDL lain adalah PostgreSQL standar. Instalasi baru dari repositori tidak membutuhkan proyek Supabase lama.

## Berkas `verify.editor*.sql`
Skrip perilaku lama untuk Editor SQL yang dipertahankan sebagai rujukan di modul pemiliknya. Fungsi verifikasi resmi adalah `verify.sql`. Skrip `verify.editor*` membutuhkan Super Admin yang sudah ada dan membatalkan perubahan otomatis.
