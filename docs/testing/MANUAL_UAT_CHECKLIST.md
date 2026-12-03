# Daftar Periksa UAT Manual YP-MMS (Mode Demo)

Panduan ini untuk Anda (pemilik produk) menguji aplikasi secara manual **tanpa membaca kode**. Semua langkah dan hasil yang
diharapkan disusun dari perilaku aplikasi yang benar-benar ada sekarang. Hasil aktual **belum diisi**: kolom itu untuk Anda.

Dokumen pendamping: [ROLE_TEST_MATRIX.md](ROLE_TEST_MATRIX.md) (hak akses per role) dan
[END_TO_END_SCENARIOS.md](END_TO_END_SCENARIOS.md) (skenario alur lengkap).

> **Penting:** semua pengujian di sini hanya untuk **Mode Demo** (data lokal di browser, tanpa Supabase). Halaman produksi
> (`/dashboard`, `/meetings`, dst. tanpa awalan `/demo`) masih memakai data contoh lama dan **belum terhubung ke database**;
> jangan dipakai untuk menilai alur bisnis (lihat bagian "Batasan yang diketahui").

## Cara memakai dokumen ini

- Isi **Status**: `Belum Diuji` / `Lulus` / `Gagal` / `Terblokir`. Jangan menandai Lulus bila belum dijalankan.
- Prioritas: **P0** kritis (autentikasi, otorisasi, isolasi data, cakupan organisasi, integritas alur inti); **P1** tinggi
  (rapat, notulen, persetujuan, keputusan, tindak lanjut, notifikasi); **P2** menengah (laporan, pencarian, dasbor, kalender,
  arsip); **P3** rendah (visual dan kenyamanan).
- Urutan pengujian yang disarankan: **A → B → C → D (P0)** → E → F → H → I (P1) → G (lihat catatan) → J → K (P2) → L → M (P3).
  Lalu jalankan skenario di END_TO_END_SCENARIOS.md.
- Setiap kasus: ID · Prioritas · Modul · Role · Prasyarat · Langkah · Hasil diharapkan · **Hasil aktual** · **Status** · Catatan.
  Untuk ringkas, tabel memuat kolom itu dalam satu baris; langkah dipisah dengan "→".

## Ringkasan eksekusi (isi saat menguji)

| Item | Isi |
|---|---|
| Tanggal uji | |
| Penguji | |
| Versi aplikasi / commit Git | (jalankan `git rev-parse --short HEAD`; catat juga bila ada perubahan belum di-commit) |
| Versi data demo (seed) | **2** (tertulis di kode: `DEMO_DATASET_VERSION`). Tanggal simulasi: **10 Nov 2026** |
| Browser dan ukuran layar | |
| Total kasus | 193 |
| Diuji / Lulus / Gagal / Terblokir / Belum diuji | ___ / ___ / ___ / ___ / ___ |
| Cacat ditemukan (ID kasus → ringkasan) | |
| Status uji ulang | |

Pelacak cepat per bagian (centang bila seluruh bagian selesai diuji):

- [ ] A Persiapan awal (6)
- [ ] B Autentikasi dan akun (8)
- [ ] C Role dan visibilitas fitur (11)
- [ ] D Cakupan organisasi (8)
- [ ] E Alur rapat (16)
- [ ] F Notulen dan persetujuan (11)
- [ ] G Keputusan (6)
- [ ] H Tindak lanjut (12)
- [ ] I Notifikasi dan Log Aktivitas (9)
- [ ] J Dasbor, kalender, arsip, laporan (10)
- [ ] K Pencarian global dan tingkat halaman (10)
- [ ] L Mode gelap dan konsistensi visual (9)
- [ ] M Data demo dan konsistensi status (7)
- [ ] N Umpan balik modal tengah, konfirmasi, dan logo (24)
- [ ] O Cetak / simpan PDF (8)
- [ ] P Pemblokiran gulir dan interaksi latar (9)
- [ ] Q Rincian notifikasi (13)
- [ ] R Konsistensi Bahasa Indonesia (8)
- [ ] S Super Admin: administrasi saja (8)

## Cakupan pengujian otomatis dan verifikasi browser (bukan pengganti uji manual Anda)

| Area | Uji otomatis (`npm test`) | Diperiksa di browser oleh pengembang | Belum diverifikasi siapa pun |
|---|---|---|---|
| Aturan keterlihatan rapat (cakupan, Rahasia) | Ya, termasuk perbandingan dengan fungsi database `can_view_meeting()` di PostgreSQL lokal (PGlite) | Ya: jumlah rapat per role | Penyimpangan pada data nyata di Supabase |
| Perintah domain (rapat, notulen, tugas, admin), audit, notifikasi | Ya (siklus lengkap, validasi, penolakan tak berwenang) | Sebagian: buat rapat, mulai/selesaikan, setujui notulen, hitung audit/notifikasi | Penyuntingan notulen lengkap lewat tampilan; pembuatan tugas lewat tampilan |
| Penyembunyian halaman/tombol tak berwenang | Ya (kemampuan turunan policy; penolakan perintah) | Ya: 8 role pada rute Buat Rapat/Buat Tindak Lanjut dan tombolnya | - |
| Pencarian global dan saran halaman | Ya (cakupan, kebocoran, rute, sorotan) | Ya: 6 role, navigasi papan ketik dan klik | Ponsel (belum ada saran global) |
| Mode gelap/terang/sistem | Sebagian (token, skrip awal, pendengar OS) | Ya: kontras otomatis 21 halaman × 3 lebar × 2 tema; tangkapan layar semua halaman | Pemilih tanggal bawaan peramban; cetak/PDF |
| Cetak/PDF, unduhan CSV | CSV: logika; tidak ada uji unduhan | Tidak | Ya |
| Halaman produksi (di balik login Supabase) | Hanya pemeriksaan rute terlindungi | Tidak | Ya (belum terhubung database) |

## Data uji dan akun

Kredensial berikut diambil dari `docs/demo-mode/README.md` (bersifat publik, hanya lokal, domain `@demo.invalid`; **bukan** akun
Supabase nyata dan tidak pernah dikirim ke Supabase):

| Role | Email | Kata sandi | Penugasan |
|---|---|---|---|
| super_admin | `super-admin@demo.invalid` | `Demo-super-admin-2026` | tidak ada penugasan organisasi |
| ceo | `ceo@demo.invalid` | `Demo-ceo-2026` | Yuk Peduli Grup |
| direktur_unit | `direktur-unit@demo.invalid` | `Demo-direktur-unit-2026` | LAZ Yuk Peduli (unit) |
| manager | `manager@demo.invalid` | `Demo-manager-2026` | departemen Program (LAZ) |
| kepala_divisi | `kepala-divisi@demo.invalid` | `Demo-kepala-divisi-2026` | departemen Fundraising (LAZ) |
| notulis | `notulis@demo.invalid` | `Demo-notulis-2026` | LAZ (unit) |
| staff | `staff@demo.invalid` | `Demo-staff-2026` | departemen Program (LAZ) |
| pimpinan_rapat | `pimpinan-rapat@demo.invalid` | `Demo-pimpinan-rapat-2026` | LAZ (jabatan Koordinator) |

Rekaman yang sudah ada dan berguna (seed versi 2, tanggal simulasi 10 Nov 2026):

| Kebutuhan | Rekaman |
|---|---|
| Rapat Rahasia (uji kebocoran) | `[DEMO] Rapat Rahasia Direksi LAZ` (hanya Direktur, Notulis, dan CEO yang diberi izin) |
| Rapat hari ini | Briefing Mingguan Fundraising (berlangsung), Penyusunan Anggaran Tahun 2027 (**Sampai Selesai**), Koordinasi Distribusi Pekan Ini |
| Rapat "Sampai Selesai" lain | Rapat Pimpinan Bulanan LAZ - November (17 Nov), Evaluasi Tahunan LAZ (10 Des) |
| Notulen menunggu review | `[DEMO] Evaluasi Bulanan Unit LAZ` (pimpinan: Demo Pimpinan Rapat), Evaluasi Layanan Donatur |
| Notulen dikembalikan / ditolak / draft | Koordinasi Penerimaan Santri Baru TKQ (revisi), Rapat Rutin Nazhir Wakaf (ditolak), Evaluasi Anggaran Triwulan III (draft) |
| Rapat selesai tanpa notulen | Evaluasi Program Beasiswa sudah punya notulen; **Evaluasi Materi Kampanye** (9 Nov) belum |
| Tugas menunggu verifikasi | Pengiriman bukti donasi otomatis (verifikator: Fajar Nugroho, bukan akun login) |
| Tugas terlambat | Halaqah tambahan kelas 3; Penyedia konsumsi Maulid |
| Tugas milik Demo Staff | dari Koordinasi Penyaluran Bantuan Pangan dan Evaluasi Program Beasiswa |

Muat data: lihat A1–A6. **Reset** mengembalikan seluruh data ke kondisi awal (data hasil uji Anda hilang). Agar skenario awal
tidak rusak: kerjakan pengujian destruktif pada rekaman yang **Anda buat sendiri** (judul awali `UJI-`), dan lakukan Reset
sebelum setiap putaran uji ulang.

---

## A. Persiapan awal

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| A1 | P0 | Setup | - | Node terpasang | 1. Buka terminal di folder proyek. 2. Pastikan `.env.local` berisi `NEXT_PUBLIC_DEMO_MODE_ENABLED=true` (persis `true`). 3. Jalankan `npm run dev`. 4. Buka `http://localhost:3000/login` | Halaman login tampil; tombol **Mode Demo** (oranye) di pojok kanan bawah. Bila tombol tidak ada: server perlu dimulai ulang (nilai dibaca saat start) | | Belum Diuji | |
| A2 | P0 | Setup | - | A1 | 1. Klik tombol Mode Demo. 2. Klik **Muat Data Demo** | Dialihkan ke `/demo/login`; tampil daftar akun demo beserta kredensial | | Belum Diuji | |
| A3 | P1 | Setup | - | A2 | 1. Buka tombol Mode Demo. 2. Perhatikan status | Tertulis data demo aktif; spanduk oranye "MODE DEMO · data lokal di browser ini" tampil di setiap halaman `/demo/*` | | Belum Diuji | |
| A4 | P1 | Setup | - | Browser pernah memuat demo versi lama | 1. Buka Mode Demo. 2. Bila muncul pesan versi data tidak cocok: klik **Reset Data Demo** → **Ya, reset** | Reset berhasil; demo mati; Muat Data Demo kembali bekerja; **data lama tidak dihapus otomatis** sebelum Anda reset | | Belum Diuji | |
| A5 | P0 | Setup | - | Demo aktif | 1. Klik **Muat Data Demo/Aktifkan Demo** dua kali berurutan | Tidak ada rekaman ganda (jumlah rapat tetap sama; tidak dihitung ulang) | | Belum Diuji | |
| A6 | P1 | Setup | - | Demo aktif | 1. Login sebagai role apa pun. 2. Klik **Matikan Demo** lalu **Aktifkan Demo** | Sesi keluar saat dimatikan; data tetap ada saat diaktifkan lagi (tidak di-seed ulang) | | Belum Diuji | |

## B. Autentikasi dan akun

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| B1 | P0 | Login | manager | Demo aktif, belum login | 1. Buka `/demo/login`. 2. Isi `manager@demo.invalid` dan `Demo-manager-2026`. 3. Klik Masuk | Masuk ke `/demo/dashboard`; header menampilkan "Demo Manager"; spanduk memuat "Peran simulasi: Demo Manager (Manager)" | | Belum Diuji | |
| B2 | P0 | Login | - | Belum login | 1. Isi email benar, kata sandi salah. 2. Masuk. 3. Ulangi dengan email tidak dikenal | Pesan galat **umum** yang sama (tidak membocorkan apakah email ada); tetap di halaman login | | Belum Diuji | |
| B3 | P0 | Sesi | manager | Sudah login | 1. Tekan F5 di `/demo/meetings` | Tetap login dan tetap di halaman yang sama | | Belum Diuji | |
| B4 | P0 | Sesi | manager | Sudah login | 1. Buka menu profil (kanan atas). 2. Klik **Keluar** | Kembali ke `/demo/login`; membuka `/demo/dashboard` langsung mengalihkan ke login | | Belum Diuji | |
| B5 | P0 | Isolasi | - | Belum login | 1. Buka `http://localhost:3000/dashboard` (tanpa /demo). 2. Buka `/meetings`, `/users` | Dialihkan ke `/login` (rute produksi tetap terlindungi; demo tidak membuka akses produksi) | | Belum Diuji | |
| B6 | P1 | Akun | staff | Login staff | 1. Menu profil → **Akun saya** | Halaman akun tampil: profil, role, penugasan; hanya nama tampilan yang dapat diubah; **tidak ada** fitur ganti kata sandi (belum ada di demo) | | Belum Diuji | |
| B7 | P1 | Akun | staff | B6 | 1. Ubah nama tampilan. 2. Simpan. 3. Buka Log Aktivitas sebagai Super Admin | Nama di header berubah; ada entri "Ubah" objek Akun | | Belum Diuji | |
| B8 | P0 | Otorisasi | staff | Login staff | 1. Ketik `/demo/users` di bilah alamat. 2. Ketik `/demo/audit-log`, `/demo/organization` | Halaman "Akses ditolak" (hanya Super Admin); tidak ada data tampil | | Belum Diuji | |

## C. Role dan visibilitas fitur

Detail per role ada di ROLE_TEST_MATRIX.md. Menu sidebar hanya menyembunyikan **Organisasi, Pengguna & Hak Akses, Audit Log**
untuk selain Super Admin; menu kerja lain tampil untuk semua role (akses datanya dibatasi oleh cakupan/keterlibatan).

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| C1 | P0 | Navigasi | super_admin | Login | 1. Hitung item sidebar | **3** item saja: Organisasi, Pengguna & Hak Akses, Audit Log. Menu alur kerja (Dasbor, Kalender, Rapat, Peserta, Notulen, Keputusan, Tindak Lanjut, Persetujuan, Arsip, Laporan) **tidak tampil**; setelah masuk, halaman awal = Organisasi | | Belum Diuji | |
| C2 | P0 | Navigasi | 7 role lain | Login satu per satu | 1. Hitung item sidebar untuk tiap role | 10 item; **tidak ada** Organisasi/Pengguna/Audit Log (disembunyikan, bukan dinonaktifkan) | | Belum Diuji | |
| C3 | P1 | Tombol | manager | Login | 1. Buka Rapat. 2. Buka Kalender | Tombol **Buat Rapat** tampil | | Belum Diuji | |
| C4 | P0 | Tombol | staff, notulis, pimpinan_rapat, ceo, super_admin | Login masing-masing | 1. Buka Rapat dan Kalender | Tombol **Buat Rapat** **tidak** tampil | | Belum Diuji | |
| C4b | P0 | Tombol | staff, super_admin | Login masing-masing | 1. Buka Tindak Lanjut. 2. Buka Keputusan Rapat (keputusan yang perlu tindak lanjut) | Tombol **Buat Tindak Lanjut** dan tombol **Tindak lanjut** pada baris keputusan **tidak** tampil. Untuk role berwenang (Manager, Pimpinan, Notulis, Direktur, Kepala Divisi, CEO) tampil | | Belum Diuji | |
| C5 | P0 | URL | staff | Login | 1. Buka `/demo/meetings/new` langsung. 2. Buka `/demo/action-items/new` langsung | Halaman **"Halaman tidak tersedia"** (formulir tidak ditampilkan; tombol Ke Dasbor). Pada kedua rute yang sama, role yang berwenang (mis. Manager) melihat formulir. Penyimpanan tetap ditolak di perintah domain walau halaman diakali | | Belum Diuji | |
| C6 | P1 | Tombol | notulis | Login; buka notulen rapat yang ia notulisi | 1. Buka Notulen → pilih Evaluasi Layanan Donatur | Tombol penyusun (Simpan draft/Kirim) tampil hanya bila status draft/revisi/ditolak; tombol Setujui/Minta revisi/Tolak **tidak** tampil | | Belum Diuji | |
| C7 | P0 | Tombol | pimpinan_rapat | Login | 1. Buka Notulen → `[DEMO] Evaluasi Bulanan Unit LAZ` | Panel "Review Pimpinan Rapat" dengan Setujui / Minta revisi / Tolak tampil | | Belum Diuji | |
| C8 | P0 | Tombol | manager | Login | 1. Buka notulen yang sama seperti C7 | Panel review **tidak** tampil (hanya pimpinan rapat tiap rapat) | | Belum Diuji | |
| C9 | P1 | Dasbor | 7 role selain Super Admin | Login satu per satu | 1. Buka Dasbor | Semua kartu tampil; angka berbeda per role (cakupan data). Super Admin tidak memiliki Dasbor (lihat bagian S) | | Belum Diuji | |
| C10 | P1 | Read-only | staff | Login | 1. Buka rapat yang ia ikuti | Detail terbaca; tombol Ubah rapat/Batalkan rapat **tidak** tampil | | Belum Diuji | |

## D. Cakupan organisasi

Aturan yang berlaku di demo (sama dengan `can_view_meeting()` di database): terlibat (pimpinan/notulis/peserta/izin eksplisit) →
selalu bisa melihat; **Umum** → anggota unit rapat; **Internal** → role CEO/Direktur/Manager/Kepala Divisi **dan** node rapat dalam
cakupan penugasannya; **Rahasia** → hanya yang terlibat atau diberi izin. Super Admin dan CEO **tidak** otomatis membuka Rahasia.

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| D1 | P0 | Cakupan | manager (Program) | Login | 1. Buka Rapat. 2. Cari "Wakaf" dan "TKQ" | Rapat Internal unit lain (Wakaf/TKQ) **tidak** muncul. Jumlah rapat terlihat pada seed v2: **11** | | Belum Diuji | |
| D2 | P0 | Cakupan | kepala_divisi (Fundraising) | Login | 1. Buka Rapat | **8** rapat; tidak melihat rapat Internal departemen Program | | Belum Diuji | |
| D3 | P0 | Cakupan | direktur_unit (LAZ) | Login | 1. Buka Rapat | **18** rapat (seluruh LAZ); tidak melihat Internal Wakaf/TKQ/RTQ/Kemasjidan | | Belum Diuji | |
| D4 | P0 | Cakupan | ceo | Login | 1. Buka Rapat | **28** rapat lintas unit (Umum/Internal sesuai cakupan grup); termasuk Rahasia hanya yang diberi izin (`[DEMO] Rapat Rahasia Direksi LAZ`) | | Belum Diuji | |
| D5 | P0 | Kebocoran | staff | Login | 1. Buka `/demo/meetings/mtg-103` langsung | "Rapat tidak ditemukan / tidak dapat Anda lihat" (tanpa membedakan tidak ada vs tidak berhak) | | Belum Diuji | |
| D6 | P1 | Peserta | manager | Login | 1. Buat Rapat → pilih Unit "Badan Wakaf Yuk Peduli" | Daftar pimpinan/notulis/peserta **hanya** pengguna Wakaf; unit lain tidak muncul. Menggeser ke unit lain mengosongkan pilihan yang tidak sah (pemberitahuan kuning). *Namun Simpan ditolak: manager LAZ tidak berwenang di Wakaf* | | Belum Diuji | |
| D7 | P1 | Admin | super_admin | Login | 1. Organisasi: lihat hierarki. 2. Pengguna: filter unit | Grup (indigo), Unit (biru), Departemen/Divisi (teal); 39 pengguna dalam 8 role | | Belum Diuji | |
| D8 | P1 | Pimpinan | pimpinan_rapat | Login | 1. Buka Rapat | **8** rapat (terlibat sebagai pimpinan/peserta; bukan seluruh LAZ) | | Belum Diuji | |

Aturan yang **belum diputuskan** (jangan dinilai gagal): siapa boleh membuat rapat di produksi (PRD §7 "pengguna berwenang" tidak
mendefinisikan); alur persetujuan resmi (PRD 20.2); apakah role tertentu wajib untuk pimpinan/notulis; administrator
unit/departemen terdelegasi (tidak ada; semua administrasi hanya Super Admin).

## E. Alur rapat

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| E1 | P1 | Rapat | manager | Login | 1. Rapat → **Buat Rapat**. 2. Kosongkan semua. 3. Simpan Rapat | Pesan galat untuk judul, unit, tanggal, jam mulai, jam selesai, lokasi, pimpinan, agenda; tidak tersimpan | | Belum Diuji | |
| E2 | P1 | Rapat | manager | Login | 1. Judul `UJI-Rapat Koordinasi`. 2. Unit **LAZ Yuk Peduli**, departemen **Program**. 3. Tanggal 17 Nov 2026, mulai 08:00, pilih **Tentukan Jam Selesai** 10:00. 4. Pelaksanaan Luring, Lokasi `Ruang Program`. 5. Pimpinan `Demo Pimpinan Rapat`, Notulis `Demo Notulis`. 6. Peserta: buka akordeon Program, centang Demo Staff. 7. Agenda 1: topik `Evaluasi`, pemilik Demo Manager. 8. Simpan Rapat | "Rapat berhasil dibuat"; nomor rapat berformat `YP/LAZ/PRG/…/XI/2026` | | Belum Diuji | |
| E3 | P1 | Rapat | manager | E2 | 1. Rapat → cari `UJI-` | Rapat baru tampil dengan status Dijadwalkan | | Belum Diuji | |
| E4 | P1 | Kalender | manager | E2 | 1. Kalender Rapat → November 2026 → tanggal 17 | Rapat tampil pada tanggal 17 dengan jam 08:00; klik → detail rapat yang benar | | Belum Diuji | |
| E5 | P1 | Validasi | manager | Login | 1. Buat Rapat. 2. Mulai 08:00; pilih jam selesai 08:00 (sama), lalu 07:00 (lebih awal) | Pesan "Waktu selesai harus setelah waktu mulai." untuk keduanya; jam 08:01 diterima | | Belum Diuji | |
| E6 | P1 | Jadwal | manager | Login | 1. Buat Rapat lain `UJI-Terbuka`, mulai 13:00. 2. Pilih **Sampai Selesai** | Kolom jam selesai hilang; ada keterangan; tidak ada jam selesai diminta. Setelah simpan, detail menampilkan **13.00 WIB – Sampai Selesai** (juga di daftar dan kalender) | | Belum Diuji | |
| E7 | P1 | Jadwal | manager | E6 | 1. Pada form baru: isi jam selesai 10:00, lalu pilih Sampai Selesai, lalu kembali ke Tentukan Jam Selesai | Nilai 10:00 masih tampil di layar, tetapi bila disimpan dalam mode Sampai Selesai **tidak** tersimpan sebagai jam selesai | | Belum Diuji | |
| E8 | P0 | Peserta | manager | Login | 1. Buat Rapat → pilih unit LAZ → pilih pimpinan. 2. Ganti unit ke Badan Wakaf | Pimpinan/peserta/pemilik agenda yang tidak termasuk unit Wakaf dikosongkan; daftar hanya berisi pengguna Wakaf | | Belum Diuji | |
| E9 | P1 | Peserta | manager | Login | 1. Pada form: buka akordeon; klik **Pilih semua**; klik **Kosongkan**; klik × pada chip peserta | Hitungan "n/m dipilih" benar; chip tampil/hilang; tidak ada peserta ganda | | Belum Diuji | |
| E10 | P1 | Ubah | manager | E2 | 1. Buka rapat `UJI-Rapat Koordinasi` → **Ubah rapat**. 2. Ubah jam mulai ke 09:00 tanpa alasan. 3. Simpan | Diminta **alasan perubahan** (min. 5 karakter); setelah diisi, tersimpan dan ada ringkasan perubahan | | Belum Diuji | |
| E11 | P1 | Status | manager | E2 | 1. Di detail rapat: panel "Kontrol Mode Demo" → **Mulai rapat**. 2. Lalu **Selesaikan rapat** | Status berubah Dijadwalkan → Berlangsung → Selesai; tombol ubah/batal hilang setelah selesai | | Belum Diuji | |
| E12 | P1 | Hadir | manager | E11 | 1. Manajemen Peserta Rapat → pilih rapat → ubah status kehadiran Demo Staff menjadi Izin + catatan. 2. Simpan | Tersimpan; terlihat di detail rapat | | Belum Diuji | |
| E13 | P1 | Batal | manager | Rapat `UJI-Terbuka` status Dijadwalkan | 1. Detail → **Batalkan rapat** → isi alasan → **Ya, batalkan rapat** | Status Dibatalkan; peserta menerima notifikasi "dibatalkan"; tidak dihitung di dasbor/laporan | | Belum Diuji | |
| E14 | P0 | Batal | manager | Rapat berstatus Selesai | 1. Buka detail | Tombol Ubah/Batalkan **tidak** tersedia (rapat sudah selesai) | | Belum Diuji | |
| E15 | P1 | Izin | direktur_unit | Login; buka rapat Rahasia | 1. Detail `[DEMO] Rapat Rahasia Direksi LAZ` → bagian izin akses eksplisit → beri akses ke Demo Staff | Demo Staff kemudian dapat melihat rapat itu; Log Aktivitas mencatat "Beri akses rapat" | | Belum Diuji | |
| E16 | P2 | Nomor | manager | Login | 1. Buat dua rapat berturut-turut di Program | Nomor urut bertambah (tidak dobel) | | Belum Diuji | |

## F. Notulen dan persetujuan

Status notulen yang ada: Draf · Menunggu Tinjauan · Disetujui · Revisi · Ditolak. Persetujuan satu langkah oleh pimpinan rapat
(alur resmi PRD 20.2 belum diputuskan). Persetujuan **tidak ditahan** oleh keputusan "perlu tindak lanjut" tanpa action item (PRD §7 dan §10); keputusan itu ditandai dan pimpinan diberi pemberitahuan.

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| F1 | P1 | Notulen | notulis | Rapat `UJI-Rapat Koordinasi` Selesai (E11), notulis = Demo Notulis | 1. Notulen → buka rapat itu | Editor notulen terbuka (pembahasan per agenda, kesimpulan, kendala, rekomendasi, keputusan) | | Belum Diuji | |
| F2 | P1 | Notulen | notulis | F1 | 1. Isi pembahasan agenda 1. 2. **Simpan draft** | Status Draf; muncul pesan tersimpan | | Belum Diuji | |
| F3 | P1 | Validasi | notulis | F2 | 1. Kosongkan kesimpulan. 2. **Kirim untuk review** | Ditolak dengan pesan kolom wajib | | Belum Diuji | |
| F4 | P1 | Notulen | notulis | F2 | 1. Isi kesimpulan. 2. Tambah keputusan: teks `UJI keputusan A`, centang perlu tindak lanjut. 3. **Kirim untuk review** | Status Menunggu Tinjauan (v1); riwayat versi dan kejadian bertambah | | Belum Diuji | |
| F5 | P1 | Notif | pimpinan_rapat | F4 | 1. Login Demo Pimpinan Rapat. 2. Notifikasi | Ada "Notulen menunggu review" untuk rapat itu | | Belum Diuji | |
| F6 | P1 | Setujui | pimpinan_rapat | F4 | 1. Buka notulen; amati tombol **Setujui** (jangan diklik: notulen ini dipakai pada F7) 2. Buka Keputusan | Tombol Setujui tersedia (persetujuan tidak ditahan). Keputusan "UJI keputusan A" tampil dengan status "Belum ada tindak lanjut" dan banner yang menandainya | | Belum Diuji | |
| F7 | P1 | Revisi | pimpinan_rapat | F4 | 1. Isi komentar. 2. **Minta revisi** | Status Revisi; komentar tersimpan; notulis menerima notifikasi revisi | | Belum Diuji | |
| F8 | P1 | Revisi | notulis | F7 | 1. Buka notulen; ubah isi; kirim ulang | Versi baru (v2); status kembali Menunggu Tinjauan | | Belum Diuji | |
| F9 | P1 | Setujui | pimpinan_rapat | Notulen `[DEMO] Evaluasi Bulanan Unit LAZ` Menunggu Tinjauan | 1. Buka → **Setujui** | Status Disetujui, terkunci hanya-baca; kartu "Notulen Disetujui" di dasbor bertambah. Bila ada keputusan perlu tindak lanjut tanpa action item, muncul pemberitahuan (tidak menahan persetujuan) | | Belum Diuji | |
| F10 | P1 | Tolak | pimpinan_rapat | Notulen Menunggu Tinjauan lain | 1. **Tolak** tanpa komentar → lalu dengan komentar | Tanpa komentar ditolak; dengan komentar status Ditolak | | Belum Diuji | |
| F11 | P1 | Amandemen | notulis | Notulen Disetujui | 1. **Ajukan amandemen** / **Mulai amandemen** → isi alasan | Notulen kembali dapat disunting dengan jejak versi (versi disetujui tersimpan) | | Belum Diuji | |

## G. Keputusan

**Fitur belum lengkap:** keputusan adalah bagian isi notulen. Belum ada pembuatan/penyuntingan keputusan terpisah, pemilik,
tenggat, atau status keputusan mandiri (hanya status turunan dari action item). Halaman Keputusan Rapat bersifat daftar baca.

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| G1 | P2 | Keputusan | manager | Login | 1. Keputusan Rapat | Daftar keputusan dari notulen yang boleh dilihat (seed: **10**); kolom status: Dalam tindak lanjut / Selesai / Tanpa tindak lanjut / Belum ada tindak lanjut | | Belum Diuji | |
| G2 | P2 | Keputusan | manager | G1 | 1. Klik rapat sumber pada sebuah keputusan | Menuju rapat/notulen yang benar | | Belum Diuji | |
| G3 | P1 | Keputusan | notulis | F4 | 1. Setelah notulen disetujui dan action item dibuat, buka Keputusan | Keputusan `UJI keputusan A` muncul dengan status turunan sesuai action item | | Belum Diuji | |
| G4 | P2 | Keputusan | manager | Login | 1. Pilih keputusan "Belum ada tindak lanjut" → tombol **Tindak lanjut** | Menuju form Buat Tindak Lanjut dengan rapat dan keputusan terisi | | Belum Diuji | |
| G5 | P2 | Keputusan | manager | - | 1. Cari fitur ubah pemilik/tenggat keputusan | **Tidak ada** (belum diimplementasi). Catat sebagai keterbatasan, bukan cacat baru | | Belum Diuji | |
| G6 | P2 | Keputusan | semua | - | 1. Pastikan tidak ada keputusan tanpa rapat sumber | Semua keputusan menautkan rapat sumber | | Belum Diuji | |

## H. Tindak lanjut (Action Item)

Status: Belum dimulai · Berjalan · Menunggu verifikasi · Selesai · Dibatalkan. "Terlambat" dihitung otomatis dari deadline < tanggal
simulasi untuk tugas yang belum selesai. Verifikator **tidak boleh** sama dengan PIC.

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| H1 | P1 | Buat | pimpinan_rapat | Notulen `[DEMO] Evaluasi Bulanan…` / rapat milik pimpinan | 1. Tindak Lanjut → **Buat Tindak Lanjut**. 2. Pilih rapat dan keputusan, judul, PIC Demo Staff, verifikator Demo Pimpinan Rapat, deadline 20 Nov 2026. 3. **Simpan Tindak Lanjut** | Tugas dibuat nomor `AI-…`; Demo Staff menerima notifikasi tugas baru | | Belum Diuji | |
| H2 | P0 | Validasi | pimpinan_rapat | Login | 1. Buat tugas dengan PIC = verifikator | Ditolak (PIC dan verifikator tidak boleh sama) | | Belum Diuji | |
| H3 | P1 | Validasi | pimpinan_rapat | Login | 1. Deadline 1 Nov 2026 (sebelum 10 Nov) | Ditolak (deadline tidak boleh lampau terhadap tanggal simulasi) | | Belum Diuji | |
| H4 | P1 | Progres | staff | Login Demo Staff; tugas H1 | 1. Buka tugas → status Berjalan, progres 40%, catatan. 2. **Simpan progres** | Status/progres berubah; riwayat bertambah | | Belum Diuji | |
| H5 | P1 | Bukti | staff | H4 | 1. Progres 100%, isi tautan/catatan bukti. 2. **Ajukan verifikasi** | Status Menunggu verifikasi; verifikator menerima notifikasi | | Belum Diuji | |
| H6 | P1 | Verifikasi | pimpinan_rapat | H5 | 1. Buka tugas → **Minta perbaikan** dengan catatan | Status kembali Berjalan; PIC menerima notifikasi | | Belum Diuji | |
| H7 | P1 | Verifikasi | staff lalu pimpinan_rapat | H6 | 1. Staff ajukan lagi. 2. Pimpinan **Verifikasi selesai** | Status Selesai; tanggal selesai terisi; dasbor "Penyelesaian / Tepat Waktu" dan laporan berubah | | Belum Diuji | |
| H8 | P0 | Otorisasi | staff | Login; tugas yang ia PIC-i | 1. Cari tombol Verifikasi selesai | **Tidak** tampil (hanya verifikator yang ditetapkan, bukan PIC) | | Belum Diuji | |
| H9 | P1 | Ubah | manager | Tugas dalam cakupan | 1. **Simpan perubahan** dengan mengganti PIC tanpa alasan, lalu dengan alasan | Alasan wajib; setelah diisi tersimpan ("Penugasan diubah") | | Belum Diuji | |
| H10 | P1 | Batal | manager | Tugas Belum dimulai | 1. **Batalkan tindak lanjut** + alasan | Status Dibatalkan; tidak dihitung di statistik | | Belum Diuji | |
| H11 | P1 | Terlambat | ceo | Login | 1. Dasbor kartu "Tindak Lanjut Terlambat" 2. Tindak Lanjut → tab **Terlambat** | Angka dasbor = jumlah di tab; tugas dengan deadline < 10 Nov yang belum selesai | | Belum Diuji | |
| H12 | P2 | Kanban | manager | Login | 1. Tindak Lanjut → tombol **Kanban** | Kolom per status; jumlah sama dengan tampilan Daftar | | Belum Diuji | |

## I. Notifikasi dan Log Aktivitas

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| I1 | P1 | Notif | staff | E2 selesai | 1. Login Demo Staff → Notifikasi | Undangan rapat `UJI-Rapat Koordinasi` ada, belum dibaca; penerima benar (hanya peserta) | | Belum Diuji | |
| I2 | P1 | Notif | staff | I1 | 1. Klik notifikasi | Menuju detail rapat yang benar; ditandai dibaca; tetap dibaca setelah F5 | | Belum Diuji | |
| I3 | P1 | Notif | kepala_divisi | E2 selesai | 1. Notifikasi | **Tidak** ada undangan `UJI-…` (bukan peserta/di luar cakupan) | | Belum Diuji | |
| I4 | P1 | Notif | staff | E10 selesai | 1. Notifikasi | Ada pemberitahuan perubahan jadwal | | Belum Diuji | |
| I5 | P1 | Notif | manager | Tab/penanda | 1. Tandai satu dibaca; tandai belum dibaca; tandai semua dibaca | Penghitung titik merah di lonceng ikut berubah | | Belum Diuji | |
| I6 | P1 | Log | super_admin | Setelah E–H | 1. Audit Log. 2. Perhatikan kelompok role | Entri untuk setiap aksi: Buat Rapat, Ubah, Ajukan, Setujui, Verifikasi, dst., dengan nama pelaku; dikelompokkan per **role saat aksi** | | Belum Diuji | |
| I7 | P1 | Log | super_admin | Seed | 1. Cari entri Hendra Wijaya (sebelum 15 Okt vs sesudah) | Entri lama role **Manager**, sesudahnya **Kepala Divisi/Koordinator** (snapshot, bukan role sekarang) | | Belum Diuji | |
| I8 | P2 | Log | super_admin | Login | 1. Pilih **24 Jam Terakhir**, lalu **Semua Waktu**. 2. Gabungkan dengan filter role | Jumlah dan kelompok berubah sesuai; angka tiap kelompok = jumlah entri tampil | | Belum Diuji | |
| I9 | P2 | Log | super_admin | Login | 1. **Ekspor CSV** | Berkas CSV terunduh berisi entri yang tampil (kolom Waktu, Pelaku, Role, Aksi, …) | | Belum Diuji | |

## J. Dasbor, kalender, arsip, dan laporan

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| J1 | P2 | Dasbor | ceo | Seed baru | 1. Dasbor (periode Bulan ini, Semua Unit) | Kartu terisi (seed: rapat hari ini **3**; notulen draft 2; menunggu 2; disetujui 3 saat uji ini ditulis; angka bisa berbeda setelah Anda mengubah data) | | Belum Diuji | |
| J2 | P2 | Dasbor | ceo | J1 | 1. Ubah filter periode dan unit | Kartu dan grafik ikut berubah | | Belum Diuji | |
| J3 | P2 | Dasbor | manager | Sebelum/sesudah F9 oleh pimpinan | 1. Catat "Notulen Disetujui". 2. Setujui sebuah notulen. 3. Muat ulang dasbor | Angka bertambah sesuai | | Belum Diuji | |
| J4 | P2 | Kalender | manager | Login | 1. Pindah bulan; ganti tampilan Bulanan/Mingguan/Agenda | Rapat tampil pada tanggal benar; jam "Sampai Selesai" tampil sebagai teks itu | | Belum Diuji | |
| J5 | P2 | Kalender | manager | Login | 1. Filter Unit, Jenis, Status | Hanya rapat yang cocok yang tampil | | Belum Diuji | |
| J6 | P2 | Arsip | direktur_unit | Login | 1. Arsip Rapat → cari kata dari isi notulen | Hanya rapat selesai/notulen yang boleh dilihat | | Belum Diuji | |
| J7 | P2 | Laporan | manager | Login | 1. Laporan. 2. Klik tiap kartu: Kinerja per Unit, Rekap Rapat, Rekap Keputusan, Rekap Tindak Lanjut | Kartu terpilih: teks putih, ikon centang, cincin; tabel berganti sesuai jenis | | Belum Diuji | |
| J8 | P2 | Laporan | manager | J7 | 1. Isi Dari/Sampai, Unit, Jenis | Tabel dan ringkasan ikut berubah; rentang terbalik ditolak | | Belum Diuji | |
| J9 | P2 | Ekspor | manager | J7 | 1. **CSV** | CSV berisi baris yang sama dengan tabel | | Belum Diuji | |
| J10 | P2 | Ekspor | manager | J7 | 1. **PDF** (jendela cetak → Simpan sebagai PDF) | Jendela cetak berisi tabel yang sama. *Tata letak PDF khusus belum ada* | | Belum Diuji | |

## K. Pencarian global dan pencarian tingkat halaman

Pencarian global (kolom di header, Ctrl+K) mencari lintas modul **dalam hak akses pengguna** (rapat, notulen, keputusan, tindak
lanjut, notifikasi milik sendiri; pengguna **hanya untuk Super Admin**). Pencarian halaman hanya menyaring data halaman itu.
Di ponsel, ikon cari masih menuju halaman Notulen (saran global belum tersedia di ponsel).

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| K1 | P2 | Global | manager | Di Kalender | 1. Ketik `beasiswa` di header (jeda ~0,2 detik) | Saran terkelompok: Rapat, Notulen, Keputusan, Tindak lanjut, dengan jenis, info, status, dan teks cocok disorot | | Belum Diuji | |
| K2 | P2 | Global | manager | K1 | 1. ↓ dua kali. 2. Enter | Pindah ke detail yang dipilih; rute sesuai jenis (`/demo/meetings/…`, `/demo/minutes/…`, `/demo/action-items/…`) | | Belum Diuji | |
| K3 | P2 | Global | manager | K1 | 1. Klik saran Keputusan | Menuju **Keputusan Rapat** dengan kolom cari terisi (keputusan tidak punya halaman detail) | | Belum Diuji | |
| K4 | P2 | Global | manager | - | 1. Tekan Esc saat saran terbuka. 2. Ketik teks acak. 3. Klik × di kolom | Esc menutup saran; teks acak → "Tidak ada hasil…"; × mengosongkan | | Belum Diuji | |
| K5 | P0 | Keamanan | staff, manager | Login masing-masing | 1. Cari `Rahasia Direksi`, `kebijakan strategis` | **0 hasil** untuk staff dan manager (judul tidak bocor) | | Belum Diuji | |
| K6 | P0 | Keamanan | ceo | Login | 1. Cari `Rahasia Direksi` | 1 hasil (CEO diberi izin eksplisit) | | Belum Diuji | |
| K7 | P0 | Keamanan | super_admin | Login | 1. Cari `Hendra`. 2. Cari `rapat` | Kolom cari bertuliskan "Cari pengguna…"; hanya hasil **Pengguna** (nama yang mengandung "Rapat" tetap pengguna); **tidak ada** hasil rapat/notulen/tugas | | Belum Diuji | |
| K8 | P0 | Keamanan | staff | Login | 1. Cari `Hendra` atau `demo` | Tidak ada saran pengguna | | Belum Diuji | |
| K9 | P2 | Halaman | manager | Login | 1. Di Rapat ketik `ang` di kolom cari halaman; pilih saran dari daftar. 2. Ulangi di Notulen, Keputusan, Tindak Lanjut | Saran hanya dari modul itu; memilih saran **menyaring halaman yang sama**, tidak berpindah halaman | | Belum Diuji | |
| K10 | P2 | Halaman | super_admin | Login | 1. Pengguna: cari `Hendra`; filter role. 2. Audit Log: cari nama pelaku | Hanya data halaman itu | | Belum Diuji | |

## L. Mode gelap dan konsistensi visual

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| L1 | P2 | Tema | manager | Login | 1. Menu profil → **Tampilan** → **Gelap** | Seluruh halaman gelap; pilihan tersimpan | | Belum Diuji | |
| L2 | P2 | Tema | manager | L1 | 1. F5. 2. Pindah halaman. 3. Tutup dan buka tab | Tema tetap gelap (tanpa berkedip putih) | | Belum Diuji | |
| L3 | P2 | Tema | manager | Login | 1. Pilih **Sistem**. 2. Ubah mode gelap/terang di sistem operasi | Mengikuti OS | | Belum Diuji | |
| L4 | P2 | Tema | manager | Gelap | 1. Buka Dasbor, Kalender, Rapat, Buat Rapat, Notulen, Tindak Lanjut, Laporan, Notifikasi, Persetujuan, Arsip, Akun | Teks terbaca; kartu header lebih gelap dari badan; warna identitas tiap modul tetap (Rapat biru, Kalender oranye, Notulen ungu, Tindak Lanjut hijau, Persetujuan teal, Laporan indigo, Notifikasi amber) | | Belum Diuji | |
| L5 | P2 | Tema | super_admin | Gelap | 1. Organisasi, Pengguna, Audit Log | Warna Grup indigo / Unit biru / Departemen teal; warna role di akordeon tetap | | Belum Diuji | |
| L6 | P3 | Tema | manager | Terang | 1. Bandingkan kolom isian | Semua isian **putih**; di mode gelap isian gelap (bukan abu-abu kusam) | | Belum Diuji | |
| L7 | P3 | Tema | manager | Gelap | 1. Buka dropdown (Unit, Jenis). 2. Hover/fokus tombol dan tab | Opsi terbaca; fokus keyboard (Tab) terlihat jelas | | Belum Diuji | |
| L8 | P3 | Responsif | manager | Lebar 390px dan 820px | 1. Dasbor, Rapat, Buat Rapat, Laporan | Tidak ada gulir horizontal; kartu menyesuaikan; akordeon dapat dibuka | | Belum Diuji | |
| L9 | P3 | Visual | manager | Laporan | 1. Pilih tiap kartu laporan (terang dan gelap) | Kartu satu warna solid, teks putih terbaca, terpilih ditandai ikon dan cincin | | Belum Diuji | |

## M. Data demo dan konsistensi status

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| M1 | P0 | Isolasi | - | Tab Network browser terbuka (F12) | 1. Lakukan E2, H1, F9 | **Tidak ada** permintaan jaringan ke Supabase atau API untuk simpan data (hanya aset halaman) | | Belum Diuji | |
| M2 | P1 | Konsistensi | manager lalu staff | E2 | 1. Cek Rapat, Kalender, Notifikasi staff, Dasbor, Log Aktivitas | Satu rapat yang sama muncul di semuanya dengan data sama | | Belum Diuji | |
| M3 | P1 | Persisten | manager | Setelah E2 | 1. F5. 2. Tutup/buka tab | Data hasil uji tetap ada | | Belum Diuji | |
| M4 | P1 | Reset | - | Ada data uji | 1. Mode Demo → **Reset Data Demo** → **Ya, reset** | Rapat `UJI-` hilang; data awal kembali; demo mati dan sesi dibersihkan; log kembali ke riwayat bawaan (tanpa entri "reset") | | Belum Diuji | |
| M5 | P1 | Relasi | semua | Seed | 1. Dari sebuah keputusan/tugas, ikuti tautan ke rapat dan notulen | Tidak ada tautan rusak/yatim | | Belum Diuji | |
| M6 | P1 | Konsistensi | pimpinan | Setelah F9 | 1. Notulen, Persetujuan, Dasbor, Laporan, Log | Status "Disetujui" konsisten di semua | | Belum Diuji | |
| M7 | P1 | Duplikat | - | A5 | 1. Muat/aktifkan berulang | Tidak ada rapat/akun/entri ganda | | Belum Diuji | |

## N. Umpan balik modal di tengah layar, konfirmasi tindakan merusak, dan logo header

Aturan Mode Demo: umpan balik tampil sebagai **modal di tengah layar** (latar gelap, hijau = berhasil, merah = gagal, kuning = perhatian, biru = info)
dan **hanya satu** per hasil aksi, setelah data benar-benar berubah. Modal sukses/gagal **tidak menutup sendiri**, tidak menutup lewat klik latar atau
Escape; hanya tombol **Mengerti**. Selama modal tampil, latar tidak dapat diklik, difokus, atau digulir. Aksi gagal menampilkan modal merah dan
**tidak pernah** modal hijau; isian formulir tetap terjaga. Navigasi, filter, urut, dan pencarian tidak memunculkan umpan balik. Tindakan merusak
selalu meminta konfirmasi (dialog dengan nama rekaman, akibatnya, tombol **Batal** abu-abu dan tombol aksi merah; Batal/Esc/klik latar = batal).
Tidak ada fitur "hapus rapat" (rapat hanya dapat **dibatalkan**), jadi tidak ada pesan "Rapat berhasil dihapus". Kolom Hasil aktual dan Status
dibiarkan kosong/"Belum Diuji" sampai Anda menguji.

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| N1 | P1 | Modal | manager | Login | 1. Buat Rapat dengan data valid. 2. Klik **Simpan Rapat** dua kali dengan cepat | Satu modal "Rapat berhasil dibuat."; **satu** rapat tercipta (tidak ganda) | | Belum Diuji | |
| N2 | P1 | Modal | manager | Login | 1. Buat Rapat pada unit Badan Wakaf dengan data valid. 2. Simpan | Modal merah "Tidak berhasil" berisi alasan (tidak berwenang) **dan** pesan di formulir; tidak ada modal hijau; rapat tidak tercipta | | Belum Diuji | |
| N3 | P1 | Modal | manager | Rapat berstatus Dijadwalkan | 1. Detail rapat → **Mulai rapat**. 2. **Selesaikan rapat** | Modal "Rapat berhasil dimulai." lalu "Rapat berhasil diselesaikan. …" (masing-masing satu) | | Belum Diuji | |
| N4 | P0 | Konfirmasi | manager | Rapat Dijadwalkan | 1. **Batalkan rapat** → isi alasan → **Tidak jadi**. 2. Ulangi → **Ya, batalkan rapat** | Setelah "Tidak jadi": status tetap Dijadwalkan, tanpa modal. Setelah "Ya": status Dibatalkan, modal "Rapat berhasil dibatalkan." | | Belum Diuji | |
| N5 | P0 | Konfirmasi | direktur_unit | Rapat Rahasia punya izin eksplisit | 1. Klik ikon tong sampah izin → dialog "Cabut izin akses rapat?" menyebut nama dan rapat. 2. **Batal**. 3. Ulangi → **Ya, cabut akses** | Batal: izin tetap ada, tanpa modal. Ya: izin hilang, modal "Izin akses berhasil dicabut." (satu) | | Belum Diuji | |
| N6 | P0 | Konfirmasi | super_admin | Login | 1. Pengguna → **Nonaktifkan** pada satu akun → dialog. 2. **Batal**. 3. Ulangi → **Ya, nonaktifkan**. 4. Dialog **Hapus penugasan** (×) dan Organisasi → Nonaktifkan | Setiap tindakan merusak membuka dialog lebih dulu; Esc/klik latar = batal; hanya setelah konfirmasi data berubah dan modal "…berhasil dinonaktifkan/dihapus" muncul sekali | | Belum Diuji | |
| N7 | P0 | Konfirmasi | verifikator tugas | Tugas Belum dimulai | 1. Detail tugas → isi alasan → **Batalkan tindak lanjut** → dialog. 2. **Batal**. 3. Ulangi → **Ya, batalkan tindak lanjut** | Batal: status tetap. Ya: Dibatalkan + modal "Tindak Lanjut berhasil dibatalkan." | | Belum Diuji | |
| N8 | P2 | Modal | semua | Login | 1. Notifikasi → **Tandai semua dibaca**. 2. Akun → ubah nama tampilan → simpan. 3. Persetujuan notulen (Setujui/Minta revisi/Tolak) 4. Tugas: Simpan progres, Ajukan verifikasi, Verifikasi/Minta perbaikan, ubah penugasan | Tiap aksi sukses → satu modal yang menyebut aksinya; aksi yang ditolak aturan → modal merah | | Belum Diuji | |
| N9 | P3 | Visual | manager | Mode terang dan gelap | 1. Picu modal dan dialog di kedua tema | Teks terbaca; modal hijau/merah dan dialog (tombol Batal abu-abu, aksi merah) jelas di kedua tema | | Belum Diuji | |
| N10 | P0 | Modal | manager | Login | 1. Ubah nama di Akun → Simpan | Modal hijau di **tengah tepat** layar (horizontal dan vertikal), latar gelap, tombol **Mengerti**; tidak menutup sendiri setelah menunggu ≥ 30 detik | | Belum Diuji | |
| N11 | P0 | Modal | manager | Modal N10 tampil | 1. Klik latar gelap. 2. Tekan Esc. 3. Tekan Tab berulang. 4. Gulir roda mouse/sentuh. 5. Klik tombol/menu di belakang | Tidak ada yang menutup modal atau mengubah latar; fokus tetap pada **Mengerti**; halaman tidak bergulir; elemen latar tidak merespons | | Belum Diuji | |
| N12 | P1 | Modal | manager | Modal N10 tampil | 1. Tekan Enter/Spasi pada **Mengerti** (ulangi dengan klik mouse) | Modal tertutup; fokus kembali ke elemen pemicu (atau area konten bila pemicu sudah hilang); latar interaktif kembali | | Belum Diuji | |
| N13 | P1 | Modal | manager | Login | 1. Picu dua aksi berurutan cepat (mis. Tandai semua dibaca lalu Tandai belum dibaca) | Satu modal tampil dulu; setelah **Mengerti**, modal berikutnya; tidak tumpang-tindih dan tidak ada yang hilang | | Belum Diuji | |
| N14 | P0 | Modal | manager | Login | 1. Buat Rapat dengan unit di luar cakupan/isian tidak valid → Simpan | Modal **merah** berisi alasan; tombol Mengerti; isian formulir **tidak hilang**; tidak ada modal hijau; tidak ada data berubah | | Belum Diuji | |
| N15 | P1 | Modal | semua | Login | 1. Buka halaman, ubah filter, urutan, pencarian, ganti tab/navigasi menu | **Tidak** ada modal umpan balik untuk aksi baca/navigasi | | Belum Diuji | |
| N16 | P1 | Visual | manager | Mode terang dan gelap; desktop (≥1280), tablet (~820), ponsel (~390) | 1. Picu modal sukses dan gagal di setiap kombinasi | Modal tepat di tengah, kartu tidak terpotong, teks terbaca (kontras), nada hijau/merah jelas, tidak ada gulir horizontal | | Belum Diuji | |
| N17 | P0 | Konfirmasi | direktur_unit / manager | Rapat Dijadwalkan dalam cakupan | 1. Peserta → pilih rapat → ikon hapus pada satu peserta → dialog "Hapus peserta dari daftar?" menyebut nama dan rapat. 2. **Batal** (ulangi dengan Esc dan klik latar). 3. Ulangi → **Hapus Peserta** → **Simpan** | Batal/Esc/latar: peserta tetap, tanpa modal. Hapus Peserta: baris hilang dari daftar (belum tersimpan); setelah Simpan modal hijau "Daftar peserta dan kehadiran berhasil disimpan." satu kali | | Belum Diuji | |
| N18 | P0 | Konfirmasi | ceo / notulis / staff | Halaman Peserta | 1. Pilih rapat yang terlihat | **Tidak ada** tombol hapus/tambah peserta (tersembunyi, bukan nonaktif); staf hanya dapat mengubah kehadiran/catatan **dirinya sendiri**, baris orang lain hanya dibaca | | Belum Diuji | |
| N19 | P0 | Konfirmasi | super_admin | Login | 1. Pengaturan Mode Demo → **Reset Data Demo** → dialog. 2. **Batal**. 3. Ulangi → konfirmasi | Batal: data tidak berubah. Konfirmasi: data kembali ke seed dan satu modal hijau; tidak ada eksekusi ganda | | Belum Diuji | |
| N20 | P0 | Visibilitas | 8 role | Login satu per satu | 1. Cek tombol: Batalkan rapat, Cabut akses, Nonaktifkan (Pengguna/Organisasi), Hapus peserta/penugasan, Batalkan tindak lanjut | Tombol hanya terlihat oleh role berwenang (Batalkan rapat: Direktur Unit/Manager; Cabut akses: Direktur Unit; Nonaktifkan Pengguna/Organisasi: Super Admin). Role lain **tidak melihat** tombolnya sama sekali | | Belum Diuji | |
| N21 | P1 | Konfirmasi | super_admin | Pengguna dengan penugasan | 1. Hapus penugasan (×) → dialog → Batal, lalu ulangi → konfirmasi | Penugasan hanya terhapus setelah konfirmasi; modal hijau satu kali | | Belum Diuji | |
| N22 | P1 | Logo | semua | Login, semua halaman | 1. Perhatikan logo Yuk Peduli di header pada mode terang dan gelap, desktop/tablet/ponsel | Logo **tanpa** kotak/latar/bayangan/bingkai di sekitarnya; gambar utuh, proporsi tetap, tidak terpotong; tetap terlihat di mode gelap | | Belum Diuji | |
| N23 | P2 | Modal | manager | Login | 1. Picu modal lalu ubah ukuran jendela/putar layar | Modal tetap di tengah dan terbaca; tidak ada gulir latar | | Belum Diuji | |
| N24 | P2 | Modal | manager | Login; pembaca layar bila ada | 1. Picu modal | Modal diumumkan sebagai dialog (alert untuk galat); fokus langsung pada **Mengerti**; latar tidak terbaca (aria-hidden) | | Belum Diuji | |

## O. Cetak / simpan PDF

Cetak lewat dialog cetak peramban (Ctrl+P) lalu periksa **pratinjau cetak** — bukan hanya tampilan layar. Isi dokumen saja yang boleh tercetak.

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| O1 | P0 | Cetak | manager | Notulen berstatus Disetujui | 1. Buka detail notulen. 2. Klik **Cetak / simpan PDF** (atau Ctrl+P). 3. Lihat pratinjau | Tidak ada header aplikasi, logo header, sidebar, pencarian, menu profil, lonceng notifikasi, tombol Mode Demo, banner demo, atau tombol layar. Hanya judul, metadata, dan isi notulen | | Belum Diuji | |
| O2 | P0 | Cetak | manager | Mode gelap aktif | 1. Ulangi O1 saat tema Gelap | Halaman cetak putih dengan teks gelap (bukan hitam/gelap penuh); setelah dialog cetak ditutup, tampilan layar kembali gelap | | Belum Diuji | |
| O3 | P1 | Cetak | manager | Notulen berisi banyak agenda/keputusan | 1. Cetak notulen. 2. Periksa pemisah halaman | Isi lengkap; teks isian tidak terpotong; judul bagian tidak terpisah dari isinya; kartu panjang mengalir ke halaman berikutnya; nomor halaman "Halaman N dari M" muncul | | Belum Diuji | |
| O4 | P1 | Cetak | manager | Laporan memiliki data | 1. Laporan → pilih jenis → **PDF**. 2. Periksa pratinjau di jendela cetak | A4; tabel berbingkai jelas; kepala tabel mengulang di setiap halaman; baris tidak terbelah; tanggal cetak dan periode tercantum | | Belum Diuji | |
| O5 | P1 | Cetak | manager | Laporan dengan banyak baris (≥ 40) | 1. Cetak laporan panjang | Beberapa halaman; kepala tabel berulang; tidak ada baris terpotong; tidak ada ruang kosong besar yang tidak perlu | | Belum Diuji | |
| O6 | P1 | Cetak | manager | Laporan dengan banyak kolom (> 5) | 1. Cetak laporan lebar | Orientasi lanskap otomatis; semua kolom terlihat; teks membungkus, tidak terpotong di sisi kanan | | Belum Diuji | |
| O7 | P2 | Cetak | semua | Login | 1. Cetak halaman daftar (Notulen, Rapat) lewat Ctrl+P | Kerangka aplikasi tidak tercetak; konten daftar tercetak rapi tanpa gulir horizontal | | Belum Diuji | |
| O8 | P2 | Cetak | - | Peramban Chrome/Edge | 1. Pada dialog cetak aktifkan/nonaktifkan "Header dan footer" | Dokumen tetap rapi di kedua pengaturan (nomor halaman dokumen berasal dari halaman, bukan dari peramban) | | Belum Diuji | |

## P. Pemblokiran gulir dan interaksi latar saat modal tampil

Berlaku untuk semua modal pemblokir di Mode Demo: umpan balik (sukses/gagal), dialog konfirmasi tindakan merusak, dan rincian notifikasi.

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| P1 | P0 | Gulir | manager | Halaman panjang (mis. Notulen/Peserta); gulir ke tengah halaman | 1. Picu umpan balik sukses. 2. Putar roda mouse di atas latar gelap dan di atas kartu. 3. Gulir dengan trackpad | Halaman di belakang **tidak** bergulir sama sekali; posisi gulir tidak berubah | | Belum Diuji | |
| P2 | P0 | Gulir | manager | Ponsel/tablet atau emulasi sentuh | 1. Picu umpan balik. 2. Geser jari ke atas/bawah di latar dan di kartu | Latar tidak bergulir; tidak ada gerak "tarik" halaman | | Belum Diuji | |
| P3 | P0 | Gulir | manager | Modal tampil | 1. Tekan PageDown, PageUp, Home, End, panah atas/bawah, Spasi | Latar tidak bergulir; fokus tetap pada **Mengerti** | | Belum Diuji | |
| P4 | P0 | Gulir | manager | Modal tampil | 1. Klik tombol/menu/tautan di belakang. 2. Tekan Tab berulang | Latar tidak merespons klik; fokus tidak keluar dari modal | | Belum Diuji | |
| P5 | P1 | Gulir | manager | Gulir halaman ke bawah ±200 px | 1. Picu modal lalu tutup dengan **Mengerti** | Posisi gulir kembali persis seperti sebelumnya; gulir normal berfungsi lagi; tidak ada pergeseran tata letak saat modal muncul/hilang | | Belum Diuji | |
| P6 | P1 | Gulir | super_admin | Halaman Pengguna | 1. **Nonaktifkan** → dialog konfirmasi. 2. Putar roda/geser/PageDown. 3. **Batal** | Latar tidak bergulir selama dialog tampil; gulir pulih setelah ditutup | | Belum Diuji | |
| P7 | P1 | Gulir | manager | Dua aksi berurutan cepat | 1. Picu dua umpan balik berturut-turut | Setelah **Mengerti** pertama, modal kedua muncul tanpa jeda di mana latar bisa digulir; gulir baru pulih setelah modal terakhir ditutup | | Belum Diuji | |
| P8 | P1 | Gulir | manager | Tema Terang dan Gelap; desktop, tablet, ponsel | 1. Ulangi P1–P3 pada setiap kombinasi | Hasil sama; modal tepat di tengah dan terbaca | | Belum Diuji | |
| P9 | P2 | Gulir | manager | Kartu modal pada layar pendek (mis. tinggi 500 px) | 1. Picu modal. 2. Gulir di dalam kartu | Hanya isi kartu yang dapat bergulir bila melebihi tinggi layar; latar tetap diam | | Belum Diuji | |

## Q. Rincian notifikasi (rincian dulu, tanpa langsung berpindah halaman)

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| Q1 | P0 | Notifikasi | manager | Ada notifikasi belum dibaca | 1. Notifikasi → klik satu notifikasi | Rincian terbuka; **tidak** berpindah halaman; status tetap **Belum dibaca**; jumlah belum dibaca tidak berubah; tidak ada modal umpan balik | | Belum Diuji | |
| Q2 | P0 | Notifikasi | manager | Rincian terbuka | 1. Periksa isi rincian | Judul, pesan lengkap, kategori, tanggal-waktu, status baca, Informasi terkait (rapat/notulen/tindak lanjut) yang boleh dilihat; tombol Tutup, Tandai Sudah Dibaca, Lakukan Tindakan | | Belum Diuji | |
| Q3 | P0 | Notifikasi | manager | Rincian notifikasi belum dibaca | 1. Klik **Tandai Sudah Dibaca** | Satu modal hijau "Notifikasi berhasil ditandai sudah dibaca."; status berubah **Sudah dibaca**; tombol berganti **Tandai Belum Dibaca**; jumlah belum dibaca berkurang 1; tidak berpindah halaman | | Belum Diuji | |
| Q4 | P1 | Notifikasi | manager | Rincian notifikasi sudah dibaca | 1. Periksa tombol. 2. Klik **Tandai Belum Dibaca** | Tidak ada tombol "Tandai Sudah Dibaca" yang berlebihan. Setelah klik: modal "Notifikasi berhasil ditandai belum dibaca."; jumlah belum dibaca bertambah 1 | | Belum Diuji | |
| Q5 | P0 | Notifikasi | manager | Rincian terbuka | 1. Klik **Lakukan Tindakan** | Baru sekarang berpindah ke rapat/notulen/tindak lanjut terkait (sesuai jenis notifikasi); akses diperiksa ulang saat klik | | Belum Diuji | |
| Q6 | P1 | Notifikasi | manager | Tab "Rapat" aktif | 1. Buka rincian. 2. **Tutup** (ulangi dengan Esc dan klik latar) | Kembali ke daftar pada tab yang sama; tidak ada modal umpan balik | | Belum Diuji | |
| Q7 | P1 | Notifikasi | manager | Ada notifikasi belum dibaca | 1. **Tandai semua dibaca** | Satu modal "Semua notifikasi berhasil ditandai sudah dibaca."; semua menjadi sudah dibaca; tombol nonaktif bila tidak ada yang belum dibaca | | Belum Diuji | |
| Q8 | P1 | Notifikasi | manager | Ada notifikasi | 1. Klik titik status di sisi kanan baris untuk membalik status | Status berubah dan satu modal sukses sesuai arah (dibaca/belum dibaca) | | Belum Diuji | |
| Q9 | P0 | Notifikasi | 8 role | Login satu per satu | 1. Buka daftar notifikasi. 2. Buka beberapa jenis (undangan, perubahan jadwal/pengingat, notulen, tindak lanjut). 3. Klik Lakukan Tindakan | Setiap role hanya melihat notifikasinya sendiri; tujuan terkait hanya yang boleh dilihat role itu; tombol Lakukan Tindakan hanya muncul untuk tujuan yang sah | | Belum Diuji | |
| Q10 | P0 | Notifikasi | kepala_divisi / staff | Data terkait sudah tidak dapat diakses (mis. izin dicabut oleh Direktur Unit saat rincian terbuka) | 1. Buka rincian. 2. Cabut akses di tab lain/pada sesi lain, lalu muat ulang | Tidak ada tombol Lakukan Tindakan; yang tampil hanya penjelasan "Anda tidak memiliki akses…" tanpa judul/isi rekaman terbatas | | Belum Diuji | |
| Q11 | P1 | Notifikasi | manager | Data terkait telah dihapus/tidak ada (hasil edit data) | 1. Buka rincian | Pesan "Data terkait sudah tidak tersedia."; tanpa tombol Lakukan Tindakan; tidak ada galat teknis | | Belum Diuji | |
| Q12 | P2 | Notifikasi | manager | Ponsel (≈390 px) dan desktop; Terang dan Gelap | 1. Buka rincian pada tiap kombinasi | Desktop: dialog di tengah; ponsel: panel penuh dari bawah; teks terbaca; tombol tidak terpotong; latar tidak bergulir | | Belum Diuji | |
| Q13 | P2 | Notifikasi | manager | Papan ketik | 1. Tab ke baris notifikasi, Enter. 2. Tab di dalam dialog. 3. Esc | Fokus masuk dialog; Tab berputar di dalam dialog; Esc menutup; fokus kembali ke baris pemicu | | Belum Diuji | |

## R. Konsistensi Bahasa Indonesia

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| R1 | P1 | Bahasa | manager | Login | 1. Telusuri semua menu sidebar dan judul halaman | Dasbor, Kalender Rapat, Rapat, Manajemen Peserta Rapat, Notulen Rapat, Keputusan Rapat, Tindak Lanjut, Persetujuan, Arsip Rapat, Laporan; tidak ada "Dashboard", "Action Item", "Meetings" | | Belum Diuji | |
| R2 | P1 | Bahasa | manager | Login | 1. Periksa label tabel, kartu ringkasan, status (Draf, Menunggu Tinjauan, Revisi, Disetujui), filter ("Saring …"), placeholder | Istilah sama di semua halaman: Tindak Lanjut, Batas Waktu, Peran, Draf, Tinjauan, Saring; tidak ada campuran Inggris–Indonesia untuk konsep yang sama | | Belum Diuji | |
| R3 | P1 | Bahasa | manager | Login | 1. Picu validasi kosong pada Buat Rapat dan Buat Tindak Lanjut. 2. Picu penolakan (di luar cakupan) | Pesan galat dan validasi berbahasa Indonesia yang jelas; tidak menampilkan kode atau teks teknis mentah | | Belum Diuji | |
| R4 | P1 | Bahasa | manager | Ada notifikasi | 1. Baca judul dan pesan semua notifikasi (undangan, pengingat, notulen, tugas) | Seluruhnya Indonesia (mis. "Batas waktu mendekat", "Notulen menunggu tinjauan Anda"); nama produk YP-MMS dan nama organisasi tidak diterjemahkan | | Belum Diuji | |
| R5 | P1 | Bahasa | super_admin | Login | 1. Periksa Pengguna, Undang Pengguna, Organisasi, Akun, Log Aktivitas (judul kolom, filter, tombol, dialog konfirmasi) | Istilah "Peran" (bukan Role) pada label/filter/pesan; nilai aksi audit "Ubah peran" dan objek "Tindak Lanjut" tampil dalam Indonesia | | Belum Diuji | |
| R6 | P2 | Bahasa | manager | Login | 1. Cetak notulen dan laporan. 2. Periksa teks dokumen cetak | Judul, kolom, metadata, dan pesan di dokumen cetak berbahasa Indonesia | | Belum Diuji | |
| R7 | P2 | Bahasa | manager | Ponsel | 1. Periksa tombol menu navigasi, label ikon, dan teks pembaca layar (aria-label) | Berbahasa Indonesia (mis. "Buka atau tutup menu navigasi", "Tutup") | | Belum Diuji | |
| R8 | P2 | Bahasa | - | Halaman Masuk dan Lupa Kata Sandi | 1. Periksa teks halaman publik | Berbahasa Indonesia; nama produk "YP-MMS" dan "Yuk Peduli Meeting Management System" dipertahankan sebagai nama resmi | | Belum Diuji | |

## S. Super Admin: administrasi saja (kecuali terlibat secara eksplisit)

Dasar: PRD §5 (menurut catatan proyek) menetapkan Super Admin untuk master data, pengguna, peran, dan audit; tidak ada ketentuan akses isi rapat, dan keputusan interim D1 menyatakan Super Admin tidak melihat isi rapat tanpa penugasan atau keterlibatan. Karena itu menu dan halaman alur kerja disembunyikan, bukan ditampilkan kosong. Keterlibatan eksplisit yang sudah ada (izin akses rapat) tetap membuka rapat tersebut. Pertanyaan apakah Super Admin perlu akses baca ke alur kerja ada di dokumen keputusan.

| ID | Pri | Modul | Role | Prasyarat | Langkah | Hasil diharapkan | Hasil aktual | Status | Catatan |
|---|---|---|---|---|---|---|---|---|---|
| S1 | P0 | Super Admin | super_admin | Login baru (data seed) | 1. Masuk sebagai Super Admin. 2. Lihat sidebar dan halaman awal | Sidebar hanya Organisasi, Pengguna & Hak Akses, Audit Log; langsung berada di Organisasi (bukan dasbor kosong); logo di header menuju Organisasi | | Belum Diuji | |
| S2 | P0 | Super Admin | super_admin | Login | 1. Ketik langsung `/demo/dashboard`, `/demo/meetings`, `/demo/meetings/mtg-203`, `/demo/minutes`, `/demo/decisions`, `/demo/action-items`, `/demo/approvals`, `/demo/calendar`, `/demo/participants`, `/demo/archive`, `/demo/reports`, `/demo/meetings/new` | `/demo/dashboard` dialihkan ke Organisasi; semua rute lain menampilkan "Halaman tidak tersedia" tanpa data apa pun dan tautan **Ke Administrasi** | | Belum Diuji | |
| S3 | P0 | Super Admin | super_admin | Login | 1. Buka Organisasi, Pengguna, Undang Pengguna, Audit Log, Akun, Notifikasi. 2. Ubah peran/nonaktifkan pengguna, kelola organisasi, ekspor audit | Semua fungsi administrasi tetap berfungsi seperti sebelumnya | | Belum Diuji | |
| S4 | P1 | Super Admin | super_admin | Login | 1. Ketik `hendra` di kolom cari header. 2. Ketik `rapat` | Placeholder "Cari pengguna…"; hanya hasil Pengguna; Enter pada kueri tanpa saran membuka Pengguna dengan kata kunci; tidak ada hasil rapat/notulen/keputusan/tugas | | Belum Diuji | |
| S5 | P1 | Super Admin | super_admin | Layar ponsel (≈390 px) | 1. Buka menu navigasi | Hanya kelompok Administrasi; tidak ada Ruang Kerja | | Belum Diuji | |
| S6 | P0 | Super Admin | direktur_unit lalu super_admin | Rapat Rahasia Direksi LAZ | 1. Direktur Unit: detail rapat → Kontrol Mode Demo → beri izin akses kepada Super Admin. 2. Masuk sebagai Super Admin | Menu alur kerja muncul; Rapat hanya berisi rapat yang diberi izin tersebut; tidak ada rapat lain, tidak ada tombol Buat Rapat/Buat Tindak Lanjut | | Belum Diuji | |
| S7 | P0 | Super Admin | 7 role lain | Login satu per satu | 1. Periksa sidebar, Dasbor, placeholder pencarian, dan logo | Tidak berubah: 10 menu, Dasbor tampil, "Cari notulen rapat…", logo menuju Dasbor | | Belum Diuji | |
| S8 | P1 | Super Admin | super_admin | Tema Gelap, desktop dan ponsel | 1. Buka Organisasi dan halaman "tidak tersedia" | Terbaca; tidak ada gulir horizontal | | Belum Diuji | |

## Batasan yang diketahui (bukan cacat baru)

- Halaman produksi belum terhubung ke database untuk modul rapat; pembersihan data lama belum dilakukan.
- Rapat dengan status **draft** tidak ada (rapat dimulai sebagai Dijadwalkan). Status kehadiran tidak punya "Terkonfirmasi" terpisah.
- Keputusan belum dapat dibuat/disunting terpisah dari notulen; belum ada pemilik/tenggat/status keputusan.
- Lampiran berkas belum ada (hanya tautan/catatan). Tata letak PDF khusus belum ada.
- Rapat "Sampai Selesai" belum dapat disimpan di database nyata (kolom `ends_at` wajib terisi); hanya di Mode Demo.
- Teks umpan balik pada editor notulen/tugas bersama masih memakai kalimat lamanya (mis. "Notulen disetujui."); aksi lain memakai pola "… berhasil …". Konfirmasi batalkan rapat tetap berupa panel inline pada komponen bersama. Penghapusan baris draf (agenda/keputusan) di editor bukan penghapusan data tersimpan sehingga tanpa dialog. Keluar akun dan Matikan Demo tanpa modal.
- Nilai aksi/objek audit tersimpan ("Ubah role", "Action item") dipertahankan di data; hanya tampilannya yang diterjemahkan. Status/peristiwa pada data demo yang sudah tersimpan di peramban sebelum pembaruan istilah tetap memakai teks lama sampai data demo di-reset.
- Pratinjau cetak dinilai dari dialog cetak peramban; header/footer bawaan peramban (URL, tanggal) diatur pengguna di dialog cetak.
- Pencarian global di ponsel: ikon cari menuju halaman Notulen.
- Mode gelap: halaman produksi di balik login nyata belum diperiksa visual; chart bar sederhana (bukan pustaka grafik).
- Pengelompokan Audit Log per role hanya di Mode Demo (log produksi belum menyimpan role saat aksi).
