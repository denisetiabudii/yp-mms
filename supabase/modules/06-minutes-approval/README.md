# 06-minutes-approval — notulen dan persetujuan (BELUM diimplementasikan)

**Tujuan (PRD):** notulen per rapat dengan versi, alur tinjau/setujui/tolak, riwayat peristiwa. **Status di basis data: tidak ada migrasi.** Demo Mode memuat alurnya (Zustand) sebagai referensi bisnis, bukan bukti produksi.
**Dependensi:** 05-meetings (+ keputusan terbuka: alur persetujuan PRD §20.2 no.2). **Objek yang direncanakan:** `minutes`, `minute_versions`, `minute_events`, fungsi `minute_submit/review/approve`.
**Verifikasi:** `verify.sql` melaporkan NOT VERIFIED. **Persyaratan:** FR-007, FR-009, PRD §10 (aturan notulen). Lihat `docs/production/PRODUCTION_BUSINESS_REQUIREMENTS.md` dan `PRODUCTION_DATA_ARCHITECTURE.md`.
