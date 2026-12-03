# 08-notifications — notifikasi (BELUM diimplementasikan)

**Tujuan (PRD):** notifikasi dalam aplikasi untuk undangan, perubahan, pengingat, tugas; status baca per pengguna. **Status: tidak ada migrasi** (aplikasi produksi masih menurunkan notifikasi dari data prototipe; Demo Mode menurunkannya dari state demo).
**Dependensi:** 05, 07, dan peristiwa asal. **Arsitektur peringatan keamanan:** `docs/production/SECURITY_NOTIFICATION_ARCHITECTURE.md` (tidak boleh bergantung hanya pada basis data yang sama). **Keputusan terbuka:** email vs dalam aplikasi (PRD §20.2 no.8), SM-3, SM-9, SM-10.
**Verifikasi:** NOT VERIFIED. **Persyaratan:** FR-014, PRD §16.
