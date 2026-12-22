# Panduan Serah Terima YP-MMS

Untuk pengelola aplikasi di Yuk Peduli, dan untuk pengembang yang kelak merawatnya. Bagian 1–5 tidak memerlukan kemampuan teknis. Bagian 6–8 untuk orang teknis.

## 1. Apa yang dipegang Yuk Peduli

Isi tabel ini saat serah terima. **Jangan tulis kata sandi di dokumen ini.** Simpan di pengelola kata sandi milik Yayasan.

| Layanan | Gunanya | Pemilik akun | Kontak cadangan |
|---|---|---|---|
| Domain | Alamat aplikasi dan pengirim e-mail | | |
| Vercel | Menjalankan aplikasi | | |
| Supabase | Database, login, berkas lampiran | | |
| Pengirim e-mail (mis. Resend) | Undangan akun dan atur ulang kata sandi | | |
| Repositori kode (bila diserahkan) | Kode aplikasi | | |

Aturan: tiap layanan punya minimal **dua** orang yang bisa masuk, dan verifikasi 2 langkah dinyalakan.

## 2. Siapa melakukan apa

| Peran | Tugas pengelolaan |
|---|---|
| **Super Admin** | Akun, penugasan, struktur organisasi, pengaturan. Tidak membaca isi rapat. |
| **CEO** (atau wakilnya) | Menyetujui perubahan hak akses yang diajukan Super Admin. Dapat melihat semua rapat. |
| **Pengelola unit** (Direktur, Manager, Koordinator) | Membuat rapat dan menunjuk penanggung jawab. |

Alur sehari-hari rapat ada di [ALUR_APLIKASI_SATU_HALAMAN.md](ALUR_APLIKASI_SATU_HALAMAN.md).

## 3. Mengelola pengguna

**Menambah orang**
1. Super Admin membuka **Pengguna**, lalu mengundang dengan nama dan e-mail.
2. Beri penugasan: unit dan jabatan. Peran mengikuti jabatan.
3. Bila muncul pesan perlu persetujuan, CEO membuka **Persetujuan Administrasi**, memverifikasi kata sandinya, lalu menyetujui. Ulangi perubahan tadi dalam 30 menit.
4. Orang itu membuka e-mail undangan dan membuat kata sandinya.

**Orang pindah unit:** ubah penugasannya, jangan membuat akun baru, supaya riwayatnya tetap.

**Orang keluar:** **nonaktifkan** akunnya, jangan dihapus. Bila ia penanggung jawab rapat, aplikasi meminta penggantinya lebih dulu. Lakukan pada hari yang sama.

**Ponsel untuk verifikasi 2 langkah hilang:** Super Admin membuka **Pengguna → Ubah → Atur ulang verifikasi 2 langkah**. Pastikan dulu orangnya benar, misalnya dengan bertemu atau menelepon nomor yang sudah dikenal.

## 4. Pemeriksaan berkala

| Kapan | Yang dilakukan |
|---|---|
| Mingguan | **Organisasi → Kesehatan Sistem**: tidak boleh ada tanda merah. |
| Bulanan | Cek daftar pengguna: nonaktifkan yang sudah keluar. Lihat **Audit Log** untuk perubahan yang tidak dikenal. Bayar tagihan server. |
| Tiga bulanan | Uji memulihkan cadangan (bagian 6). Cadangan yang tidak pernah dicoba belum tentu bisa dipakai. |
| Tahunan | Perpanjang domain. |

## 5. Bila ada masalah

| Gejala | Coba dulu |
|---|---|
| Tidak bisa masuk | Pakai **Lupa kata sandi**. Cek akunnya masih aktif. |
| E-mail undangan tidak sampai | Cek folder spam, lalu setelan pengirim e-mail di Supabase. |
| Tombol simpan menampilkan pesan merah | Baca daftar di atas tombol; biasanya ada isian wajib atau peserta dari tingkat atas yang kurang. |
| "Menunggu persetujuan" | Perubahan itu perlu disetujui penanggung jawab utama atau CEO. |
| Seseorang tidak melihat sebuah rapat | Cek penugasannya, klasifikasi rapat, dan apakah ia peserta. Rapat Rahasia hanya untuk yang terlibat, diberi izin, dan CEO. |
| Aplikasi tidak bisa dibuka sama sekali | Cek halaman status Vercel dan Supabase, lalu hubungi perawat aplikasi. |

**Bila diduga ada akun yang disalahgunakan:** nonaktifkan akunnya, catat jamnya, jangan menghapus apa pun, lalu hubungi perawat aplikasi.

Saat melapor, sertakan: akun apa, halaman apa, jam berapa, yang diharapkan, yang terjadi, dan tangkapan layar.

## 6. Cadangan dan pemulihan (teknis)

- **Database:** paket Supabase Pro membuat cadangan harian (disimpan 7 hari). Pulihkan dari dashboard Supabase, menu **Database → Backups**. Paket Free tidak punya cadangan dan tidak boleh dipakai untuk data asli.
- **Berkas lampiran tidak ikut** cadangan database Supabase. Unduh berkala secara terpisah.
- **Cadangan tambahan di komputer sendiri:** `npm run backup`, lihat [PANDUAN_ALAT_BACKUP.md](PANDUAN_ALAT_BACKUP.md). Simpan kata sandi enkripsinya; tanpa itu cadangan tidak bisa dibuka.
- Pulihkan selalu ke database **kosong** dulu, periksa, baru dipakai.

## 7. Memasang dan memperbarui (teknis)

- **Susunan:** Next.js (aplikasi web) di Vercel; Supabase (Postgres, login, aturan hak akses per baris, penyimpanan berkas, pembaruan langsung, penjadwal).
- **Wilayah:** database Supabase dan fungsi Vercel harus berada di kota yang sama. Yang disarankan Singapura, dengan fungsi Vercel `sin1` (**Settings → Functions → Function Regions**). Wilayah Supabase tidak bisa diubah setelah proyek dibuat. Catat wilayah keduanya, karena itulah jawaban bila ditanya di mana data disimpan dan diproses.
- **Memasang dari nol:** [PANDUAN_DATABASE_BARU.md](PANDUAN_DATABASE_BARU.md). Nama variabel pengaturan ada di `.env.local.example`.
- **Perubahan database** hanya lewat berkas migrasi baru di `supabase/`, tidak diubah langsung di dashboard. Cadangkan dulu.
- **Sebelum memperbarui versi aktif:** jalankan `npm test`, `npm run lint`, dan `npm run db:check`; coba di lingkungan terpisah; baru pasang ke yang dipakai.
- **Kunci rahasia** (`SUPABASE_SECRET_KEY` dan lainnya) hanya di pengaturan server, tidak di kode, pesan, atau tangkapan layar. Bila bocor, ganti segera.

## 8. Bila tidak ingin memakai Vercel atau Supabase

**Vercel relatif mudah diganti.** Aplikasi ini Next.js biasa (`npm run build`, lalu `npm run start`).

| Pengganti hosting | Cocok bila | Catatan |
|---|---|---|
| Server sendiri (VPS) | Ada orang yang bisa mengurus Linux | Harus mengurus HTTPS, pembaruan, dan pemantauan sendiri |
| Layanan hosting Node.js (mis. Railway, Render) | Ingin tanpa mengurus server | Belum pernah diuji dengan aplikasi ini |
| Hosting cPanel biasa | **Tidak disarankan** | Umumnya tidak cocok untuk Next.js |

**Supabase tidak mudah diganti.** Login, aturan hak akses, lampiran, pembaruan langsung, dan penjadwal bergantung padanya.

| Pengganti database | Akibatnya |
|---|---|
| **Supabase dipasang di server sendiri** (resmi, lewat Docker) | Kode hampir tidak berubah. Cadangan, keamanan, pembaruan, dan pemantauan jadi tanggung jawab sendiri. Minimum 4 GB RAM, 2 inti, 40 GB SSD; disarankan 8 GB, 4 inti, 80 GB. Perlu server e-mail sendiri. |
| Database lain (Postgres biasa, MySQL, dan sejenisnya) | **Perlu menulis ulang bagian besar aplikasi.** Itu proyek baru dengan biaya tersendiri. |

Alasan yang wajar untuk memasang sendiri: data wajib berada di server milik Yayasan atau di Indonesia. Kalau hanya untuk menghemat biaya, hitung dulu waktu orang yang mengurusnya.

Pemasangan di server sendiri belum pernah diuji untuk aplikasi ini; uji dulu sebelum dijanjikan.

## 9. Daftar serah terima

- [ ] Tabel bagian 1 terisi, verifikasi 2 langkah menyala di semua akun layanan
- [ ] Paket berbayar dan cadangan aktif
- [ ] Wilayah fungsi Vercel sama dengan wilayah database (disarankan Singapura, `sin1`)
- [ ] Akun CEO dan Super Admin asli dibuat; akun uji dan data uji tidak ikut
- [ ] Pendaftaran umum dimatikan di Supabase, panjang kata sandi minimal 10
- [ ] Satu kali latihan memulihkan cadangan berhasil
- [ ] Pelatihan selesai
- [ ] Nama dan kontak perawat aplikasi tercatat
