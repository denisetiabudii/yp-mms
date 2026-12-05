# 02-organization — struktur organisasi dan penugasan

**Tujuan:** pohon Grup > Unit > Departemen > Divisi, jabatan, penugasan pengguna (dasar cakupan akses), dan pengaturan aplikasi (asumsi PRD §20.2).
**Status:** diimplementasikan; diterapkan di Supabase pratinjau. **Dependensi:** 01-auth-session.
**Catatan tata letak:** migrasi `20261112000000_org_structure` juga mendefinisikan pembantu lintas modul `my_role()`, `is_active_user()`, `my_org_scope()` (dipakai 03, 04, 05). Migrasi yang sudah diterapkan tidak dipecah; pembantu itu tetap bersumber di sini (satu implementasi).

| Objek | Keterangan |
|---|---|
| Tabel | `org_nodes`, `positions`, `user_assignments`, `app_settings` (+ enum `org_kind`) |
| Trigger | `org_nodes_guard` (hierarki, kunci jenis/induk), `org_nodes_cascade_inactive`, `user_assignments_guard`, `app_settings_touch` |
| Fungsi | `my_role`, `is_active_user`, `my_org_scope` (cakupan = node penugasan + turunannya) |
| Izin | baca: semua pengguna masuk; tulis: hanya Super Admin; `anon` tanpa akses; tanpa DELETE pada `org_nodes` |

**Urutan migrasi:** `20261112000000_org_structure`. **Verifikasi:** `verify.sql` (struktur + data awal + perilaku: hierarki, nonaktif berjenjang, cakupan akses, hak tulis). `verify.editor.sql` = skrip perilaku lama untuk Editor SQL (butuh Super Admin yang sudah ada).
**Persyaratan:** PRD §6 (struktur), §5 (cakupan akses). **Keputusan terbuka:** PD-10 (batas unit peserta) — tidak diputuskan di sini.

## Migrasi 20261127000000_inactive_account_reads

Baca struktur organisasi, jabatan, pengaturan, dan penugasan sendiri, serta ubah nama profil sendiri, kini mensyaratkan `is_session_valid()`. Profil sendiri tetap dapat dibaca (disengaja). Diuji di `tests/db/inactive-account.test.ts`. **Diterapkan di Supabase pratinjau pada 2026-12-05** (permintaan XUCRAG) dan diverifikasi.

## Migrasi 20261204000000_assignment_history

Riwayat penugasan (PRD 19) lewat pemicu; hanya Super Admin yang membaca. **Diterapkan di Supabase pratinjau pada 2026-12-05** (persetujuan HDDQEK) dan diverifikasi dengan akun uji nyata.
