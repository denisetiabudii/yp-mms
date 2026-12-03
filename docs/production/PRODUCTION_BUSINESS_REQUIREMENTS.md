# Kebutuhan Bisnis Produksi YP-MMS

Diturunkan dari: (1) PRD v1.0 asli, (2) alur Mode Demo yang sudah diselaraskan dengan PRD (`docs/demo-mode/PRD_ALIGNMENT_REPORT.md`), (3) keterbatasan demo (`docs/demo-mode/DEMO_CAPABILITY_LIMITATION_MATRIX.md`), (4) fondasi produksi yang ada (autentikasi, organisasi, administrasi pengguna, audit).

**Status dokumen:** kebutuhan, bukan implementasi. Tidak ada migrasi yang dijalankan. PRD masih draft, dan sepuluh keputusan manajemen di PRD §20.2 serta keputusan turunan belum disetujui (`UNRESOLVED_DECISIONS_REGISTER.md`).

**Sumber setiap baris** (jangan dicampur):

- **[PRD §n]** persyaratan eksplisit PRD.
- **[DEMO]** perilaku demo yang sudah ada; bukan otomatis persyaratan.
- **[DESAIN]** keputusan desain baru, perlu persetujuan.
- **[PUTUS]** bergantung pada keputusan terbuka.

Penomoran fase mengikuti urutan **dependensi teknis**, bukan kewajiban menyelesaikan semuanya sebelum pilot.

## P2: Manajemen rapat (PRD Phase 2)

| ID | Kebutuhan produksi | Sumber | Status |
|---|---|---|---|
| M-01 | Rapat punya ID unik dan nomor yang dapat dibaca manusia, dihasilkan atomik di database | [PRD §10 r1][DEMO] | Format: [PUTUS] PRD §20.2 #4 |
| M-02 | Rapat wajib punya judul, unit, tanggal, pimpinan, ≥1 agenda sebelum dijadwalkan | [PRD §10 r2] | Pasti |
| M-03 | Pembuat rapat: pengguna berwenang pada unit/departemen | [PRD §5, §7] | Siapa saja: [PUTUS] derived #11 |
| M-04 | Pimpinan, notulis, moderator, peserta adalah pengguna aktif. Implementasi demo saat ini **tidak membatasi menurut unit** (PRD tidak mendefinisikannya; belum diputuskan) | [PRD §7 tidak membatasi] | Batasan apa pun adalah aturan baru [PUTUS] PD-10, N18 |
| M-05 | Moderator opsional per rapat | [PRD §8.1] | Pasti |
| M-06 | Notulis dapat ditetapkan saat membuat rapat atau kemudian oleh pengelola, termasuk setelah rapat dimulai | [PRD §10 r3] | Pasti |
| M-07 | Klasifikasi Umum, Internal, Rahasia; izin akses eksplisit per rapat | [PRD FR-017, §15.1] | Jumlah tingkat: [PUTUS] PRD §20.2 #3 |
| M-08 | Rapat Rahasia tidak tampil di daftar, kalender, pencarian, jumlah, atau notifikasi bagi yang tidak berhak | [PRD §10 r11, §15.1, §18] | Pasti |
| M-09 | Peserta internal mengisi kehadiran sendiri; notulis melengkapi daftar hadir; pengelola menambah atau menghapus peserta | [PRD §5, §7, FR-006] | Daftar status: [PUTUS] PRD §20.2 #5; jendela waktu: [PUTUS] N4 |
| M-10 | Perubahan jadwal atau klasifikasi tercatat dengan alasan; peserta diberi tahu | [PRD FR-014, §16.1][DEMO] | — |
| M-11 | Pembatalan rapat dengan alasan; rapat batal tidak dihitung sebagai terlaksana | [PRD §14.3][DEMO] | — |
| M-12 | Peserta tanpa akun (tamu) didukung sebagai peserta, bukan pengguna | [DESAIN] arahan pemilik proyek; PRD §20.1 mengasumsikan akun individual | [PUTUS] N1 |
| M-13 | Lampiran rapat di penyimpanan privat dengan URL bertanda tangan | [PRD §4.1, §9, §15.2, Phase 2] | Jenis dan ukuran: [PUTUS] N6 |
| M-14 | Kalender: bulanan, mingguan, agenda; filter unit, departemen, jenis, status | [PRD FR-004] | Pasti |
| M-15 | Arsip dan pencarian: kata kunci, tanggal, unit, departemen, jenis, **peserta**, status; hanya yang boleh dilihat | [PRD FR-012] | Pasti |
| M-16 | Penghapusan memakai soft delete; hapus permanen hanya admin berwenang dan tercatat | [PRD §10 r12] | Kebijakan: [PUTUS] PD-8 |
| M-17 | Mulai dan selesai rapat dengan jam aktual dari server | [DEMO] Kontrol Mode Demo; PRD tidak mendefinisikan status | [PUTUS] N5 |

## P3: Keputusan dan tindak lanjut (PRD Phase 3)

| ID | Kebutuhan produksi | Sumber | Status |
|---|---|---|---|
| D-01 | Keputusan: rumusan, kategori, dasar/pertimbangan, **penanggung jawab keputusan**, status, perlu tindak lanjut | [PRD FR-008 Must, §8.1] | Kosakata kategori dan status: [PUTUS] PD-5 |
| D-02 | Keputusan yang memerlukan aksi wajib memiliki minimal satu action item | [PRD §10 r6] | **Kapan ditegakkan: [PUTUS] PD-1.** PRD tidak menjadikannya syarat persetujuan |
| D-03 | Action item dari keputusan, dari rapat, atau instruksi pimpinan | [PRD FR-009, §8.2 Sumber] | Siapa memberi instruksi langsung: PRD diam, [PUTUS] |
| D-04 | Wajib satu PIC utama dan deadline, kecuali **catatan tanpa penugasan** | [PRD §10 r7] | Perlakuan catatan: [PUTUS] PD-3 |
| D-05 | Pendukung boleh lebih dari satu; PIC bukan pendukung | [PRD §8.2][DEMO] | — |
| D-06 | **Deadline = tanggal dan waktu** (`timestamptz`) | [PRD §8.2] | Pasti |
| D-07 | Lima status saja: Belum dimulai, Berjalan, Menunggu verifikasi, Selesai, Dibatalkan. Perbaikan adalah aksi, bukan status | [PRD §8.2, §7] | Pasti |
| D-08 | Progres 0–100% sebagai informasi tambahan | [PRD §8.2] | Pasti |
| D-09 | PIC hanya mengubah progres tugasnya atau yang dalam scope-nya | [PRD §10 r8] | Pasti |
| D-10 | Status Selesai memerlukan catatan hasil dan/atau bukti **sesuai kebijakan unit** | [PRD §10 r9] | Kebijakan per unit: [PUTUS] PD-4 |
| D-11 | Verifikator memeriksa bukti: menandai selesai atau meminta perbaikan; verifikator bukan PIC | [PRD §7][DEMO] | Siapa verifikator: [PUTUS] PRD §20.2 #6 |
| D-12 | Perubahan deadline atau PIC wajib mencatat alasan dan aktor | [PRD §10 r10][DEMO] | "Setelah disetujui" ambigu |
| D-13 | Riwayat tugas: status, deadline, PIC, komentar, bukti | [PRD §8.2] | Pasti |
| D-14 | Terlambat = belum selesai dan deadline lebih kecil dari waktu saat ini, dihitung di server | [PRD §14.3] | Pasti |
| D-15 | Tepat waktu = selesai pada atau sebelum deadline, sampai tingkat jam | [PRD §14.3] | Momen "selesai": [PUTUS] PD-15 |
| D-16 | Tugas yang baru dimasukkan setelah tenggatnya berlalu dapat dicatat bila kebijakan mengizinkan | [DESAIN] | [PUTUS] N15 |
| D-17 | Bukti berupa lampiran, tautan, atau catatan | [PRD §8.2] | Berkas: [PUTUS] N6 |

## P4: Persetujuan dan akuntabilitas (PRD Phase 4)

| ID | Kebutuhan produksi | Sumber | Status |
|---|---|---|---|
| A-01 | Notulis menyimpan draf dan mengirim untuk ditinjau | [PRD §7, FR-007] | — |
| A-02 | Pimpinan rapat menyetujui, menolak, atau meminta revisi dengan komentar; setiap versi dan komentar tersimpan | [PRD FR-011, §7] | Rantai persetujuan: [PUTUS] PRD §20.2 #2 |
| A-03 | Notulen yang disetujui read-only; perubahan lewat amandemen dengan jejak versi | [PRD §10 r5, §18] | Versi mana resmi saat amandemen: [PUTUS] N3 |
| A-04 | Draf dapat diedit oleh notulis/pengguna berwenang | [PRD §10 r4] | Siapa lagi: [PUTUS] PD-6 |
| A-05 | Pengesahan: status, pemberi persetujuan, waktu, riwayat revisi | [PRD §8.1] | Pasti |
| A-06 | Audit mencatat aktor, aktivitas, objek, `entity_id`, waktu, metadata sumber aman, nilai lama/baru, alasan | [PRD FR-016, §15.3] | Kolom: [PUTUS] PD-11 |
| A-07 | Audit tidak dapat diubah pengguna biasa; tidak memuat sandi, token, rahasia | [PRD §15.2, §15.3] | Pasti |
| A-08 | Entri audit rapat Rahasia tidak membocorkan judul kepada yang tidak berhak | [DESAIN] | [PUTUS] N9 |
| A-09 | Notifikasi: undangan, perubahan jadwal, pengingat rapat, notulen menunggu atau dikembalikan, tugas baru, deadline mendekat, terlambat, bukti menunggu verifikasi, disetujui selesai | [PRD §16.1] | In-app vs email: [PUTUS] PRD §20.2 #8 |
| A-10 | Notifikasi tidak memuat judul rapat Rahasia untuk yang tidak berhak | [DESAIN] | [PUTUS] N9 |
| A-11 | **Riwayat penugasan organisasi** dipertahankan | [PRD §19] | Bentuk: [PUTUS] PD-2 |
| A-12 | Peran dan scope pengguna berubah tercatat di audit | [PRD §5.1] | Sudah ada |

## Lintas proses

| ID | Kebutuhan | Sumber | Status |
|---|---|---|---|
| X-01 | Default deny; akses lewat role, scope, penugasan, atau izin eksplisit | [PRD §5.1] | Pasti |
| X-02 | RLS aktif pada semua tabel yang terpapar klien; validasi ulang di server; secret tidak ke browser | [PRD §9, §11.1, §15.2] | Pasti |
| X-03 | Proteksi IDOR: setiap permintaan memeriksa hak pada objek | [PRD §15.2] | Pasti |
| X-04 | Uji akses lintas unit, departemen, dan rapat Rahasia sebelum peluncuran | [PRD §15.2, §18] | Pasti |
| X-05 | Migrasi SQL berversi, tidak ada perubahan manual tanpa dokumentasi; lingkungan dev, staging, production terpisah | [PRD §11.1] | Saat ini migrasi 1–7 dipasang manual |
| X-06 | Backup berkala dan uji pemulihan | [PRD §9, §19] | Paket Supabase belum diverifikasi |
| X-07 | Minimal dua admin terotorisasi | [PRD §19] | Saat ini satu |
| X-08 | Responsif desktop, tablet, smartphone; aksesibilitas dasar | [PRD §9, §18] | — |
| X-09 | Dashboard menghitung metrik sesuai definisi §14.3; cohort completion konsisten | [PRD §14.3] | Cohort: [PUTUS] PD-13 |
| X-10 | Ekspor notulen dan laporan ke PDF; CSV bila perlu; ekspor tercatat | [PRD FR-015] | PDF "MVP+" (§16) |
| X-11 | Demo tidak menulis data ke produksi dan tidak bergantung pada Supabase | [DESAIN] arahan pemilik proyek | Pasti |
| X-12 | Produksi tidak memakai data dummy sebagai data nyata | [DESAIN] arahan pemilik proyek | Pasti |
| X-13 | Stack: Zod, React Hook Form, Recharts | [PRD §11] | Belum terpasang: [PUTUS] PD-12 |

## Aturan demo yang BUKAN kebutuhan PRD

Tidak boleh dibawa ke produksi tanpa keputusan:

| Aturan demo | Catatan |
|---|---|
| Peserta, pimpinan, notulis harus dari unit rapat (A7 lama) | **Dicabut dari demo.** PRD §7 tidak membatasi |
| Persetujuan notulen ditahan sampai tindak lanjut ada | **Dicabut dari demo.** Ditandai saja |
| Status "perlu perbaikan" (usulan spesifikasi) | PRD §8.2 menetapkan lima status |
| Tenggat lampau selalu ditolak | Penyederhanaan demo; N15 |
| Persetujuan oleh pimpinan rapat saja, satu langkah | Asumsi A2/A6; PRD §20.2 #2 terbuka |
| Rapat "Sampai Selesai" tanpa jam akhir | Hanya di demo; derived #18 |
| Tombol mulai dan selesai rapat | Hanya di demo; N5 |
| Hibah akses otomatis untuk pembuat rapat Rahasia | Asumsi demo; derived D10 |
| Tugas tanpa rapat terlihat oleh semua CEO dan direktur unit | Penyederhanaan demo; produksi mengikuti scope |

## Pengelompokan menurut kepastian

- **Pasti dari PRD** (dapat dirancang sekarang): M-02, M-05, M-06, M-08, M-14, M-15, D-06 sampai D-09, D-13, D-14, A-01, A-05, A-07, A-11 (adanya), X-01 sampai X-04.
- **Dapat dirancang, parameter menunggu keputusan:** M-01, M-07, M-09, D-01, D-10, D-11, A-02, A-03, A-09.
- **Memblokir bagian tertentu:** PD-1 (gerbang tindak lanjut), PD-2 (bentuk riwayat penugasan), PRD §20.2 #2, #4, #6.

## Keamanan, pemantauan, dan respons insiden (kebutuhan turunan, ditambahkan 2 Desember 2026)

Bukan kebutuhan PRD asli; diturunkan dari simulasi keamanan Mode Demo dan **menunggu persetujuan** pemilik proyek. Bahasa kebutuhan: "harus dapat dibuktikan", bukan "mendeteksi semua serangan".

- SK-1. Peristiwa keamanan (penolakan otorisasi, kegagalan login beruntun, perubahan peran/hak, ekspor, percobaan menyentuh audit) dicatat terstruktur dan terpisah dari audit bisnis.
- SK-2. Ada salinan log keamanan dan audit di luar basis data yang sama, dengan pemeriksaan bahwa pipeline pengirimannya hidup.
- SK-3. Super Admin dan personel IT/keamanan menerima peringatan untuk kejadian berkeparahan tinggi; saluran dan jam respons ditetapkan.
- SK-4. Status insiden (baru, diakui, diselidiki, terkendali, selesai, positif palsu) dicatat dengan siapa dan kapan; mengakui tidak dianggap mitigasi.
- SK-5. Super Admin tidak otomatis melihat isi rapat rahasia; peristiwa keamanan tidak memuat isi rapat.
- SK-6. Respons yang memerlukan DBA/IT-Security (pembekuan akun di tingkat basis data, pengamanan bukti, pemulihan) memiliki runbook dan penanggung jawab.
- SK-7. Klaim kemampuan deteksi hanya boleh dibuat untuk skenario yang telah diuji pada lingkungan nyata.
