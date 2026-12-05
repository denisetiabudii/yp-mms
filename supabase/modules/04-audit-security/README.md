# 04-audit-security — audit log dan keamanan

**Tujuan:** jejak audit hanya-tambah (FR-016, PRD §15.3), satu-satunya jalur tulis `write_audit()`, audit perubahan organisasi/jabatan/pengguna, jejak ekspor audit.
**Status:** audit bisnis diimplementasikan dan diterapkan di Supabase pratinjau. **Pemantauan keamanan independen BELUM ada di basis data** (peristiwa keamanan terstruktur, salinan di luar basis data, peringatan): dilaporkan NOT VERIFIED/PARTIAL oleh `verify.sql`; lihat simulasi di Mode Demo dan `docs/production/SECURITY_NOTIFICATION_ARCHITECTURE.md`. **Dependensi:** 01, 02 (dan memuat definisi aktif fungsi `admin_*` milik 03).

| Objek | Keterangan |
|---|---|
| Tabel `audit_logs` | RLS: SELECT hanya Super Admin; tanpa hak tulis klien |
| Trigger | `audit_logs_no_change` (UPDATE/DELETE ditolak), `audit_logs_no_truncate`, `org_nodes_audit`, `positions_audit` |
| Fungsi | `write_audit` (tidak dapat dipanggil klien), `admin_log_audit_export`, `admin_*` (definisi aktif), `admin_delete_user` |
| Batas | pemilik tabel dapat mematikan trigger; tidak tahan-ubah secara kriptografis |

**Urutan migrasi:** `20261114000000_audit_password_delete` → `20261115000000_audit_org_export`. **Verifikasi:** `verify.sql`; `verify.editor.2b-*.sql` dan `verify.editor.2c-*.sql` = skrip perilaku lama untuk Editor SQL. **Persyaratan:** FR-016, PRD §15.3. **Keputusan terbuka:** retensi audit (PRD §20.2 no.7), SM-1..SM-10.

## 2026-12-05: remediation migrations (applied to the preview, each approved by the owner)

`20261208000000_audit_metadata_and_sessions`: audit columns `actor_role`, `entity_id`, `source` (browser only), `reason`; `audit_session` for the signed-in user; `audit_sign_in_failed` for the server only.
