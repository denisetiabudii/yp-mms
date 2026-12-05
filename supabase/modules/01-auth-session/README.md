# 01-auth-session — autentikasi, profil, sesi

**Tujuan:** profil pengguna (1:1 dengan `auth.users`), peran aplikasi, status aktif, pencabutan sesi, dan pembatasan percobaan login (3 gagal/15 menit per kunci).
**Status:** diimplementasikan; diterapkan di Supabase pratinjau (migrasi 1-3 manual, riwayat belum direkonsiliasi). **Dependensi:** 00-platform.

| Objek | Keterangan |
|---|---|
| Tabel `profiles`, `login_attempts` | profil + peran (`app_role`, 8 nilai); hitungan gagal login per kunci |
| Fungsi | `handle_new_user` (trigger), `is_super_admin`, `is_session_valid`, `login_attempt_status/fail/reset` |
| Trigger | `profiles_set_updated_at`, `profiles_end_sessions` (mengakhiri sesi bila diubah orang lain) |
| Izin | klien hanya SELECT profil sendiri dan UPDATE kolom `full_name`; `login_attempts` tanpa kebijakan; fungsi login hanya `service_role` |

**Urutan migrasi:** `20261111000000_auth_profiles` → `20261111000100_login_attempts` → `20261111000200_account_security`. (Nama lama: `(1)…`, `(2)login_attemps`, `(3)account_security`.)
**Verifikasi:** `verify.sql` (struktur + perilaku: profil otomatis, sesi valid/dicabut/nonaktif, eskalasi peran ditolak, login terkunci setelah 3 gagal, anon ditolak). **Manual:** `manual.sql` (toolkit pengguna dan sesi untuk Editor SQL).
**Persyaratan:** FR-001 (login/logout, status aktif), PRD §5 (peran). **Batas:** kata sandi bocor dan MFA di pengaturan Auth platform (bukan SQL); lihat dokumen keamanan.

## Migrasi 20261128000000_session_revocation

Pencabutan sesi berlaku seketika (`session_revoke_others`, `session_end_current`, `is_session_valid` memakai waktu mulai sesi). Diuji di `tests/db/session-revocation.test.ts`. **Diterapkan di Supabase pratinjau pada 2026-12-05** (permintaan HM3ZE4) dan diverifikasi.
