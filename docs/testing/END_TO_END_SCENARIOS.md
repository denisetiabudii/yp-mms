# Skenario Uji End-to-End (Mode Demo)

Enam skenario praktis memakai akun demo dan aturan bisnis yang berlaku. Hasil aktual dan status **belum diisi** (untuk Anda).
Akun dan kata sandi: lihat `docs/testing/MANUAL_UAT_CHECKLIST.md` (bagian "Data uji dan akun") atau `docs/demo-mode/README.md`.

**Sebelum mulai:** buka `/demo/login` dengan Mode Demo aktif dan data **versi 2** (Reset Data Demo bila perlu). Tanggal simulasi
tetap **10 Nov 2026** (bukan tanggal komputer). Beri judul rekaman uji awalan `UJI-`. Setelah satu skenario selesai dan Anda
ingin mengulang dari awal, lakukan **Reset Data Demo**.

> Alur ini hanya berlaku di Mode Demo. Halaman produksi belum menjalankan alur ini terhadap database.

## Ringkasan eksekusi

| Skenario | Tanggal | Penguji | Status (Lulus/Gagal/Terblokir) | Cacat (ID kasus UAT) |
|---|---|---|---|---|
| S1 Siklus rapat lengkap | | | | |
| S2 Notulen dikembalikan untuk revisi | | | | |
| S3 Verifikasi action item | | | | |
| S4 Role dan cakupan organisasi | | | | |
| S5 Keamanan pencarian | | | | |
| S6 Tema dan responsif | | | | |

Urutan disarankan: **S4 → S5** (P0) → **S1 → S2 → S3** (P1) → **S6** (P3).

---

## S1 — Siklus rapat lengkap (P1)

**Tujuan:** memastikan satu rapat mengalir dari pembuatan sampai tugas selesai, dan semua halaman ikut berubah.
**Akun:** Demo Manager (pembuat), Demo Staff (peserta/PIC), Demo Notulis, Demo Pimpinan Rapat (pimpinan, persetujuan, verifikator), Demo CEO dan Demo Super Admin (pemeriksa).
**Prasyarat:** data versi 2 baru di-reset; catat angka awal dasbor Demo Manager: "Rapat Hari Ini", "Menunggu Persetujuan", "Notulen Disetujui", "Tindak Lanjut Berjalan".
**Data uji:** judul `UJI-S1 Evaluasi Program`; unit LAZ Yuk Peduli, departemen Program; 17 Nov 2026, 08:00, Tentukan Jam Selesai 10:00; Luring `Ruang Program`; pimpinan Demo Pimpinan Rapat; notulis Demo Notulis; peserta Demo Staff; agenda `Evaluasi program berjalan` (pemilik Demo Manager).

| No | Akun | Langkah | Hasil diharapkan | Hasil aktual |
|---|---|---|---|---|
| 1 | Demo Manager | Login → Rapat → **Buat Rapat** | Form terbuka (tombol hanya tampil untuk role pengelola) | |
| 2 | Demo Manager | Isi data uji; pilih unit dahulu, buka akordeon **Program**, centang Demo Staff; **Simpan Rapat** | "Rapat berhasil dibuat"; nomor `YP/LAZ/PRG/…/XI/2026` | |
| 3 | Demo Manager | Rapat → cari `UJI-S1`; buka Kalender → 17 Nov | Muncul di daftar (Dijadwalkan) dan kalender tanggal 17; klik membuka detail yang benar | |
| 4 | Demo Staff | Login → Notifikasi | Ada undangan `UJI-S1…` belum dibaca; klik → detail rapat; ditandai dibaca | |
| 5 | Demo Super Admin | Audit Log | Ada entri "Buat" Rapat oleh Demo Manager dengan role **Manager** | |
| 6 | Demo Manager | Detail rapat → panel Kontrol Mode Demo → **Mulai rapat** → **Selesaikan rapat** | Status Berlangsung lalu Selesai | |
| 7 | Demo Manager | Manajemen Peserta Rapat → rapat uji → Demo Staff = **Hadir** → simpan | Kehadiran tersimpan | |
| 8 | Demo Notulis | Notulen → `UJI-S1` → isi pembahasan agenda, kesimpulan; tambah keputusan `UJI-S1 Perbarui jadwal layanan` (centang perlu tindak lanjut); **Simpan draft** lalu **Kirim untuk review** | Status Menunggu Tinjauan (v1) | |
| 9 | Demo Pimpinan Rapat | Notifikasi → "Notulen menunggu review" → buka. **Jangan klik Setujui**: notulen ini dipakai pada skenario revisi di bawah | Notulen terbuka; tombol Setujui, Minta revisi, dan Tolak tersedia | |
| 10 | Demo Pimpinan Rapat | Tindak Lanjut → **Buat Tindak Lanjut** → rapat uji, keputusan `UJI-S1 Perbarui jadwal layanan`; judul `UJI-S1 Perbarui jadwal`; PIC Demo Staff; verifikator Demo Pimpinan Rapat; deadline 20 Nov 2026; **Simpan Tindak Lanjut** | Tugas `AI-…` dibuat | |
| 11 | Demo Pimpinan Rapat | Kembali ke notulen → **Setujui** | Status Disetujui, terkunci hanya-baca | |
| 12 | Demo CEO | Dasbor | "Notulen Disetujui" bertambah 1; Keputusan Rapat memuat `UJI-S1 Perbarui jadwal layanan` berstatus Dalam tindak lanjut (CEO tidak menerima notifikasi baru: notifikasi persetujuan hanya untuk notulis dan peserta) | |
| 13 | Demo Staff | Tindak Lanjut → tugas `UJI-S1 Perbarui jadwal` → status Berjalan, progres 40% → **Simpan progres** | Progres tersimpan | |
| 14 | Demo Staff | Progres 100%, isi bukti `Tautan: https://contoh.test/bukti`, **Ajukan verifikasi** | Status Menunggu verifikasi | |
| 15 | Demo Pimpinan Rapat | Notifikasi "menunggu verifikasi" → tugas → **Verifikasi selesai** | Status Selesai; tanggal selesai terisi | |
| 16 | Demo Manager | Dasbor | "Notulen Disetujui" +1 dan statistik penyelesaian tugas berubah dibanding angka awal; Laporan → Rekap Rapat/Keputusan/Action Item memuat rekaman uji | |
| 17 | Demo Manager | Header → cari `UJI-S1` (dari halaman mana pun) | Saran: Rapat, Notulen, Keputusan, Tindak lanjut; Enter membuka rapat | |
| 18 | Demo Manager | Halaman Rapat → ketik `UJI` di kolom cari halaman | Hanya rapat yang tersaring; tidak berpindah halaman | |
| 19 | Demo Super Admin | Audit Log | Urutan entri: Buat Rapat, Ubah (mulai, selesai), Buat/Ubah Notulen, Ajukan, Buat Action item, Setujui, Ubah/Ajukan/Verifikasi tugas; setiap entri memuat pelaku dan **role saat aksi** | |
| 20 | Semua | F5 pada tiap halaman | Semua data tetap ada | |

**Status:** ☐ Belum Diuji ☐ Lulus ☐ Gagal ☐ Terblokir  **Catatan:** 

---

## S2 — Notulen dikembalikan untuk revisi (P1)

**Tujuan:** menguji pengembalian, revisi, versi, dan notifikasi.
**Akun:** Demo Notulis, Demo Pimpinan Rapat.
**Prasyarat:** data awal. Notulen uji: gunakan notulen yang sudah ada `Evaluasi Layanan Donatur` (status Menunggu Tinjauan, pimpinan Demo Pimpinan Rapat, notulis Demo Notulis) — atau rapat `UJI-` dari S1 bila Anda belum menyetujuinya.

| No | Akun | Langkah | Hasil diharapkan | Hasil aktual |
|---|---|---|---|---|
| 1 | Demo Pimpinan Rapat | Notulen → `Evaluasi Layanan Donatur` → kolom komentar kosong → **Minta revisi** | Ditolak: komentar wajib | |
| 2 | Demo Pimpinan Rapat | Isi komentar `Lengkapi rekomendasi dan penanggung jawab` → **Minta revisi** | Status Revisi; riwayat mencatat komentar | |
| 3 | Demo Notulis | Notifikasi | Ada notifikasi revisi dengan isi komentar; klik membuka notulen | |
| 4 | Demo Notulis | Edit rekomendasi → **Kirim untuk review** | Status Menunggu Tinjauan; **versi baru** (v2); versi 1 tetap tersimpan | |
| 5 | Demo Pimpinan Rapat | Buka notulen → lihat riwayat versi | v1 dan v2 terlihat; v1 dapat dibuka hanya-baca | |
| 6 | Demo Pimpinan Rapat | **Tolak** tanpa komentar; lalu dengan komentar | Tanpa komentar ditolak; dengan komentar status Ditolak; notulis dapat menyunting lagi | |
| 7 | Demo Super Admin | Audit Log | Entri "Minta revisi", "Ajukan", "Tolak" dengan pelaku dan role benar | |

*(Catatan: **Setujui** TIDAK ditahan oleh keputusan "perlu tindak lanjut" yang belum punya action item (PRD §7 menempatkan persetujuan sebelum penetapan tindak lanjut; PRD §10 hanya mewajibkan keputusan itu punya action item). Bila notulen disetujui dengan keputusan seperti itu, muncul pemberitahuan dan keputusan ditandai "Belum ada tindak lanjut" di daftar Keputusan. Pada seed, tugas untuk keputusan kedua berstatus Dibatalkan, jadi keputusan itu ditandai. Skenario ini sengaja tidak menyetujui notulen agar langkah revisi dapat dilanjutkan.)*

**Status:** ☐ Belum Diuji ☐ Lulus ☐ Gagal ☐ Terblokir  **Catatan:** 

---

## S3 — Verifikasi action item (P1)

**Tujuan:** menguji pengiriman bukti, pengembalian, dan penyelesaian, serta pembatasan PIC/verifikator.
**Akun:** Demo Staff (PIC), Demo Pimpinan Rapat (verifikator), Demo Manager (pengelola).
**Prasyarat:** buat tugas baru `UJI-S3 Rapikan arsip` dari rapat selesai yang punya keputusan (mis. `[DEMO] Evaluasi Bulanan Unit LAZ`) dengan PIC Demo Staff dan verifikator Demo Pimpinan Rapat, deadline 20 Nov 2026.

| No | Akun | Langkah | Hasil diharapkan | Hasil aktual |
|---|---|---|---|---|
| 1 | Demo Pimpinan Rapat | Coba buat tugas dengan PIC dan verifikator orang yang sama | Ditolak | |
| 2 | Demo Pimpinan Rapat | Coba deadline 1 Nov 2026 | Ditolak (lampau terhadap tanggal simulasi) | |
| 3 | Demo Staff | Buka tugas → cari tombol "Verifikasi selesai" | Tidak ada (PIC tidak boleh memverifikasi) | |
| 4 | Demo Staff | Progres 100% tanpa catatan/bukti → **Ajukan verifikasi** | Ditolak: catatan hasil/bukti wajib | |
| 5 | Demo Staff | Isi bukti → **Ajukan verifikasi** | Status Menunggu verifikasi | |
| 6 | Demo Pimpinan Rapat | **Minta perbaikan** + catatan | Kembali Berjalan; Demo Staff menerima notifikasi | |
| 7 | Demo Staff | Ajukan ulang → | Menunggu verifikasi | |
| 8 | Demo Pimpinan Rapat | **Verifikasi selesai** | Selesai; Demo Staff menerima notifikasi tugas selesai | |
| 9 | Demo Manager | Ubah penugasan tugas lain (dalam cakupan) tanpa alasan, lalu dengan alasan | Alasan wajib; setelah diisi, "Penugasan diubah" tercatat | |
| 10 | Demo Manager | **Batalkan tindak lanjut** (tugas Belum dimulai) + alasan | Status Dibatalkan; tidak dihitung statistik | |
| 11 | Demo CEO | Dasbor/Tindak Lanjut tab **Terlambat** | Tugas terlambat (deadline < 10 Nov, belum selesai) tampil; angka dasbor sama dengan tab | |

**Status:** ☐ Belum Diuji ☐ Lulus ☐ Gagal ☐ Terblokir  **Catatan:** 

---

## S4 — Role dan cakupan organisasi (P0)

**Tujuan:** membuktikan fitur dan rekaman di luar kewenangan/cakupan tidak terlihat dan tidak bisa dipakai.
**Akun:** semua delapan; data awal.

| No | Akun | Langkah | Hasil diharapkan | Hasil aktual |
|---|---|---|---|---|
| 1 | Demo Super Admin | Hitung item sidebar; Dasbor; Rapat | 13 item; semua angka 0; daftar rapat kosong | |
| 2 | Tiap 7 role lain | Hitung item sidebar | 10 item, tanpa Organisasi/Pengguna/Audit Log | |
| 3 | Demo Staff | Ketik `/demo/users`, `/demo/audit-log`, `/demo/organization` | Akses ditolak | |
| 4 | Demo Staff | Buka `/demo/meetings/mtg-103` | "Rapat tidak ditemukan" | |
| 5 | Demo Manager | Rapat | **11** rapat; tidak ada rapat Internal Wakaf/TKQ/RTQ/Kemasjidan/Fundraising | |
| 6 | Demo Kepala Divisi | Rapat | **8** rapat | |
| 7 | Demo Direktur Unit | Rapat | **18** rapat; semua dari LAZ atau yang diikuti | |
| 8 | Demo CEO | Rapat | **28** rapat; termasuk `[DEMO] Rapat Rahasia Direksi LAZ` | |
| 9 | Demo Direktur Unit | Buka `[DEMO] Rapat Rahasia Direksi LAZ` → cabut izin CEO; lalu Demo CEO | CEO tidak lagi melihat rapat itu | |
| 10 | Demo Manager | Buat Rapat → unit **Badan Wakaf Yuk Peduli** | Daftar orang hanya pengguna Wakaf; **Simpan** ditolak (bukan cakupan manager) | |
| 11 | Demo Staff | Tombol Buat Rapat tidak tampil; buka `/demo/meetings/new` dan `/demo/action-items/new` langsung | Halaman "Halaman tidak tersedia" (formulir tidak tampil) | |
| 12 | Demo Manager | Notulen `[DEMO] Evaluasi Bulanan Unit LAZ` | Panel review (Setujui/…) **tidak** tampil | |
| 13 | Demo Notulis | Notulen yang sudah Disetujui | Tidak dapat menyunting langsung (hanya amandemen) | |

**Status:** ☐ Belum Diuji ☐ Lulus ☐ Gagal ☐ Terblokir  **Catatan:** 

---

## S5 — Keamanan pencarian (P0)

**Tujuan:** pencarian global dan halaman tidak membocorkan rekaman tak berwenang.
**Akun:** Demo Staff, Demo Manager, Demo CEO, Demo Super Admin.

| No | Akun | Langkah | Hasil diharapkan | Hasil aktual |
|---|---|---|---|---|
| 1 | Demo Staff | Header → `Rahasia Direksi` | 0 hasil ("Tidak ada hasil… pada data yang dapat Anda akses") | |
| 2 | Demo Staff | Header → `kebijakan strategis`, `YP/LAZ/UMUM/007` | 0 hasil (isi agenda dan nomor tidak bocor) | |
| 3 | Demo Manager | Header → `Rahasia Direksi`; `wakaf produktif` | 0 hasil | |
| 4 | Demo CEO | Header → `Rahasia Direksi` | 1 hasil rapat | |
| 5 | Demo Super Admin | Header → `Hendra` | 1 pengguna; klik → halaman Pengguna terisi `Hendra` | |
| 6 | Demo Super Admin | Header → `rapat` | Tanpa hasil rapat/notulen/tugas | |
| 7 | Demo Staff, Demo Manager | Header → `Hendra`, `demo` | Tanpa saran pengguna | |
| 8 | Demo Manager | Header → `beasiswa` dari Kalender, Dasbor, Tindak Lanjut | Saran sama dari semua halaman (lintas modul) | |
| 9 | Demo Manager | Halaman Rapat → kolom cari halaman, lihat daftar saran | Saran hanya judul/nomor/pimpinan rapat yang terlihat oleh manager | |
| 10 | Demo Staff | Klik hasil, lalu buka manual URL rapat lain di luar hak | Halaman "tidak ditemukan" (akses diperiksa ulang saat membuka) | |
| 11 | Semua | Buka tab Network (F12) saat mengetik di pencarian | Tidak ada permintaan jaringan khusus pencarian (pencarian demo berjalan lokal) | |

**Status:** ☐ Belum Diuji ☐ Lulus ☐ Gagal ☐ Terblokir  **Catatan:** 

---

## S6 — Tema dan pengalaman responsif (P3)

**Tujuan:** mode terang/gelap dan layar kecil.
**Akun:** Demo Manager (lalu Demo Super Admin untuk halaman admin).

| No | Akun | Langkah | Hasil diharapkan | Hasil aktual |
|---|---|---|---|---|
| 1 | Demo Manager | Menu profil → **Tampilan** → **Gelap** | Tema gelap seketika; isian bergaya gelap | |
| 2 | Demo Manager | F5; pindah ke 5 halaman; tutup dan buka tab | Tetap gelap, tanpa kilatan putih | |
| 3 | Demo Manager | Dasbor, Kalender, Rapat, Buat Rapat, Notulen (editor), Tindak Lanjut, Laporan, Notifikasi, Persetujuan, Arsip, Akun | Tidak ada teks sulit dibaca; header kartu lebih gelap dari badan; identitas warna modul terjaga | |
| 4 | Demo Manager | Laporan: pilih tiap kartu | Satu warna solid, teks putih, terpilih bercincin + ikon centang | |
| 5 | Demo Super Admin | Organisasi, Pengguna (akordeon role + matriks hak akses), Audit Log | Warna Grup/Unit/Departemen dan role tetap; semua terbaca | |
| 6 | Demo Manager | Pilih **Sistem**; ubah tema OS | Mengikuti OS | |
| 7 | Demo Manager | **Terang** → bandingkan isian | Semua isian putih; teks gelap | |
| 8 | Demo Manager | Lebar 390px (ponsel), 820px (tablet), 1400px | Tidak ada gulir horizontal; menu sidebar di ponsel berupa akordeon; form dapat dioperasikan | |
| 9 | Demo Manager | Tab/Shift+Tab pada tombol, tab, akordeon, saran pencarian | Indikator fokus terlihat; Enter/Space membuka akordeon | |

**Status:** ☐ Belum Diuji ☐ Lulus ☐ Gagal ☐ Terblokir  **Catatan:** 
