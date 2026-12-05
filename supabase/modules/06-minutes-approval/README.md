# 06-minutes-approval — notulen (draf) dan persetujuan (persetujuan BELUM ada)

**Isi (migrasi 20261125000000):** `meeting_minutes` (satu per rapat, `row_version`), `minute_events` (hanya-tambah), `minute_save_draft`. Acuan: Mode Demo.
**Aturan:** terlihat sesuai keterlihatan rapat; hanya notulis yang sedang ditugaskan menyimpan; rapat tidak dibatalkan; versi usang ditolak (`YP001`); audit tanpa isi.
**Belum ada:** pengajuan, versi notulen (Demo membuatnya saat pengajuan), tinjauan, persetujuan, amandemen, keputusan sebagai data terpisah.
**Verifikasi:** `verify.sql`; tes `tests/db/minute-drafts.test.ts`. **Persyaratan:** FR-007, PRD §10.

**Status (alur persetujuan juga sudah diterapkan, lihat bawah):** migrasi 20261125000000 diterapkan di Supabase pratinjau pada 2026-12-05 (sidik jari fungsi sama dengan sumber; diperiksa baca-saja).

## Migrasi 20261201000000_minute_workflow

Pengajuan, tinjauan (setujui, minta revisi, tolak), versi, dan amandemen; aturan sama dengan Mode Demo (`submitMinute`, `reviewMinute`, `startMinuteAmendment`). Diuji di `tests/db/workflow.test.ts`. **Diterapkan di Supabase pratinjau pada 2026-12-05** (persetujuan WD7PXM) dan diverifikasi dengan akun uji nyata.
