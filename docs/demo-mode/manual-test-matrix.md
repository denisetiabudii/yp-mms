# Mode Demo — matriks uji manual

**Status: BELUM DIJALANKAN.** Kolom "Hasil aktual" dan "Lulus/Gagal" sengaja kosong. Semua baris di bawah harus dijalankan
oleh penguji di browser. Pengujian otomatis (vitest) hanya mencakup logika domain, penyimpanan, dan isolasi; bukan tampilan.

Persiapan: `NEXT_PUBLIC_DEMO_MODE_ENABLED=true` di `.env.local`, `npm run dev`, buka `/login`, tekan tombol **Mode Demo**
di pojok kanan bawah, lalu **Muat Data Demo**. Tanggal simulasi: **10 Nov 2026**.

Akun (email / kata sandi): `<slug>@demo.invalid` / `Demo-<slug>-2026`, slug: `super-admin`, `ceo`, `direktur-unit`,
`manager`, `kepala-divisi`, `notulis`, `staff`, `pimpinan-rapat`.

## A. Lingkungan dan siklus hidup

| ID | Skenario | Role awal | Data awal | Aksi | Hasil yang diharapkan | Hasil aktual | Lulus/Gagal |
|---|---|---|---|---|---|---|---|
| A1 | Demo mati secara bawaan | — | Instalasi baru (hapus data situs) | Buka `/login` | Login produksi tampil normal; tombol Mode Demo ada; tidak ada data demo | | |
| A2 | Aktivasi pertama | — | A1 | Mode Demo → Muat Data Demo | Dialihkan ke `/demo/login`; riwayat berisi "Data demo diinisialisasi" dan "Mode demo diaktifkan" | | |
| A3 | Login valid | — | A2 | Pilih akun Manager → Masuk | Masuk ke `/demo/dashboard`; spanduk MODE DEMO menampilkan peran dan tanggal simulasi | | |
| A4 | Login salah | — | A2 | Email benar, kata sandi salah | Pesan "Email atau kata sandi demo salah."; tidak masuk | | |
| A5 | Ganti akun | Manager | A3 | Mode Demo → Masuk sebagai Notulis | Identitas berganti; data sama (tidak ada salinan); riwayat mencatat pergantian | | |
| A6 | Keluar | Notulis | A5 | Menu profil → Keluar | Kembali ke `/demo/login` | | |
| A7 | Bertahan setelah refresh | Manager | Buat satu rapat | Muat ulang (F5) | Tetap masuk; rapat masih ada | | |
| A8 | Matikan ≠ reset | Manager | Ada rapat buatan sendiri | Mode Demo → Matikan Demo | Kembali ke login produksi; tidak ada penyimpanan yang hilang | | |
| A9 | Aktifkan kembali | — | A8 | Mode Demo → Aktifkan Demo → masuk | Rapat buatan sendiri masih ada; riwayat memuat "Nonaktifkan" lalu "Aktifkan" | | |
| A10 | Reset | — | A9 | Reset Data Demo → Ya, reset | Data kembali awal; riwayat kosong (tanpa peristiwa reset); demo OFF | | |
| A11 | Rute produksi tetap terlindungi | — | Demo ON, belum masuk produksi | Buka `/dashboard`, `/users`, `/meetings` | Dialihkan ke `/login` (bukan data demo) | | |
| A12 | Demo dimatikan lewat env | — | Build tanpa flag | Buka `/demo/login` | Dialihkan ke `/login`; tidak ada tombol Mode Demo | | |

## B. Visibilitas rapat per role (data awal)

| ID | Skenario | Role | Aksi | Hasil yang diharapkan | Aktual | L/G |
|---|---|---|---|---|---|---|
| B1 | Super Admin tidak otomatis melihat rapat | Super Admin | Buka Rapat | Daftar kosong; menu Organisasi, Pengguna, Audit Log ada | | |
| B2 | CEO | CEO | Buka Rapat; buka `[DEMO] Rapat Rahasia Direksi LAZ` | Melihat rapat Umum/Internal; rapat Rahasia hanya yang diberi izin eksplisit (mtg-103) | | |
| B3 | Direktur Unit | Direktur Unit | Buka Rapat | Melihat rapat unit LAZ (Umum/Internal/Rahasia miliknya) | | |
| B4 | Manager (Program) | Manager | Buka Rapat | Rapat Program; tidak melihat mtg-103 | | |
| B5 | Kepala Divisi (Fundraising) | Kepala Divisi | Buka Rapat | Rapat Umum LAZ; tidak melihat rapat Internal Program (mtg-101) | | |
| B6 | Notulis | Notulis | Buka Rapat | Rapat yang ia notulis-kan (mtg-101/102/103) | | |
| B7 | Staff | Staff | Buka `/demo/meetings/mtg-103` | "Rapat tidak ditemukan" (sama dengan ID yang tidak ada) | | |
| B8 | Pimpinan Rapat | Pimpinan Rapat | Buka Rapat | Rapat yang ia pimpin (mtg-101, mtg-102) | | |

## C. Rapat

| ID | Skenario | Role | Data awal | Aksi | Hasil yang diharapkan | Aktual | L/G |
|---|---|---|---|---|---|---|---|
| C1 | Hanya pengelola yang membuat | Staff / Notulis / CEO | — | Buka Buat Rapat → simpan | Ditolak "Anda tidak berwenang" | | |
| C2 | Manager membuat rapat | Manager | — | Buat rapat di Program: pimpinan Demo Pimpinan Rapat, notulis Demo Notulis, peserta Demo Staff, 1 agenda | Nomor rapat `YP/LAZ/PRG/008/XI/2026`; muncul di daftar, kalender, dasbor | | |
| C3 | Validasi | Manager | — | Kosongkan judul / luring tanpa lokasi / selesai ≤ mulai | Pesan Indonesia per kolom | | |
| C4 | Undangan | Staff | C2 | Buka Notifikasi | Ada "Undangan rapat" untuk rapat baru; belum dibaca | | |
| C5 | Ubah jadwal wajib alasan | Manager | C2 | Ubah tanggal tanpa alasan, lalu dengan alasan | Ditolak, lalu tersimpan; peserta menerima pengingat; riwayat memuat alasan | | |
| C6 | Batalkan | Manager | C2 | Batalkan dengan alasan ≥ 5 karakter | Status Dibatalkan; peserta diberi tahu; tidak dapat diubah lagi | | |
| C7 | Mulai/selesaikan | Pimpinan Rapat | C2 | Mulai rapat → Selesaikan rapat | Status berurutan; tidak bisa mundur | | |
| C8 | Izin akses | Direktur Unit | mtg-103 | Beri akses ke Demo Manager | Manager dapat membuka mtg-103; dicabut → tidak lagi | | |
| C9 | Peserta mengisi kehadiran | Staff | C2 | Peserta Rapat → pilih rapat → ubah statusnya sendiri → simpan | Tersimpan; tidak bisa mengubah baris orang lain | | |

## D. Notulen, keputusan, persetujuan

| ID | Skenario | Role | Data awal | Aksi | Hasil yang diharapkan | Aktual | L/G |
|---|---|---|---|---|---|---|---|
| D1 | Hanya notulis rapat yang menyusun | Staff / Manager | C7 | Buka notulen rapat | Hanya baca | | |
| D2 | Draft dan keputusan | Notulis | C7 | Isi pembahasan, kesimpulan, 1 keputusan "perlu tindak lanjut" → Simpan draft | Status Draf; "Notulen dibuat" di riwayat | | |
| D3 | Ajukan tidak lengkap | Notulis | D2 | Kosongkan kesimpulan → Ajukan | Pesan validasi; tidak diajukan | | |
| D4 | Ajukan | Notulis | D2 | Ajukan untuk review | Versi 1; pimpinan menerima notifikasi | | |
| D5 | Setujui tidak tertahan (hanya ditandai) | Pimpinan Rapat | D4 | Amati tombol Setujui (jangan diklik: dipakai pada D6); buka Keputusan | Setujui tersedia. Keputusan perlu tindak lanjut tampil "Belum ada tindak lanjut" dengan banner penanda (PRD §7, §10; keputusan PD-1) | | |
| D6 | Minta revisi wajib komentar | Pimpinan Rapat | D4 | Minta revisi tanpa komentar, lalu dengan komentar | Ditolak, lalu status Revisi; notulis diberi tahu | | |
| D7 | Perbaikan dan versi baru | Notulis | D6 | Ubah → Ajukan lagi | Versi 2 "Perbaikan setelah review" | | |
| D8 | Persetujuan | Pimpinan Rapat | D7 (E2 tidak lagi disyaratkan) | Setujui | Disetujui; read-only; notulis dan peserta diberi tahu. Bila keputusan belum bertindak lanjut: muncul pemberitahuan, persetujuan tetap berhasil | | |
| D9 | Amandemen | Notulis | D8 | Mulai amandemen tanpa alasan, lalu dengan alasan | Ditolak, lalu Draft; versi disetujui tetap di riwayat | | |
| D10 | Persetujuan | Pimpinan Rapat | Data awal | Setujui notulen mtg-102 | Berhasil; keputusan yang tugasnya dibatalkan ditandai "Belum ada tindak lanjut" | | |

## E. Action item

| ID | Skenario | Role | Data awal | Aksi | Hasil yang diharapkan | Aktual | L/G |
|---|---|---|---|---|---|---|---|
| E1 | PIC tidak dapat membuat | Staff | D4 | Buat action item dari keputusan | Ditolak | | |
| E2 | Pimpinan membuat dari keputusan | Pimpinan Rapat | D4 | Dari Keputusan → Action item: PIC Staff, verifikator Pimpinan, tanggal ≥ 10 Nov **dan jam batas** | Dibuat `AI-…`; terhubung ke rapat dan keputusan; batas waktu tampil dengan jam; PIC diberi tahu | | |
| E3 | Verifikator ≠ PIC | Pimpinan Rapat | E2 | Verifikator = PIC | Ditolak | | |
| E4 | Deadline lampau / jam kosong | Pimpinan Rapat | E2 | Tanggal sebelum 10 Nov; lalu tanggal 10 Nov dengan jam sebelum 09:00; lalu tanpa jam | Ditolak semuanya (tenggat lampau ditolak adalah penyederhanaan demo, keputusan N15; jam wajib: PRD §8.2) | | |
| E5 | Update progres | Staff | E2 | Progres 50% + catatan | Status Berjalan | | |
| E6 | Selesai butuh catatan/bukti | Staff | E5 | Ajukan verifikasi tanpa catatan/bukti, lalu dengan tautan | Ditolak, lalu Menunggu verifikasi; verifikator diberi tahu | | |
| E7 | PIC tidak bisa memverifikasi sendiri | Staff | E6 | Buka bagian verifikasi | Tidak tersedia | | |
| E8 | Verifikasi | Pimpinan Rapat | E6 | Minta perbaikan tanpa komentar, lalu setujui | Ditolak, lalu Selesai; PIC diberi tahu | | |
| E9 | Ubah penugasan | Pimpinan Rapat | act-101 | Ubah deadline tanpa alasan, lalu dengan alasan; ubah **hanya jam** dengan alasan | Ditolak, lalu tersimpan di riwayat; perubahan jam saja juga tercatat | | |
| E10 | Terlambat dihitung dari tanggal simulasi | Staff | Data awal (act-001..) | Buka Tindak Lanjut dan Dasbor | Item dengan deadline sebelum 10 Nov ditandai terlambat. Data lama tanpa jam berakhir 23:59; tugas baru dengan jam lewat dari jam simulasi ditandai terlambat | | |

## F. Halaman lain

| ID | Skenario | Role | Aksi | Hasil yang diharapkan | Aktual | L/G |
|---|---|---|---|---|---|---|
| F1 | Dasbor mengikuti data | Manager | Selesaikan C2 lalu buka Dasbor | Jumlah rapat dan statistik bertambah sesuai | | |
| F2 | Kalender | Manager | Buka Kalender | Rapat baru muncul pada tanggalnya; mode bulan/minggu/agenda bekerja | | |
| F3 | Pencarian | Manager | Cari judul rapat di kolom cari header | Hasil di Notulen Rapat; rapat Rahasia tidak muncul bagi yang tidak berhak | | |
| F4 | Arsip | Manager | Buka Arsip | Hanya rapat Selesai/Dibatalkan yang boleh dilihat; cari teks notulen | | |
| F5 | Laporan | Direktur Unit | Buka Laporan, ganti jenis, ekspor CSV | Angka sama dengan dasbor; CSV sesuai filter | | |
| F6 | Notifikasi baca/belum | Staff | Tandai satu dibaca; muat ulang | Status baca bertahan; lonceng header ikut berubah | | |
| F7 | Organisasi | Super Admin | Tambah departemen, ubah nama, nonaktifkan | Muncul di formulir rapat; nonaktif tidak bisa dipilih; turunan ikut nonaktif | | |
| F8 | Pengguna | Super Admin | Ubah role Demo Staff ke Manager | Seketika memengaruhi hak (mis. dapat membuat rapat jika berpenugasan) | | |
| F9 | Super Admin terakhir | Super Admin | Turunkan role akun sendiri | Ditolak "Minimal harus ada satu Super Admin aktif." | | |
| F10 | Undangan lokal | Super Admin | Undang pengguna | Tercatat Diundang; tidak ada email; tidak bisa masuk | | |
| F11 | Audit Log | Super Admin | Buka Audit Log; filter; ekspor CSV | Semua langkah di atas tercatat satu kali dengan pelaku yang benar; tanpa kata sandi | | |
| F12 | Akun | Staff | Ubah nama tampilan | Tersimpan; nama baru di seluruh halaman; duplikat ditolak | | |
| F13 | Halaman admin ditolak | Staff | Buka `/demo/users` langsung | "Akses ditolak" | | |

## G. Isolasi

| ID | Skenario | Aksi | Hasil yang diharapkan | Aktual | L/G |
|---|---|---|---|---|---|
| G1 | Tanpa jaringan ke Supabase | DevTools → Network, lakukan A3–F12 | Tidak ada permintaan ke host Supabase | | |
| G2 | Tanpa Supabase | Hapus/salah-kan `NEXT_PUBLIC_SUPABASE_*`, jalankan demo | `/demo/*` tetap berfungsi | | |

## Z. Penyelarasan PRD (ditambahkan setelah PRD asli dibaca)

Baris di bawah memeriksa perilaku yang dikoreksi. Tes otomatis padanannya ada di `tests/unit/demo-prd-alignment.test.ts` (tingkat domain). **Antarmuka belum pernah diuji di peramban**; kolom Aktual dan L/G sengaja kosong.

| ID | Skenario | Role | Data awal | Aksi | Hasil yang diharapkan | Aktual | L/G |
|---|---|---|---|---|---|---|---|
| Z1 | Notulis melengkapi daftar hadir | Notulis | Rapat dengan notulis = Demo Notulis | Daftar Peserta → ubah kehadiran beberapa peserta → Simpan | Tersimpan; tombol tambah dan hapus peserta tidak tersedia bagi notulis | | |
| Z2 | Peserta hanya barisnya sendiri | Staff | Rapat yang diikuti Staff | Daftar Peserta | Hanya baris sendiri yang dapat diubah | | |
| Z3 | Moderator opsional | Manager | — | Buat rapat tanpa moderator; lalu dengan moderator | Keduanya berhasil; moderator tampil di detail dan menjadi peserta | | |
| Z4 | Notulis ditetapkan kemudian | Manager | Rapat berstatus Berlangsung | Detail rapat → Kontrol Mode Demo → Tetapkan notulis | Berhasil walau rapat sudah dimulai; notulis baru menjadi peserta | | |
| Z5 | Peserta dari unit lain | Manager | — | Buat rapat di satu unit; pilih pimpinan dan peserta dari unit lain dan pimpinan grup | Diterima; pilihan orang dikelompokkan, unit rapat lebih dulu | | |
| Z6 | Atribut keputusan | Notulis | Notulen draf | Isi kategori dan penanggung jawab pada keputusan → Simpan, Ajukan | Tersimpan; tampil di daftar Keputusan | | |
| Z7 | Catatan tanpa penugasan | Notulis / Pimpinan | Rapat dengan keputusan | Kontrol Mode Demo → Catatan tanpa penugasan → Tambah catatan | Tercatat; tidak muncul sebagai tindak lanjut dan tidak mengubah penanda keputusan | | |
| Z8 | Riwayat penugasan | Super Admin | — | Pengguna → ubah penugasan seorang pengguna → buka kembali | "Riwayat penugasan" menampilkan yang berakhir dan yang baru | | |
| Z9 | Lima status | Pimpinan Rapat | Tugas Menunggu verifikasi | Minta perbaikan | Status kembali Berjalan; tidak ada status "Perlu perbaikan" | | |
