# Laporan Simulasi Serangan Keamanan (Mode Demo)

Tanggal: 2 Desember 2026. Status: diimplementasikan pada Mode Demo; belum ada perubahan Supabase, migrasi, atau deploy.

## 1. Tujuan dan batas klaim

Simulasi ini membuat **deteksi, bukti, kegagalan pencatatan, titik buta pemantauan, dan respons insiden** terlihat dan dapat diuji sebelum produksi.

Simulasi ini **bukan** alat uji penetrasi, **bukan** pemantauan infrastruktur nyata, dan **tidak membuktikan** bahwa YP-MMS mendeteksi serangan apa pun. Tidak ada muatan eksploit, tidak ada serangan nyata, tidak ada permintaan ke Supabase. Seluruh peristiwa berlabel **SIMULATED EVENT**. Alamat penyerang memakai blok dokumentasi RFC 5737 (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24) atau teks fiktif.

Rujukan konseptual: OWASP Top 10:2025, MITRE ATT&CK Enterprise, panduan pemantauan dan respons insiden CISA. Judul OWASP A01, A09, A10 diverifikasi pada situs resmi; pemetaan A02-A08 dan nama teknik MITRE **perlu diverifikasi** terhadap versi resmi sebelum dipakai pada dokumen formal.

## 2. Cara mengakses dan memakai

- Masuk ke Mode Demo sebagai **Demo Super Admin**, buka menu **Administrasi → Simulasi Keamanan** (`/demo/security`).
- Menu dan halaman hanya untuk Super Admin dan hanya di Mode Demo. Peran lain mendapat "Akses ditolak" (termasuk lewat URL langsung). Produksi tidak memuat menu ini.
- Tab: Ringkasan · Skenario · Kampanye · Insiden & peristiwa · Cakupan & kemampuan.
- **Skenario**: buka daftar, pilih kondisi simulasi (bawaan skenario atau preset), tekan "Jalankan simulasi".
- **Kampanye**: tujuh tahap berurutan (akses awal → autentikasi mencurigakan → penemuan sumber daya → eskalasi hak → perusakan audit → eksfiltrasi → respons insiden), tiap tahap dengan kondisi berbeda.
- **Insiden**: pilih insiden untuk melihat hasil per lapisan, garis waktu, bukti tersedia/hilang, panduan respons, serta mengakui, menyelidiki, menandai terkendali/selesai/positif palsu, mencatat, dan eskalasi ke DBA atau IT-Security (hanya tercatat; tidak ada pesan terkirim).
- Data tersimpan pada Zustand + LocalStorage yang sama dengan Mode Demo, terpisah dari **Audit Log bisnis** (`db.audit`). Perintah keamanan tidak pernah menulis ke audit bisnis.

## 3. Model dan hasil

Hasil per skenario: **A** terdeteksi dan diblokir · **B** terdeteksi tetapi pencatatan normal gagal (saluran independen ditampilkan) · **C** kemungkinan kontrol dilewati · **D** integritas audit terkompromi · **E** titik buta (tidak pernah ditampilkan sebagai blokir) · **F** dugaan kompromi berhasil · **G** terdeteksi saja. Prioritas penilaian: D > E > F > C > B > A > G.

Aturan kejujuran mesin evaluasi:
1. Mode **kondisi saat ini**: hanya kemampuan yang benar-benar ada pada produksi (status `supported`/`partial`) yang dapat memblokir atau mendeteksi. Pemantauan independen belum ada, sehingga tidak pernah mendeteksi.
2. Mode **hipotesis**: kontrol yang belum ada (`not_implemented`/`unknown`) dianggap berfungsi, tetapi hasilnya ditandai basis **HIPOTESIS**. Kemampuan `not_supported` (lapisan memang tidak dapat mengamati) tidak pernah dianggap ada.
3. Diblokir tetapi tidak meninggalkan peristiwa dinilai **titik buta (E)**, bukan keberhasilan.
4. "Pengetahuan simulator" (apakah serangan sebenarnya berhasil) dipisahkan dari apa yang dapat dilihat sistem nyata; atribusi pelaku tidak disimpulkan.

Model peristiwa keamanan terpisah dari audit bisnis: `event_id, incident_id, timestamp, severity, category, source_layer, detection_source, actor_reference, affected_user, affected_role, target_resource, operation_type, outcome, detection_confidence, evidence_status, normal_audit_status, independent_log_status, investigation_status, correlation_id, technical_context, recommended_response, created_at, acknowledged_at, resolved_at` (camelCase pada kode), ditambah `simulated`, `scenarioId`, `stepIndex`, `basis`. Kata sandi, token mentah, dan rahasia disamarkan (`redact`) pada catatan dan konteks.

Status insiden: Baru, Diakui, Diselidiki, Terkendali, Selesai, Positif palsu. **Diakui bukan mitigasi**: tidak mengisi waktu selesai dan tidak mengubah status menjadi terkendali.

## 4. Tiga puluh skenario

| Kelompok | ID | Skenario |
|---|---|---|
| A Autentikasi | SEC-01 s.d. 06 | Brute-force; password spraying; pola login mencurigakan; dugaan kredensial dicuri; penyalahgunaan sesi/token; kegagalan pencabutan sesi |
| B Otorisasi | SEC-07 s.d. 12 | Akses rapat departemen lain; IDOR/BOLA; staf mencoba operasi Manager/Super Admin; eskalasi hak; panggilan API/RPC langsung; upaya melewati otorisasi server |
| C Basis data/aplikasi | SEC-13 s.d. 19 | SQL injection; RPC mencurigakan; pembacaan abnormal; modifikasi massal; penghapusan tanpa wewenang; miskonfigurasi DB; kegagalan RLS |
| D Audit/pemantauan | SEC-20 s.d. 25 | Ubah audit; hapus audit; nonaktifkan pencatatan audit; kegagalan pencatatan keamanan; pipeline terputus; perubahan konfigurasi keamanan |
| E Data/ketersediaan | SEC-26 s.d. 30 | Eksfiltrasi; ekspor massal; DoS; kehabisan sumber daya; rantai pasok |

Setiap profil memuat: ID, kategori, OWASP, MITRE, severity, sumber penyerang (fiktif), komponen sasaran, sumber daya basis data, deskripsi, metode deteksi, perilaku bertahan yang diharapkan, kemampuan per lapisan (aplikasi, basis data, pemantauan independen; dapat mengamati, pencegahan, deteksi, sinyal, batasan), apakah audit bisnis terpengaruh, panduan respons (otomatis / tindakan admin / perlu DBA-IT-Security), dan batasan.

## 5. Kemampuan produksi yang diverifikasi (hanya-baca, 2 Desember 2026)

Dinyatakan apa adanya; fitur yang tersedia di Supabase **tidak** dianggap aktif.

| Area | Temuan | Status |
|---|---|---|
| Pembatasan login | 3 gagal/15 menit per email (hash); gagal-terbuka bila RPC throttle error | Sebagian |
| Rute default-deny dan sesi | proxy.ts menolak anonim, akun nonaktif, sesi dicabut | Didukung |
| Pemeriksaan peran admin | `adminContext()` dan `is_super_admin()` pada RPC | Didukung |
| Peristiwa keamanan terstruktur | Hanya `console.error`; retensi log Vercel tidak diketahui | Belum diimplementasikan |
| RLS | Aktif pada 7 tabel live | Didukung |
| RLS rapat (`can_view_meeting`) | Migrasi 8 belum diterapkan di live | Belum diimplementasikan |
| Audit log tahan-ubah | Trigger menolak UPDATE/DELETE/TRUNCATE; pemilik dapat mematikan; tidak kriptografis | Sebagian |
| pgaudit | Tersedia, **belum dipasang**, `pgaudit.log=none` | Belum diimplementasikan |
| Log statement | `log_statement=ddl`; connections/disconnections off; `log_min_duration_statement` off | Sebagian |
| pg_stat_statements | Terpasang, agregat tanpa atribusi pengguna | Sebagian |
| Batas waktu kueri | `statement_timeout`=120 detik | Sebagian |
| Perlindungan kata sandi bocor (Auth) | Nonaktif menurut advisor | Belum diimplementasikan |
| Log terpadu Supabase | Tampak postgres_logs dan pgbouncer_logs; edge/Auth tidak tampak; retensi menurut paket | Tidak diketahui |
| Cadangan dan pemulihan teruji | Belum diverifikasi | Tidak diketahui |
| Pemindaian dependensi | Tidak diperiksa | Tidak diketahui |
| Pemantauan independen/SIEM, peringatan, detak jantung pipeline | Belum ada | Belum diimplementasikan |

## 6. Matriks cakupan (ringkas)

Matriks lengkap 30 baris ada di tab "Cakupan & kemampuan" dan dihitung dari katalog kemampuan produksi, **bukan** dari hasil simulasi (menjalankan simulasi tidak mengubah sel apa pun; dibuktikan tes). Kolom: Ancaman | Deteksi aplikasi | Deteksi basis data | Pemantauan independen | Bukti | Respons. Nilai: Didukung / Sebagian / Tidak didukung / Belum diimplementasikan / Tidak diketahui (perlu verifikasi).

Kesimpulan yang dapat dipertanggungjawabkan: pencegahan akses admin tidak sah, penguncian login dasar, dan RLS pada tabel yang ada **sudah ada**; hampir seluruh **deteksi, pencatatan peristiwa keamanan, pemantauan independen, dan peringatan belum ada**. Skenario penguncian pada kondisi saat ini sebagian besar berakhir sebagai titik buta (E) atau dugaan kompromi (F).

## 7. Arsitektur produksi: empat lapisan yang berbeda

1. **Tingkat aplikasi**: pencatatan penolakan otorisasi, kegagalan login, pola akses; penghitung dan ambang; peristiwa keamanan terstruktur ke tabel/saluran terpisah dari audit bisnis.
2. **PostgreSQL/Supabase**: pgaudit (perlu keputusan dan pemasangan), `log_statement`, log koneksi, trigger audit, linter keamanan. Pemilik tabel dan peran berhak tinggi tetap dapat memanipulasi apa pun di basis data yang sama.
3. **Pemantauan independen (di luar basis data yang sama)**: penyimpanan log terpisah (log drain/SIEM), salinan audit dengan hash berantai, detak jantung pipeline (dead-man's switch). Tanpa lapisan ini, penghapusan audit oleh peran berhak tidak dapat dibuktikan.
4. **Peringatan eksternal dan respons insiden**: saluran peringatan ke personel, runbook, pelatihan, eskalasi DBA/IT-Security. Mode Demo tidak dapat menjalankan penahanan nyata.

Detail dan keputusan terbuka: `docs/production/PRODUCTION_DATA_ARCHITECTURE.md` §11 dan `docs/production/UNRESOLVED_DECISIONS_REGISTER.md` bagian G.

## 8. Ancaman yang hanya disimulasikan

Seluruh 30 skenario hanya disimulasikan. Tidak ada yang dijalankan terhadap sistem nyata. Skenario yang hasilnya bergantung pada kontrol yang belum ada pada produksi (mis. SEC-02, 03, 04, 05, 07, 08, 15, 24, 26) hanya menghasilkan deteksi pada mode hipotesis dan selalu berlabel HIPOTESIS.

## 9. Keterbatasan

- Hasil simulasi adalah model keputusan, bukan pengukuran. Tidak ada yang membuktikan produksi akan berperilaku sama.
- Tabel kemampuan per skenario adalah penilaian berdasarkan kode dan konfigurasi pada tanggal verifikasi; perlu ditinjau ulang bila konfigurasi berubah.
- Akses dan retensi log Vercel/Supabase, kemampuan WAF/rate limit paket hosting, dan pengaturan Auth (di luar koneksi basis data) belum terbukti.
- Mode Demo tidak dapat mengeksekusi penahanan nyata, mengirim peringatan, atau menyimpan bukti di luar LocalStorage.

## 10. Notifikasi insiden untuk Super Admin (ditambahkan 2 Desember 2026)

Insiden keamanan simulasi kini muncul pada halaman Notifikasi yang sudah ada (tab "Keamanan" dan lencana header), hanya untuk Demo Super Admin, bertanda SIMULATED EVENT. Satu notifikasi per insiden (ID `keamanan:<incidentId>`); pengulangan identik selama insiden terbuka digabung. Tautan membuka `/demo/security?incident=<id>`. Status baca terpisah dari status insiden. Notifikasi tidak dikirim ke luar aplikasi. Arsitektur produksi: `docs/production/SECURITY_NOTIFICATION_ARCHITECTURE.md`.
