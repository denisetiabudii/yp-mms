# 00-platform — kontrak platform

**Tujuan:** peran dan skema yang diasumsikan semua migrasi: peran `anon`, `authenticated`, `service_role`; skema `auth` dengan `auth.users`, `auth.uid()`, `auth.jwt()`. Di Supabase disediakan penyedia (jangan diterapkan). Di PostgreSQL biasa terapkan `shim.sql` lebih dahulu (`apply --with-platform-shim`).

**Status:** diimplementasikan (shim minimal untuk uji dan instalasi non-Supabase). **Bukan** pengganti penyedia identitas: kata sandi, undangan, dan email tidak ada di shim.
**Dependensi:** tidak ada. **Tabel/fungsi:** `auth.users`, `auth.sessions`, `auth.uid()`, `auth.jwt()`.
**Urutan eksekusi:** sebelum semua modul. **Verifikasi:** `verify.sql` (struktur + `auth.uid()/jwt()` membaca klaim). **Portabilitas:** lihat `docs/production/PORTABILITY_AND_SUPABASE_DEPENDENCIES.md` (pengganti `auth.uid()` di hosting akhir).
