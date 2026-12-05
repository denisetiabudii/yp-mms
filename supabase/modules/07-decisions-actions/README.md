# 07-decisions-actions — keputusan dan tindak lanjut

**Tujuan (PRD):** FR-008, FR-009, FR-010. Keputusan tersimpan di isi notulen (seperti Mode Demo); status keputusan diturunkan dari tindak lanjutnya. Tabel: `action_items`, `action_supporters`, `action_updates`, `action_notes`.

**Dependensi:** 05, 06, 08. **Status:** migrasi `20261202000000_action_items` dibuat dan diuji pada PostgreSQL dalam memori (`tests/db/workflow.test.ts`). **Diterapkan di Supabase pratinjau pada 2026-12-05** (persetujuan NEUHNG, konfirmasi E6GNAD) dan diverifikasi dengan akun uji nyata.

**Perilaku yang mengikuti Mode Demo tetapi masih keputusan terbuka:** tenggat lampau ditolak (N15); siapa verifikator (PRD 20.2 no.6); selesai wajib catatan atau bukti (PD-4); waktu selesai = saat diverifikasi (PD-15); catatan tanpa penugasan tidak dihitung (PD-3); tugas tanpa rapat terlihat CEO dan Direktur Unit.

**Perlu diketahui:** orang yang terlibat pada tugas dari rapat Rahasia melihat tugas itu (judul tugas) walau tidak dapat melihat rapatnya, sama dengan Mode Demo.

## 2026-12-05: remediation migrations (applied to the preview, each approved by the owner)

`20261206000000_authority_boundaries`: Super Admin has no meeting or task authority; direct instructions follow the PIC's organisation scope (this replaces "visible to CEO and Direktur Unit" above); progress notifies the verifier.
