# 08-notifications — notifikasi dalam aplikasi

**Isi (migrasi 20261124000000):** tabel `notifications` dan `notification_reads`; `notify_meeting` (internal); `notifications_set_read`; lima fungsi rapat disisipi pemanggilan notifikasi sehingga ditulis dalam transaksi yang sama. Acuan: Mode Demo.
**Peristiwa:** undangan (buat, peserta baru, notulis ditetapkan), jadwal/tempat berubah, pembatalan. Pelaku tidak diberi tahu. Pengingat "rapat hari ini/besok" diturunkan aplikasi saat dibaca.
**Akses:** hanya penerima, dan hanya selama rapatnya masih terlihat olehnya. Klien hanya membaca.
**Belum ada:** notifikasi notulen (tahap pengajuan), tugas, email/push. Peringatan keamanan terpisah (`docs/production/SECURITY_NOTIFICATION_ARCHITECTURE.md`).
**Verifikasi:** `verify.sql`; tes `tests/db/notifications.test.ts`.

**Status:** migrasi 20261124000000 diterapkan di Supabase pratinjau pada 2026-12-05 (sidik jari fungsi sama dengan sumber; diperiksa baca-saja).

## Notifikasi tugas (di migrasi 20261202000000_action_items, modul 07)

Menambah jenis `tugas-baru`, `verifikasi`, `tugas-selesai`, kolom `action_id`, dan kunci baca pengingat turunan. **Diterapkan di Supabase pratinjau pada 2026-12-05** (persetujuan NEUHNG, konfirmasi E6GNAD) dan diverifikasi dengan akun uji nyata.
