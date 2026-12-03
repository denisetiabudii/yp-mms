# 05-meetings — rapat, peserta, kehadiran, agenda, izin akses, direktori

**Tujuan:** model rapat dan aturan keterlihatan (`can_view_meeting`, RLS), jalur tulis transaksional (buat, ubah, batalkan, peserta, kehadiran), izin akses eksplisit (rapat Rahasia), dan direktori orang untuk formulir/pembaca.
**Pengelompokan:** peserta, kehadiran, agenda, dan izin akses SENGAJA digabung dengan rapat: migrasi 8 membuat kelima tabel bersama dan semuanya berbagi `can_view_meeting`; memisahkannya hanya menggandakan aturan.
**Status:** migrasi 8-10 diterapkan manual di Supabase pratinjau pada 2026-12-02 dan diverifikasi (lihat `docs/SESSION_HANDOFF.md`). Migrasi 11 (perbaikan kerahasiaan audit izin akses) disiapkan dan diuji pada PostgreSQL dalam memori; **BELUM diterapkan di Supabase** dan menunggu persetujuan eksplisit. **Dependensi:** 00, 01, 02, 04 (`write_audit`).

| Objek | Keterangan |
|---|---|
| Tabel | `meeting_types`, `meetings`, `meeting_participants`, `meeting_agendas`, `meeting_access` |
| Fungsi hak | `can_view_meeting` (satu-satunya sumber keterlihatan), `can_create_meeting_at`, `can_manage_meeting`, `is_meeting_leader`, `org_node_unit`, `my_unit_ids` |
| Fungsi tulis | `meeting_create` (idempoten), `meeting_update` (row_version), `meeting_cancel`, `meeting_set_roster`, `meeting_set_attendance` |
| Direktori | `assignable_people`, `visible_people` (profil tetap hanya terbaca pemiliknya) |
| Audit izin akses | trigger `meeting_access_audit`: label audit = `meeting_label(klasifikasi, judul)`, yaitu "Rapat Rahasia" untuk rapat Rahasia (migrasi 11; sebelumnya judul asli bocor ke audit log); judul untuk Umum/Internal; label "Rapat" bila rapat sudah tidak ada; `klasifikasi` ditambahkan sebagai metadata aman |
| Izin | klien hanya SELECT (RLS); semua tulis lewat fungsi SECURITY DEFINER dengan `search_path` kosong dan identitas dari `auth.uid()` |

**Urutan migrasi:** `20261116000000_meeting_core_schema` → `20261117000000_meeting_mutations` → `20261118000000_meeting_directory` → `20261119000000_meeting_access_audit_neutral_label` (hanya mengganti isi fungsi `meeting_access_audit`; migrasi 8-10 tidak diubah).
**Verifikasi:** `verify.sql` (15 pemeriksaan struktur + 32 pemeriksaan perilaku: otorisasi, RLS, validasi, idempoten, versi, audit, Rahasia, termasuk 5 pemeriksaan audit izin akses dari migrasi 11). Tes regresi PGlite: `tests/db/meeting-access-audit.test.ts`.
**Persyaratan:** FR-005, FR-006, FR-017, PRD §5.1, §10, §15.1. **Keputusan interim (tidak diputuskan manajemen):** MW-1..MW-6 (peran pembuat, izin pembuat Rahasia, jendela kehadiran, penerapan, daftar pengguna, hosting), nomor rapat NULL (PRD §20.2 no.4), tanpa "sampai selesai" (#18), tanpa peserta tamu (N1).

## Migrasi 20261120000000_meeting_edit_roster

`meeting_save` (data rapat, peserta, agenda dalam satu transaksi) dan `meeting_save_roster` (keanggotaan + kehadiran), keduanya dengan versi yang diharapkan, hanya untuk rapat `dijadwalkan`. Alasan perubahan jadwal/klasifikasi disimpan di `meeting_change_history` (terlihat sesuai `can_view_meeting`), tidak di audit; audit memuat ID rapat tanpa isi. `meeting_update` dan `meeting_set_roster` lama dicabut dari klien. Acuan perilaku: Mode Demo (`updateMeeting`, `saveRoster`), diuji di `tests/db/meeting-parity.test.ts`. Belum ada: notifikasi, catatan ketidakhadiran, jam selesai terbuka, tampilan riwayat perubahan.

## Migrasi 20261121000000_meeting_conflict_code

`meeting_save`, `meeting_save_roster`, dan `meeting_cancel` melaporkan versi usang dengan SQLSTATE `YP001`, bukan `40001`: PostgREST mengulang `40001` sendiri sampai batas waktu gateway. Hanya kode galat yang berubah; `meeting_update` (tidak dapat dipanggil klien) tetap. Diuji di `tests/db/meeting-conflict-code.test.ts`. **Diterapkan di Supabase pratinjau pada 2026-12-03** (sidik jari ketiga fungsi sama dengan sumber). Aturan: fungsi yang dipanggil klien tidak boleh memakai `40001` atau `40P01` untuk konflik aplikasi.

## Migrasi 20261122000000_meeting_lifecycle

`meeting_advance` (dijadwalkan → berlangsung → selesai; pimpinan atau pengelola; versi yang diharapkan; audit tanpa isi) dan `meeting_save_roster` yang kini menerima pengisian kehadiran pada rapat berlangsung/selesai (keanggotaan tetap hanya saat dijadwalkan). Acuan: Mode Demo `advanceMeeting`, `saveRoster`. Diuji di `tests/db/meeting-lifecycle.test.ts`. **Diterapkan di Supabase pratinjau pada 2026-12-03** (sidik jari kedua fungsi sama dengan sumber).

## Migrasi 20261123000000_meeting_notetaker

`meeting_set_notetaker`: pengelola menetapkan, mengganti, atau menghapus notulis selama rapat belum dibatalkan (juga saat berlangsung/selesai); notulis baru menjadi peserta; versi yang diharapkan; audit tanpa nama. Acuan: Mode Demo `assignNotetaker`. Diuji di `tests/db/meeting-notetaker.test.ts`. **Diterapkan di Supabase pratinjau pada 2026-12-03** (sidik jari fungsi sama dengan sumber).
