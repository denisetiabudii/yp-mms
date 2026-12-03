# 03-user-management — pengguna dan peran

**Tujuan:** fungsi administrasi pengguna untuk Super Admin: daftar, ubah profil, ubah peran, aktif/nonaktif, penugasan, hapus akun, catat undangan; perlindungan "minimal satu Super Admin aktif".
**Status:** diimplementasikan; diterapkan di Supabase pratinjau. **Dependensi:** 01, 02 (dan 04: `write_audit`).
**Catatan tata letak:** migrasi `20261113000000_user_admin_functions` memuat versi awal fungsi `admin_*`; migrasi `20261114000000_audit_password_delete` (modul 04) MENDEFINISIKAN ULANG fungsi yang sama dengan audit dan penambahan. **Definisi aktif (otoritatif) ada di migrasi modul 04.** Berkas modul 03 dipertahankan karena sudah diterapkan (sejarah), tidak diubah.

| Objek | Keterangan |
|---|---|
| Fungsi | `admin_list_users`, `admin_update_user`, `admin_set_user_role`, `admin_set_user_active`, `admin_set_user_assignments`, `admin_delete_user`, `admin_log_invite`, `assignments_text`, `my_password_set` |
| Trigger | `profiles_keep_super_admin` |
| Izin | semua fungsi `admin_*` memeriksa `is_super_admin()` di dalam fungsi; `anon` tidak dapat mengeksekusi |

**Urutan migrasi:** `20261113000000_user_admin_functions`. **Verifikasi:** `verify.sql` (struktur + perilaku: non-admin ditolak, ubah peran mencabut sesi dan menulis audit, penugasan, penghapusan, Super Admin terakhir). **Persyaratan:** FR-001, PRD §5, §15.3 (perubahan peran dan cakupan diaudit).
