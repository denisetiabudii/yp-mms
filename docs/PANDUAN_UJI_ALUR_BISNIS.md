# Panduan Uji Alur Bisnis YP-MMS

Untuk developer yang menguji aplikasi dengan akunnya sendiri sebelum presentasi ke klien. Setiap skenario berisi akun yang dipakai, langkah, dan hasil yang harus terlihat. Centang ☐ bila sesuai; catat nomor skenario bila tidak sesuai.

Lingkungan: database dan Vercel yang sekarang adalah **lingkungan pengembangan**. Data uji boleh dibuat bebas; beri awalan `[UJI]` pada judul agar mudah dikenali.

---

## Daftar isi

0. Persiapan (akun, peran, struktur organisasi, integrasi opsional)
1. Administrasi (Super Admin)
2. Rapat
3. Notulen dan persetujuan
4. Keputusan dan tindak lanjut
5. Notifikasi (aplikasi, e-mail, WhatsApp)
6. Arsip, pencarian, dasbor, laporan
7. Hak akses dan keamanan
8. Integrasi (kalender, WhatsApp, e-mail, asisten AI)
9. Mode Demo
10. Lampiran: matriks hak lihat, daftar periksa akhir

---

## 0. Persiapan

### 0.1 Akun Super Admin milik Anda

1. Masuk dengan akun Super Admin yang sudah ada.
2. **Pengguna & Hak Akses → Undang Pengguna.** Isi nama Anda, e-mail Anda, peran **Super Admin**, dan satu penugasan (unit + jabatan). Klik **Kirim Undangan**.
3. Buka e-mail undangan, klik tautannya, buat kata sandi.
4. Masuk dengan akun baru. ☐ Halaman awal adalah **Organisasi** (Super Admin tidak punya dasbor rapat).

### 0.1b Opsi cepat: akun dummy yang sudah ada + satu akun e-mail asli

Database pengembangan sudah memiliki akun untuk kedelapan peran (Super Admin, CEO, Direktur Unit, Manager, Kepala Divisi, Notulis, Pimpinan Rapat, Staff) dengan penugasan di unit "[UJI] Unit Pengujian" dan "[UJI] Departemen Pengujian". Kata sandi sementara ada di berkas akun uji lokal Anda (jangan disalin ke dokumen ini). Dengan opsi ini Anda dapat **melewati 0.2** dan membuat hanya satu akun asli:

- **Akun asli Anda:** undang lewat Super Admin dengan e-mail asli, peran **Staff** di "[UJI] Departemen Pengujian" (menerima undangan rapat, tugas, perbaikan, verifikasi). Peran dapat diganti kapan saja lewat Pengguna & Hak Akses untuk mencoba sudut pandang lain.
- **"Orang luar" (tidak boleh melihat rapat unit lain):** Kepala Divisi di departemen lain (mis. Siti Rahmawati di "[UJI-ISO] Departemen B").
- **Hanya akun asli yang dapat menguji:** e-mail undangan sungguhan, lupa kata sandi, serta salinan e-mail/WhatsApp (5.2). Akun dummy tidak punya kotak masuk; notifikasi dalam aplikasi tetap sama untuk semua akun.
- Gunakan profil peramban terpisah untuk setiap akun yang masuk bersamaan.

### 0.2 Satu akun untuk setiap peran (memakai satu kotak masuk)

Gmail menerima alamat dengan tanda `+`: semua e-mail ke `namaanda+manager@gmail.com` masuk ke `namaanda@gmail.com`, tetapi bagi aplikasi itu akun yang berbeda. Undang delapan akun dari akun Super Admin Anda:

| Akun | Peran | Penugasan yang disarankan |
|---|---|---|
| `…+ceo@` | CEO | Grup (jabatan CEO) |
| `…+direktur@` | Direktur Unit | Unit A (Direktur) |
| `…+manager@` | Manager | Departemen A1 di Unit A |
| `…+kadiv@` | Kepala Divisi | Divisi A1-x di Departemen A1 |
| `…+notulis@` | Notulis | Unit A |
| `…+pimpinan@` | Pimpinan Rapat | Unit A |
| `…+staff@` | Staff | Departemen A1 |
| `…+luar@` | Staff | Unit B (untuk menguji bahwa orang unit lain TIDAK melihat rapat) |

Gunakan beberapa profil peramban (Chrome: Profil, atau jendela Samaran + peramban lain) agar beberapa peran dapat masuk bersamaan.

### 0.3 Struktur organisasi minimal

Lihat skenario 1.1. Diperlukan: Grup → Unit A (+ Departemen A1 → Divisi) dan Unit B, serta jabatan CEO, Direktur, Manager, Kepala Divisi, Staff, Notulis, Koordinator.

### 0.4 Integrasi opsional (bila ingin menguji bagian 5 dan 8 sepenuhnya)

Diisi sebagai **Environment Variables** di Vercel (Settings → Environment Variables), lalu deploy ulang. Nama lengkap ada di `.env.local.example`.

| Fitur | Variabel | Dari mana |
|---|---|---|
| Alamat aplikasi untuk tautan | `NEXT_PUBLIC_SITE_URL` | URL Vercel Anda |
| E-mail notifikasi | `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` | resend.com (verifikasi domain pengirim, atau gunakan alamat uji Resend ke e-mail akun Resend Anda) |
| WhatsApp otomatis | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Meta for Developers → WhatsApp → API Setup (nomor uji gratis; daftarkan nomor penerima Anda di sana) |
| Asisten AI (gratis, untuk uji) | `AI_ASSISTANT_ENABLED=true`, `AI_PROVIDER=groq`, `GROQ_API_KEY` | console.groq.com (kuota gratis; nyalakan Zero Data Retention di Data Controls) |
| Asisten AI (Claude, berbayar) | `AI_ASSISTANT_ENABLED=true`, `ANTHROPIC_API_KEY` | console.anthropic.com (pasang batas belanja) |
| Pengirim terjadwal | `CRON_SECRET` | String acak panjang buatan Anda |

`SUPABASE_SECRET_KEY` harus sudah terpasang (dipakai undangan dan pengirim notifikasi). Periksa semua di **Organisasi → Kesehatan Sistem**: ☐ semua butir wajib hijau.

---

## 1. Administrasi (akun: Super Admin)

### 1.1 Struktur organisasi
> **Penting:** menambah atau menonaktifkan unit, departemen, divisi, dan membuat tim **perlu persetujuan CEO**. Pertama kali disimpan, muncul "Menunggu persetujuan… ulangi perubahan ini dalam 30 menit" dan permintaan masuk ke **Persetujuan Admin** milik CEO. Setelah CEO menyetujui (dengan kata sandinya sendiri), **ketik dan simpan ulang** perubahan yang sama. Setiap penambahan butuh satu persetujuan; nonaktifkan unit berlaku juga untuk turunannya (dialog menyebut jumlahnya). Bagian di bawah halaman seperti Pengaturan dan Tim terlipat; buka dulu bagiannya.
1. **Organisasi**: tambah Unit, Departemen di bawahnya, Divisi di bawah departemen; ubah nama; nonaktifkan lalu aktifkan lagi.
2. ☐ Jenis anak mengikuti induk (unit → departemen → divisi). ☐ Menonaktifkan induk ikut menonaktifkan anak. ☐ Tidak bisa mengaktifkan anak di bawah induk nonaktif.
3. Tambah jabatan di Master Jabatan. ☐ Jabatan terlihat di daftar.
4. **Jabatan per Unit** (kartu di bawah struktur): pilih sebuah departemen. ☐ Daftar jabatannya muncul beserta hak aksesnya; CEO tidak ada di departemen, ada di grup. Tambahkan jabatan "CEO" ke departemen itu (hak akses CEO) lalu hapus lagi. ☐ Jabatan yang masih dipegang akun tidak bisa dihapus. ☐ Unit/departemen/divisi yang baru dibuat langsung punya jabatan bawaan sesuai tingkatnya.
5. **Penugasan yang belum selaras**: ☐ akun lama yang rolenya berbeda dari hak akses jabatannya terdaftar di kartu itu. Klik **Selaraskan role akun dengan jabatan…** dan konfirmasi. ☐ Role akun-akun itu berubah mengikuti jabatan dan tercatat di Audit Log ("Role pengguna mengikuti jabatannya").
6. **Keamanan Sesi Masuk**: ☐ batas umur sesi tampil (awal 8 jam). Ubah ke 2 lalu simpan. ☐ Nilai di luar 1–72 ditolak. ☐ Akun yang masuk lebih dari batas itu harus masuk lagi pada permintaan berikutnya. Kembalikan ke 8.

### 1.2 Pengaturan rapat
1. **Organisasi → Pengaturan**: tambah jenis rapat; ubah SLA tinjauan notulen; atur aturan penyelesaian tindak lanjut per unit (catatan atau bukti / bukti wajib).
2. **Lampiran**: ubah batas ukuran (mis. 5 MB) dan jenis berkas. ☐ Unggahan lebih besar ditolak (skenario 3.3).
3. **Template notulen**: isi petunjuk dan kerangka pembahasan untuk satu jenis rapat. ☐ Notulen baru jenis itu terisi kerangka tersebut (skenario 3.1).

### 1.3 Tim dan komite
1. **Organisasi → Tim dan Komite → Tambah tim** "[UJI] Komite Audit". **Atur anggota**: centang Staff, Notulis, dan akun Unit B. **Simpan anggota**.
2. ☐ Nama tim ganda ditolak. ☐ Super Admin tidak bisa dijadikan anggota.
3. Nonaktifkan tim. ☐ Tim tidak muncul lagi di form rapat (skenario 2.1).

### 1.4 Pengguna
1. **Hak akses mengikuti jabatan.** Ubah penugasan sebuah akun Staff menjadi jabatan Manager di sebuah departemen. ☐ Pilihan jabatan hanya yang tersedia di unit/departemen yang dipilih, berlabel "(hak akses: …)". ☐ Role akun berubah menjadi Manager otomatis; kembalikan ke Staff dan role ikut kembali. ☐ Akun yang memegang beberapa jabatan berrole sesuai jabatan tertinggi, tetapi hak Manager hanya berlaku di node jabatan Manager itu: akun Manager di departemen A dan Staff di departemen B tidak melihat rapat Internal departemen B dan tidak bisa membuat rapat di B (uji dengan akun dummy dan dua departemen). ☐ Kolom peran di daftar hanya menawarkan "Jadikan Super Admin" / "Cabut Super Admin"; role lain tidak bisa diubah manual (ubah penugasannya). ☐ Akun itu otomatis keluar dari semua perangkat dan harus masuk lagi. ☐ Riwayat penugasan tercatat.
2. Nonaktifkan akun Staff. ☐ Akun tidak bisa masuk. Aktifkan lagi.
3. Coba nonaktifkan **Manager** yang menjadi satu-satunya penanggung jawab rapat Rahasia. ☐ Sistem meminta memilih pengganti lebih dulu.
4. ☐ Super Admin terakhir yang aktif tidak bisa dinonaktifkan atau diturunkan perannya.
5. **Penugasan Auditor**: tugaskan akun Staff sebagai Auditor (uji di 7.5).
6. **Kamus peran** (`/users/roles`): ☐ hak tiap peran tampil sebagai referensi (hanya baca; keputusan pemilik).

### 1.4b Super Admin Unit dan persetujuan CEO
Butuh: akun Super Admin Grup (Anda), akun CEO, dan satu akun biasa (mis. dummy) untuk ditunjuk sebagai Super Admin Unit.
1. **Organisasi → Super Admin Unit → Tunjuk**: pilih akun biasa dan sebuah unit (mis. LAZ). ☐ Akun itu berubah menjadi Super Admin dengan cakupan unit tersebut; ☐ tercatat di Audit Log.
2. Masuk sebagai Super Admin Unit itu. ☐ **Organisasi** hanya menampilkan unitnya (tanpa pengaturan global seperti jenis rapat, batas lampiran, sesi). ☐ **Pengguna** hanya berisi akun unit itu dan akun yang belum punya penugasan. ☐ Mengubah nama atau menonaktifkan akun di unit lain ditolak. ☐ Menambah departemen di bawah unitnya berhasil; ☐ di unit lain ditolak. ☐ Role akun tidak dapat diubah. ☐ Ia tidak dapat membuka Audit Log atau pengaturan sistem.
3. Kembali sebagai Super Admin Grup. ☐ Daftar Pengguna menampilkan semua akun, tetapi mengubah akun di unit tersebut ditolak ("unit ini diurus Super Admin unitnya"). ☐ Akun di unit lain tetap dapat diubah.
4. **Kedalaman**: ubah unit itu ke "Sampai divisi". Sebagai Super Admin Unit tunjuk satu akun sebagai Super Admin untuk sebuah departemen. ☐ Berhasil; ☐ Super Admin departemen itu tidak dapat menunjuk siapa pun. Coba turunkan kedalaman ke "Unit saja" sebagai Super Admin Grup. ☐ Ditolak selama Super Admin departemen masih ada.
5. **Persetujuan CEO**: sebagai Super Admin Grup coba **Cabut** Super Admin Unit. ☐ Ditolak dengan pesan "perlu persetujuan CEO". Buka **Persetujuan Admin**, ajukan "Mencabut Super Admin" untuk akun itu dengan alasan. ☐ Permintaan tampil di "Permintaan saya"; ☐ CEO menerima notifikasi.
6. Masuk sebagai CEO → **Persetujuan Admin**. ☐ Permintaan tampil. Coba **Setujui** dengan kata sandi salah. ☐ Ditolak. Ulangi dengan kata sandi CEO sendiri. ☐ Disetujui. ☐ Pemohon tidak bisa menyetujui permintaannya sendiri.
7. Kembali sebagai Super Admin Grup dan cabut lagi dalam 30 menit. ☐ Berhasil. ☐ Mencabut sekali lagi (tanpa persetujuan baru) ditolak. ☐ Audit Log mencatat pengajuan, persetujuan, dan pemakaiannya.
8. ☐ Menonaktifkan Super Admin Unit membuat unit kembali dapat diubah oleh Super Admin Grup (tetap memerlukan persetujuan untuk menonaktifkan Super Admin itu sendiri).

### 1.4c Persetujuan semua perubahan hak akses dan Pohon Hak Akses
Butuh: akun Super Admin Grup, CEO, satu Direktur/Mudir unit, dan akun biasa.
1. Sebagai Super Admin Grup, ubah **penugasan** sebuah akun (Pengguna → Ubah penugasan → Simpan). ☐ Perubahan TIDAK langsung tersimpan; muncul pesan bahwa permintaan persetujuan sudah diajukan. ☐ Penugasan lama tetap.
2. Masuk sebagai **Direktur/Mudir unit** akun itu → **Persetujuan Admin**. ☐ Permintaan tampil dengan ringkasan ("Ubah penugasan … : node — jabatan"). Setujui dengan kata sandi Direktur sendiri. ☐ Kata sandi salah ditolak.
3. Kembali sebagai Super Admin Grup dan simpan **perubahan yang sama** dalam 30 menit. ☐ Tersimpan. ☐ Perubahan yang berbeda (jabatan lain) minta persetujuan baru. ☐ Mengulang perubahan yang sama sekali lagi minta persetujuan baru.
4. Ulangi untuk: aktifkan/nonaktifkan akun, jabatan per unit, Auditor, kedalaman, dan penunjukan Super Admin. ☐ Semuanya minta persetujuan. ☐ Penugasan di unit lain tidak dapat disetujui Direktur unit ini (hanya Direktur unit itu atau CEO). ☐ Penugasan di tingkat grup, penugasan Auditor, dan penunjukan Super Admin hanya dapat disetujui CEO atau wakilnya.
5. Sebagai CEO, **Persetujuan Admin → Wakil penyetuju**: tunjuk satu Direktur sebagai wakil. ☐ Wakil dapat menyetujui hal yang menjadi wewenang CEO. Cabut wakil. ☐ Tidak dapat lagi.
6. **Organisasi → Pohon Hak Akses**: ☐ pohon grup sampai divisi tampil; klik sebuah node. ☐ Tampil jabatan dan pemegangnya, wewenang yang turun dari induk, siapa dapat melihat/mengelola rapat, pengurus administrasi, dan penyetuju. ☐ Peringatan muncul untuk unit tanpa Direktur atau tanpa pengelola rapat. ☐ Sebagai Super Admin Unit, hanya subpohon unitnya yang tampil.
7. ☐ Jabatan **Notulis** tersedia di pilihan jabatan setiap unit/departemen/divisi (hak akses Staff).

### 1.4d Mutasi personel antar unit (skenario Unit B kekurangan Manager)
Akun uji (lihat `.local/TEST_ACCOUNTS.local.md`): Super Admin Grup, CEO, Super Admin Unit A, Super Admin Unit B, Direktur Unit A, Direktur Unit B, dan tiga Manager di Unit A. Unit B punya staf tetapi tidak punya Manager. Setiap langkah di bawah minta persetujuan; permintaan diajukan otomatis dan dilihat penyetujunya di **Persetujuan Admin**.
1. **Kebutuhan.** Masuk sebagai Super Admin Unit B → **Mutasi Personel** → ajukan kebutuhan "Manager" untuk Unit B. ☐ Ditolak dengan pesan perlu persetujuan; permintaan terajukan. Masuk sebagai **CEO** → Persetujuan Admin → setujui dengan kata sandi CEO (persetujuan perubahan oleh Super Admin selalu di CEO, bukan Direktur Unit; sesuai pengujian 16 Des 2026). ☐ Direktur Unit A tidak melihat permintaan itu. Kembali sebagai Super Admin Unit B, ajukan lagi. ☐ Kebutuhan tercatat (status "Mencari calon").
2. **Calon.** Masuk sebagai Super Admin Grup → Mutasi Personel. ☐ Super Admin Unit tidak punya tombol ini. Pilih unit sumber **Unit A**, pilih satu Manager, tulis catatan, ajukan. ☐ Status "Menunggu keputusan unit sumber".
3. **Keputusan unit sumber.** ☐ Super Admin Grup dan Super Admin Unit B tidak dapat memutuskan. Masuk sebagai Super Admin Unit A: **Tolak** dengan catatan (uji satu kali; status "Ditolak unit sumber" dan selesai). Ulangi dengan kebutuhan baru, lalu **Setujui pelepasan**. Isi **Catatan keputusan** (5–300 karakter) lebih dulu; kolom ini wajib juga untuk menyetujui. ☐ Ditolak sampai **CEO** menyetujui permintaannya di Persetujuan Admin; ☐ Direktur Unit A dan Direktur Unit B tidak melihat permintaan itu (sesuai pengujian 16 Des 2026: perubahan Super Admin selalu di CEO). Setelah disetujui, ulangi "Setujui pelepasan". ☐ Status "Disetujui unit sumber, siap dilaksanakan".
4. **Pelaksanaan.** Sebagai Super Admin Grup klik **Laksanakan perpindahan**. ☐ Ditolak sampai dua persetujuan ada: "(induk)" lalu "(tujuan)". Keduanya muncul di **CEO atau wakilnya** (Direktur Unit tidak melihatnya); setujui satu, ulangi "Laksanakan perpindahan", lalu setujui yang kedua dan ulangi lagi. ☐ Manager itu berpindah: penugasannya di Unit A berakhir dan ia menjadi Manager di Unit B; sesinya berakhir dan ia diberi tahu. ☐ Mengulang pelaksanaan ditolak.
5. ☐ Audit Log mencatat kebutuhan, calon, keputusan unit sumber, setiap persetujuan, dan mutasi. ☐ Pohon Hak Akses menampilkan Manager itu di Unit B dan tidak lagi di Unit A. ☐ Bila Manager itu penanggung jawab tunggal rapat Rahasia, pelaksanaan ditolak sampai tanggung jawab dialihkan.
6. **Membatalkan.** ☐ Pemohon atau Super Admin Grup dapat membatalkan permintaan yang belum selesai; Super Admin Unit lain tidak.

### 1.4e Hak turun ke anak dan cakupan rapat per node
Butuh: unit "[UJI-H] Unit A" dengan Departemen A1 (akun uji skenario mutasi), serta akun staf di unit dan di departemen. Pakai akun Manager A1 (Departemen A1) dan Direktur Unit A.
1. Sebagai **Direktur Unit A**, buat rapat **Umum** milik Unit A ([UJI] judulnya). ☐ Staf yang bertugas langsung di Unit A melihatnya di kalender. ☐ **Manager A1** (di departemen di bawahnya) **tidak** melihatnya, walau satu unit: anak tidak melihat rapat milik induknya.
2. Di halaman detail rapat itu, kartu **Cakupan rapat** → centang **Departemen A1** → **Simpan cakupan**. ☐ Manager A1 sekarang melihat rapat itu. ☐ Departemen lain di Unit A yang tidak dicentang tetap tidak melihat. ☐ Audit Log mencatat "Ubah cakupan".
3. Buat rapat Umum milik **Departemen A1** (sebagai Manager A1). ☐ Direktur Unit A (induknya) melihatnya; ☐ staf departemen saudara tidak.
4. Rapat **Rahasia**: ☐ kartu Cakupan tidak muncul / menolak (Rahasia tidak memakai cakupan node); ☐ tetap hanya terlihat oleh yang terlibat atau diberi izin.
5. Hapus centang lalu simpan. ☐ Rapat kembali hanya terlihat node pemiliknya dan induknya.
6. ☐ **Pohon Hak Akses** menjelaskan hal yang sama untuk node mana pun.
7. **Cakupan di formulir pembuatan rapat:** buka **Rapat → Buat rapat**, pilih Unit A (tanpa departemen). ☐ Muncul kotak "Cakupan rapat (opsional)" berisi departemen/divisi di bawah Unit A, berjenjang. Pilih Departemen A1 lalu simpan. ☐ Rapat langsung terlihat oleh Manager A1 tanpa perlu membuka kartu cakupan. ☐ Pilih klasifikasi **Rahasia**: kotak hilang. ☐ Pilih departemen sebagai penyelenggara: kotak hanya memuat divisi di bawahnya. ☐ Mengubah rapat yang sudah ada tidak menampilkan kotak ini (ubah lewat kartu di halaman rapat).

### 1.4f Minimal tiga pengguna dari induk di setiap rapat
Pakai unit "[UJI-H] Unit A" dengan Departemen A1 (Direktur Unit A adalah satu-satunya pengguna di node Unit A, jadi untuk rapat departemen yang wajib hanya dia) dan akun CEO (grup punya dua CEO, jadi rapat unit wajib menyertakan keduanya).
1. Sebagai **Manager A1**, buka **Rapat → Buat rapat** untuk Departemen A1. ☐ Di bagian Peserta muncul pemberitahuan "Wajib menyertakan minimal N pengguna dari [Unit A] (induk): sudah 0". Simpan tanpa menambahkan. ☐ Ditolak dengan pesan yang sama.
2. Klik **Tambahkan yang kurang**. ☐ Direktur Unit A masuk ke peserta; pemberitahuan menjadi hijau. ☐ Rapat tersimpan. ☐ Direktur Unit A melihat rapat itu (juga bila klasifikasinya Rahasia, karena ia terlibat).
3. Sebagai **Direktur Unit A**, buat rapat milik Unit A. ☐ Wajib menyertakan CEO (dua orang, karena grup hanya punya dua). ☐ Tombol "Tambahkan yang kurang" memilihnya.
4. Ubah rapat Departemen A1 dan hapus Direktur Unit A dari peserta. ☐ Ditolak. ☐ Mengubah hanya status kehadiran tidak ditolak.
5. Batalkan rapat. ☐ Peserta induk boleh dihapus dari rapat yang sudah dibatalkan atau selesai (tidak diperiksa).
6. ☐ Rapat lama yang dibuat sebelum aturan ini tidak berubah; kewajiban baru berlaku saat peserta, pimpinan, notulis, moderator, atau node-nya diubah.

### 1.4g Dropdown orang per node
1. Buka **Rapat → Buat rapat**, pilih Unit A. ☐ Dropdown Pimpinan, Notulis, Moderator, dan Pemilik agenda berisi kelompok per node (Unit A dan departemennya lebih dulu, lalu unit lain, lalu "Tanpa penempatan"). ☐ Tiap orang muncul sekali. ☐ Pilih orang dari unit lain tetap bisa.
2. Ganti ke Unit B. ☐ Urutan kelompok berubah: Unit B di atas.

### 1.4h Audit log per unit
Pakai akun Admin Unit A dan Admin Unit B (akun uji skenario mutasi), serta Super Admin Grup.
1. Sebagai **Manager A1**, ubah satu rapat atau profil sederhana, lalu sebagai **Staf Unit B** lakukan satu perubahan. Sebagai **Super Admin Grup**, ubah nama akun salah satu staf Unit A.
2. Masuk sebagai **Admin Unit A**, buka **Audit Log**. ☐ Muncul keterangan "Menampilkan kejadian yang menyentuh [Unit A] dan unit di bawahnya". ☐ Terlihat kejadian Manager A1 dan perubahan akun staf Unit A oleh Super Admin Grup. ☐ Kejadian Staf Unit B tidak terlihat. ☐ Pengaturan global (mis. batas sesi) tidak terlihat.
3. Masuk sebagai **Admin Unit B**. ☐ Hanya kejadian Unit B. ☐ Tombol Unduh CSV hanya memuat baris yang tampil.
4. Masuk sebagai **Super Admin Grup**. ☐ Semua kejadian terlihat. ☐ Kejadian lama (sebelum fitur ini) hanya terlihat di sini, bukan oleh Admin Unit.

### 1.4i Peringatan global hanya ke Super Admin Grup
1. Sebagai staf yang punya pekerjaan tertunda di rapat yang tidak bisa dibuka, ajukan akses sementara (lihat 1.x akses sementara). ☐ **Super Admin Grup** menerima pemberitahuan "permintaan akses sementara". ☐ **Admin Unit A** dan **Admin Unit B** tidak menerima.
2. Nonaktifkan akun yang menjadi penanggung jawab utama sebuah rapat. ☐ Pemberitahuan koordinasi hanya diterima Super Admin Grup.

### 1.4j Rapat tingkat grup
Butuh satu akun role pengelola (Manager/Direktur/Koordinator) yang ditugaskan di node grup (buat lewat Pengguna: penugasan di grup dengan jabatan Manager).
1. Masuk sebagai akun itu, **Rapat → Buat rapat**. ☐ Isian unit penyelenggara memuat "[nama grup] (tingkat grup)". Akun CEO dan manajer unit biasa **tidak** melihat pilihan itu.
2. Pilih tingkat grup. ☐ Kotak **Cakupan rapat** memuat semua unit beserta departemen dan divisinya. ☐ Pemberitahuan pengguna induk tidak muncul. Pilih satu unit lalu simpan. ☐ Nomor rapat berbentuk YP/GRP/UMUM/….
3. ☐ Staf di unit yang dipilih melihat rapat (klasifikasi Umum); staf unit lain tidak. ☐ Departemen di bawah unit terpilih tidak otomatis melihat sebelum dicentang.

### 1.4k Persetujuan untuk semua tindakan Super Admin (Tahap I)
Gambar jalurnya ada di `docs/diagram/POHON_STRUKTUR_DAN_PERSETUJUAN.svg`. Pakai Super Admin Grup dan akun CEO (serta Direktur Unit A).
1. **Organisasi → Struktur**: tambah satu departemen di bawah Unit A. ☐ Muncul pesan "perlu persetujuan; permintaan sudah diajukan". ☐ Di **Persetujuan Administrasi** muncul permintaan "Menambah node organisasi" yang dapat disetujui **Direktur Unit A** (juga CEO). Setujui dengan kata sandi penyetuju. ☐ Ulangi penambahan dalam 30 menit: berhasil; ulangi lagi: minta persetujuan baru (sekali pakai).
2. Tambah **unit** baru atau nonaktifkan sebuah unit. ☐ Hanya CEO/wakil yang dapat menyetujui (Direktur unit tidak).
3. Ubah nama node, nonaktifkan departemen, tambah dan hapus jabatan di master jabatan. ☐ Tiap tindakan meminta persetujuan terpisah, terikat isi perubahan (nama lain = persetujuan baru).
4. **Organisasi → Pengaturan**: ubah batas tinjauan notulen, batas sesi, jenis rapat; **Tim**: simpan tim dan anggotanya. ☐ Semua meminta persetujuan CEO/wakil.
5. **Pengguna**: ubah nama atau NOID akun yang sudah berjalan. ☐ Meminta persetujuan. ☐ Undang pengguna baru: nama/NOID terisi tanpa persetujuan (penugasannya tetap meminta).

### 1.4l Wakil penyetuju per unit
Pakai akun Direktur Unit A, Manager A1 (di Unit A), akun CEO, dan Super Admin Grup.
1. Masuk sebagai **Direktur Unit A** → **Persetujuan Admin**. ☐ Muncul kartu "Wakil penyetuju unit" untuk Unit A saja, berisi Direktur/Manager/Koordinator di Unit A (bukan dirinya, bukan staf, bukan orang unit lain). Klik **Tunjuk sebagai wakil** pada Manager A1. ☐ Manager A1 menerima pemberitahuan.
2. Sebagai **Super Admin Grup**, ubah nama sebuah departemen di Unit A. ☐ Permintaan muncul di Persetujuan Admin **Manager A1** (menu itu kini tampil baginya). Setujui dengan kata sandi Manager A1. ☐ Perubahan dapat diulang dalam 30 menit.
3. Sebagai Super Admin Grup, ajukan penonaktifan **unit** atau tambah unit baru, atau ubah pengaturan sistem. ☐ Permintaan TIDAK muncul bagi Manager A1 (hanya CEO/wakil). ☐ Perubahan di Unit B tidak muncul bagi Manager A1.
4. Sebagai Direktur Unit A, **Cabut** penunjukan Manager A1. ☐ Menu Persetujuan Admin Manager A1 hilang. ☐ Nonaktifkan Manager A1 atau ubah rolenya: wewenangnya berhenti.
5. ☐ Akun Super Admin tidak dapat menunjuk wakil penyetuju; CEO dapat untuk unit mana pun.

### 1.4m Pohon struktur sebagai tampilan awal Pengguna & Hak Akses
1. Masuk sebagai **Super Admin Grup** → **Pengguna & Hak Akses**. ☐ Tampilan awal berupa **pohon struktur** (grup → unit → departemen → divisi), tiap kotak menunjukkan jumlah akun dan Super Admin Unit-nya. ☐ Di bawahnya ada kartu **Super Admin** dan **Belum ditugaskan** bila ada isinya. ☐ Kotak pencarian di atas mencari di semua unit.
2. Klik sebuah **unit**. ☐ Daftar pengguna hanya memuat orang di unit itu dan turunannya (nama, jabatan, status), dengan tombol "← Semua unit". ☐ Tidak ada pengguna unit lain. Fungsi ubah/nonaktifkan seperti sebelumnya.
3. Klik **departemen** atau **divisi**: ☐ hanya orang di node itu dan turunannya. Klik **grup**: ☐ hanya yang bertugas di tingkat grup (mis. CEO).
4. **Buat unit baru** (butuh persetujuan, lihat 1.4k) lalu buka lagi halaman ini. ☐ Kotak unit baru muncul otomatis di pohon (tanpa perubahan apa pun).
5. Tombol **+/−** pada kotak meluas atau meringkas turunannya; **Muat/+/−** di pojok mengatur ukuran. ☐ Cari nama (mis. dari pencarian global): ☐ daftar semua unit tampil dengan keterangan "Hasil pencarian di semua unit".
6. Masuk sebagai **Super Admin Unit A**. ☐ Langsung masuk ke daftar Unit A (tanpa tampilan awal bila hanya ada satu unit), tanpa tombol "← Semua unit".
7. **Organisasi → Pohon Hak Akses**: ☐ tab **Diagram** (baru, bawaan) dan **Daftar**; diagram sama-sama otomatis mengikuti data, klik node menampilkan rincian wewenang di bawahnya.

### 1.4n Akun undangan, akun CEO, salah undang, izin CEO, dan hapus akun (M75–M77)

1. **Kata sandi wajib.** Undang akun baru, buka tautannya, lalu ketik alamat `/dashboard` sebelum membuat kata sandi. Harus kembali ke halaman kata sandi.
2. **Undangan perlu persetujuan.** Sebagai Super Admin, undang akun. Muncul "permintaan sudah diajukan" dan email belum terkirim. Setujui sebagai penyetuju, lalu kirim undangan yang sama lagi dalam 30 menit.
3. **Salah undang.** Akun yang belum pernah ditugaskan dapat dinonaktifkan atau dihapus Super Admin tanpa persetujuan.
4. **Akun CEO.** Minta nonaktifkan akun CEO sebagai Super Admin. Permintaan hanya muncul pada CEO itu sendiri, tidak pada wakil atau Direktur.
5. **Izin di muka.** Sebagai CEO, di Persetujuan Admin beri izin "Nonaktifkan / aktifkan" untuk satu unit selama 1 jam. Super Admin dapat menjalankannya langsung di unit itu; jenis lain dan unit lain tetap minta persetujuan. Cabut izin, lalu ulangi: kembali minta persetujuan.
6. **Umpan balik.** Saat menyetujui atau menolak, muncul kotak "Berhasil".
7. **Hapus akun beriwayat.** Hapus akun yang masih menjadi PIC tindak lanjut: ditolak dengan daftar pekerjaannya, dan ada tombol untuk memintanya menyelesaikan. Setelah diserahkan, penghapusan berhasil: akun hilang dari daftar, namanya tetap di riwayat, emailnya dapat diundang lagi.
8. **Jalur darurat** (tidak ada CEO, wakil, maupun Super Admin Grup lain): permintaan diberi keterangan "Jalur darurat" dan baru dapat dijalankan sesudah 24 jam. Sudah diuji otomatis; uji manual tidak disarankan karena harus menonaktifkan semua penyetuju.

### 1.5 Kesehatan sistem
**Organisasi → Kesehatan Sistem.** ☐ Kunci server, basis data, penjadwal, dan penyimpanan berkas terbaca. Nilai rahasia tidak pernah ditampilkan.

---

### 1.4o Persetujuan lewat CEO, usulan unit, dan Super Admin tanpa jabatan lain (M78–M79)

Berlaku setelah M78 dan M79 diterapkan. Menggantikan aturan "Direktur/wakil unit menyetujui" pada 1.4c dan 1.4l: semua keputusan kini di CEO (atau wakilnya).

1. **Usulan unit.** Sebagai Direktur/Mudir, buka Persetujuan Admin → "Ajukan usulan unit ke CEO", tambahkan 2–3 usulan, lalu kirim sekaligus.
2. **CEO memilih.** Notifikasi CEO berjudul nama unit dan punya satu tombol per usulan. Di daftar, saring menurut tindakan atau unit, centang sebagian, masukkan kata sandi, setujui atau tolak.
3. **Pelaksanaan.** Sebagai Super Admin, buka "Disetujui CEO, menunggu Anda laksanakan" → "Laksanakan sekarang" (berlaku 7 hari).
4. **Permintaan Super Admin** (misalnya menonaktifkan akun) hanya muncul pada CEO; Direktur tidak dapat memutuskannya.
5. **Super Admin eksklusif.** Jadikan seorang Manager Super Admin: muncul penegasan, lalu semua jabatannya dilepas. Daftar pengguna menulis "Super Admin Grup" atau "Super Admin Unit · nama unit". Ditolak bila ia masih memimpin rapat atau memegang tugas berjalan.
6. **Hapus akun berpekerjaan.** Tombol Hapus menampilkan tiga langkah. "Minta ... menyelesaikan" mengirim notifikasi dengan tombol ke tiap rapat/tugas.
7. **Akun belum membuat kata sandi.** Buka tautan undangan, lalu ketik `/dashboard`: kembali ke halaman masuk dengan penjelasan (tidak terjebak). Tombol "Batalkan dan keluar" tersedia di halaman kata sandi.
8. **Pohon struktur** menandai "Posisi Anda" dan menjelaskan cakupan admin yang sedang melihat.

## 2. Rapat

### 2.1 Membuat rapat (akun: Manager)
1. **Rapat → Buat Rapat.** Klik **Simpan Rapat** tanpa isian. ☐ Pesan galat di tiap isian wajib, fokus pindah ke isian pertama.
2. Isi: judul "[UJI] Rapat Koordinasi", jenis, klasifikasi **Internal**, unit A + departemen A1, tanggal besok, jam, luring + lokasi, pimpinan = Pimpinan Rapat, notulis = Notulis, peserta (Staff), agenda 2 topik.
3. **Tambah dari tim/komite**: pilih "[UJI] Komite Audit" → **Tambahkan anggota**. ☐ Anggota yang dapat dipilih ikut tercentang.
4. **Simpan Rapat.** ☐ "Rapat berhasil dibuat". ☐ Nomor rapat berformat `YP/<unit>/<departemen>/<urut>/<bulan Romawi>/<tahun>`.
5. Ulangi dengan klasifikasi **Umum** dan **Rahasia** (dipakai di bagian 7).
6. **Wajib diundang:** rapat departemen meminta wakil dari unit DAN dari grup (minimal 3 atau semua yang ada, dipilih sendiri; CEO tidak masuk daftar karena sudah melihat semua rapat). ☐ Tanpa itu **Simpan Rapat** ditolak dengan pesan jelas.
7. **Cakupan rapat:** ☐ ada pilihan "Seluruh … dan semua turunannya"; ☐ mencentang satu bagian ikut mencentang turunannya.

### 2.2 Draf otomatis
1. Mulai buat rapat baru, isi judul, tunggu beberapa detik (☐ "Draf tersimpan otomatis…"), tutup tab.
2. Buka lagi **Buat Rapat**. ☐ Muncul "Ada draf rapat yang belum selesai" → **Lanjutkan draf**. ☐ Isian pulih.
3. Coba lagi lalu **Buang dan mulai baru**. ☐ Form kosong.

### 2.3 Mengubah rapat
1. Buka rapat → **Ubah**. Ganti judul saja → simpan. ☐ Tidak diminta alasan.
2. Ubah tanggal/jam/lokasi/klasifikasi → simpan. ☐ Wajib alasan (min. 5 karakter). ☐ Peserta mendapat notifikasi perubahan jadwal. ☐ Riwayat perubahan tercatat di rincian rapat.

### 2.4 Pelaksanaan
1. (Staff) buka rapat → isi kehadiran (7 status: Belum konfirmasi, Hadir, Online, Terlambat, Izin, Sakit, Tidak hadir; Izin/Sakit/Tidak hadir dengan alasan). ☐ Tersimpan.
2. (Manager/pengelola) **Mulai rapat** → **Selesaikan rapat**. Isi daftar hadir peserta lain. ☐ Status berubah.
3. (Manager/pengelola) tetapkan ulang notulis. ☐ Notulis baru mendapat notifikasi. ☐ Akun yang hanya notulis TIDAK melihat pilihan ini (hanya pengelola rapat yang menetapkan notulis).
4. Buat rapat lain lalu **Batalkan rapat** dengan alasan. ☐ Peserta mendapat notifikasi pembatalan; rapat tidak bisa diubah lagi.

### 2.5 Pengelola dan izin akses (akun: Manager sebagai pengelola rapat Rahasia)
1. Di rapat Rahasia: **Beri akses** kepada Direktur dengan catatan. ☐ Direktur kini melihat rapat itu; sebelumnya tidak. (CEO selalu melihat semua rapat, termasuk Rahasia.)
2. Biarkan Direktur membuka rapat itu di peramban lain, lalu **Cabut** akses. ☐ Paling lama sekitar 5 detik halaman Direktur dibekukan (isi disembunyikan, pesan "Akses Anda ke rapat ini sudah dicabut") lalu pindah ke Dasbor. ☐ Direktur tidak melihatnya lagi.
2b. Buka rapat Rahasia, lalu putuskan internet (atau DevTools → Network → Offline). ☐ Isi disembunyikan dengan pesan "Koneksi terputus"; sambungkan lagi → ☐ tampil kembali tanpa kehilangan isian.
3. Pembuat rapat tampil sebagai penanggung jawab **Utama**. Tambah penanggung jawab kedua (Direktur). ☐ Yang utama tidak punya tombol Cabut.
3a. (Direktur) buka rapat itu. ☐ Tidak bisa menambah atau mencabut penanggung jawab (termasuk dirinya), tetapi masih bisa memberi/mencabut izin akses.
3b. (Staff yang hanya peserta) buka rincian rapat itu. ☐ Informasi rapat memuat baris **Penanggung jawab rapat** dengan nama pengelola (yang utama ditandai bila ada lebih dari satu). Setelah migrasi M93 diterapkan.
3b. (Utama) beri akses ke Direktur Unit/Manager lain yang cakupannya meliputi rapat → **Jadikan penanggung jawab utama** di samping tombol Cabut. ☐ Peran utama berpindah; yang lama tetap penanggung jawab biasa.
3c. Beri akses **Boleh edit** kepada Staff. ☐ Staff bisa **Ubah rapat**, tetapi tidak melihat pengaturan akses. Beri **Lihat saja** → ☐ tidak bisa mengubah.
3c2. (Editor atau penanggung jawab lain) ☐ Tidak ada tombol **Batalkan rapat**; hanya penanggung jawab utama.
3c3. (Super Admin) nonaktifkan akun penanggung jawab utama sebuah rapat. ☐ Super Admin menerima notifikasi "Rapat perlu koordinasi akses" berisi nomor rapat.
3c4. (Super Admin) halaman **Koordinasi Rapat** (tautan di Pengguna / Permintaan akses; batas "tidak aktif" bisa diubah di sana): cek tanggal pembuatan dan penanggung jawab utama saat ini, tulis catatan koordinasi, lalu **Alihkan tanggung jawab** atau **Beri akses**. ☐ Super Admin tetap tidak bisa membuka rapat itu.
3d. (Manager lain di unit yang bukan penanggung jawab) buka rapat Internal buatan orang lain. ☐ Hanya bisa melihat.
4. **Bagikan ke Super Admin**: pilih "Super Admin (Super Admin, hanya baca)". Uji di 7.4.

### 2.6 Akses sementara
Akses sementara **bukan** untuk meminta melihat sembarang rapat. Gunanya: orang yang **kehilangan hak** atas sebuah rapat padahal masih punya pekerjaan yang belum disimpan di rapat itu dapat meminta Super Admin membuka akses **baca** sebentar.

Siapkan kondisinya (akun: Direktur = Rina, Manager = Dimas, Super Admin):
1. (Rina) buat rapat **Rahasia** di [UJI] Departemen Pengujian. Pimpinan dan notulis orang lain; **Dimas tidak dijadikan peserta**.
2. (Rina) di detail rapat → **Tambah penanggung jawab**: Dimas.
3. (Dimas) buka rapat itu → **Ubah rapat** → ganti judul, tunggu sekitar 10 detik (draf tersimpan otomatis), **jangan** klik Simpan.
4. (Rina) hapus Dimas dari penanggung jawab. ☐ Halaman Dimas dibekukan dan pindah ke Dasbor.

Meminta akses:
5. (Dimas) di **Dasbor** → bagian **Pekerjaan belum selesai** → tombol **Ajukan Akses** → tulis alasan → **Kirim permintaan**.
6. (Super Admin) muncul pemberitahuan permintaan → **Pengguna → Permintaan akses** → buka bagian **Menunggu keputusan**, cek kolom **Durasi** (bawaannya 1 jam; pilihan 1, 4, 24, 72 jam), lalu **Setujui**. Bagian "Akses sedang berlaku" dan "Riwayat" terlipat; klik judulnya untuk membuka.
7. ☐ Dimas dapat membaca rapat (tidak dapat mengubah). **Cabut akses sekarang** → ☐ akses berhenti. ☐ Bila dibiarkan, akses berakhir otomatis tepat saat kedaluwarsa.

☐ Notifikasi: Super Admin menerima "Ada permintaan akses sementara"; pemohon menerima hasil keputusannya.

### 2.7 Penyerahan draf (bila pengubah kehilangan hak)
1. (Staff yang sedang mengubah rapat dan haknya berubah) **Serahkan ke pengelola rapat**.
1a. ☐ Di dasbor penyerah, drafnya berstatus "Diserahkan, menunggu pengelola rapat" dengan tombol **Tarik penyerahan**. Klik **Serahkan** sekali lagi setelah mengisi catatan (opsional) pada formulir yang terbuka.
2. (Penanggung jawab rapat, mis. Direktur pembuat rapat) di dasbor bagian **Draf diserahkan kepada Anda** → **Terima dan tinjau** atau **Tolak**. ☐ Menerima membuka formulir ubah rapat berisi draf itu; judul rapat asli tidak berubah sampai Anda menyimpannya sendiri.

---

## 3. Notulen dan persetujuan

### 3.1 Menyusun (akun: Notulis)
1. **Notulen Rapat** → buka rapat → isi pembahasan per agenda, kesimpulan, kendala, rekomendasi. ☐ Kerangka template muncul bila diatur di 1.2.
2. **Tambah keputusan** dua kali. Kotak **Memerlukan tindak lanjut** sudah **tercentang sendiri** untuk keputusan baru: biarkan di keputusan pertama, dan **hilangkan centangnya** di keputusan kedua. Tetapkan penanggung jawab keputusan.
3. **Simpan draf.** Muat ulang halaman. ☐ Isi tetap.

### 3.2 Asisten AI (bila diaktifkan; rapat Umum/Internal)
Setelah **Simpan draf**, kartu **Asisten AI: draf kesimpulan** → **Buat draf**. ☐ 3–6 kalimat tanpa fakta baru. **Salin teks**. ☐ Tidak ada yang tersimpan otomatis. ☐ Kartu tidak muncul untuk rapat Rahasia dan untuk akun bukan notulis.

### 3.3 Lampiran
Di kartu **Lampiran**, tekan **Pilih berkas** (tidak ada kotak "Telusuri" bawaan browser).
1. ☐ Setelah memilih, muncul kotak **"Periksa dulu: apakah ini berkas yang benar?"** dengan pratinjau gambar (atau nama, ukuran, dan tautan "Buka untuk memeriksa isinya" untuk PDF). Berkas **belum** diunggah. **Pilih ulang** membatalkannya; **Unggah berkas ini** mengunggah.
2. ☐ Setelah terunggah, berkas tampil di daftar dengan tombol **Lihat** (gambar dan PDF), **Unduh**, dan **Hapus**. **Lihat** membuka gambar di jendela pratinjau (tutup dengan **Tutup**) atau PDF di tab baru. Jenis lain hanya bisa diunduh.
3. ☐ Berkas melebihi batas atau jenis terlarang (mis. .exe) ditolak sejak dipilih.
4. ☐ Berkas yang isinya tidak sesuai namanya (mis. teks bernama .jpg) ditolak setelah **Unggah berkas ini**, dengan pesan alasannya.
5. **Hapus** lampiran. ☐ Hilang dari daftar (tetap tercatat di audit).
6. ☐ **Cetak / simpan PDF** halaman notulen: tidak ada tombol di hasil cetak, hanya nama berkas.

### 3.4 Pengajuan dan tinjauan
1. (Notulis) **Kirim untuk tinjauan**. ☐ Pimpinan mendapat notifikasi; notulen terkunci.
2. (Pimpinan) **Minta revisi** tanpa komentar. ☐ Ditolak (komentar wajib). Isi komentar → kirim. ☐ Notulis mendapat notifikasi revisi.
3. (Notulis) perbaiki → kirim lagi. ☐ Versi bertambah; riwayat versi terlihat.
4. (Pimpinan) **Setujui**. ☐ **Ditolak** karena ada keputusan "memerlukan tindak lanjut" yang belum punya tindak lanjut (aturan PRD §10 r6), dengan pesan yang menjelaskan.
5. (Pimpinan/Notulis/Manager) **Keputusan Rapat** → keputusan tersebut → **Buat tindak lanjut** (skenario 4.1).
6. (Pimpinan) **Setujui** lagi. ☐ Berhasil. ☐ Peserta mendapat notifikasi; notulen terkunci.
7. **Tolak** (pada rapat lain) dengan alasan. ☐ Notulis mendapat notifikasi.

### 3.5 Amandemen
(Pimpinan atau Notulis) pada notulen yang sudah disetujui, tekan **Ajukan amandemen** (kadang tertulis **Mulai amandemen**) dan isi alasan. ☐ Status kembali draf; versi lama tetap tersimpan. Ajukan dan setujui lagi.

### 3.6 Cetak
**Cetak / simpan PDF**. ☐ Kop surat, identitas rapat, kehadiran, pembahasan, keputusan, tindak lanjut, dan tabel riwayat versi; tanpa halaman kosong.

---

## 4. Keputusan dan tindak lanjut

### 4.1 Membuat (akun: Pimpinan/Manager)
1. Dari keputusan (4.0) atau **Tindak Lanjut → Buat Tindak Lanjut**: judul, PIC = Staff, pendukung, tenggat (tanggal + jam), prioritas, hasil yang diharapkan, verifikator ≠ PIC.
2. ☐ PIC sama dengan verifikator ditolak. ☐ Tenggat lampau ditolak. **Simpan Tindak Lanjut**. ☐ PIC mendapat notifikasi "Tugas baru".

### 4.2 Mengerjakan (akun: Staff/PIC)
1. **Tindak Lanjut → Tugas saya** → buka → **Perbarui Progres**: status Berjalan, 50%, catatan, kendala → **Simpan progres**.
2. Pilih status **Selesai — ajukan verifikasi** di daftar status. **Tombol di bawahnya otomatis berganti dari "Simpan progres" menjadi "Ajukan verifikasi"**; tekan tombol itu. Bukti bisa berupa tautan di kolom **Bukti** atau berkas lewat **Pilih berkas**. ☐ Tanpa bukti tetap bisa diajukan, **kecuali** unit mengatur "bukti wajib" (maka ditolak). ☐ Verifikator mendapat notifikasi "Diajukan ke … untuk verifikasi".

### 4.3 Verifikasi (akun: verifikator)
Di halaman tugas yang berstatus Menunggu verifikasi ada dua tombol: **Verifikasi selesai** dan **Minta perbaikan**. Isi kolom komentar verifikator (**bukan** kolom "Alasan" untuk ubah penugasan di bawahnya), lalu **Minta perbaikan**. ☐ Tanpa komentar ditolak ("Komentar wajib diisi"). ☐ Kembali Berjalan dan komentar terlihat oleh PIC; PIC mendapat notifikasi. PIC ajukan lagi → **Verifikasi selesai**. ☐ Status Selesai; PIC mendapat notifikasi.

### 4.4 Perubahan
(Pembuat/pengelola) **Ubah Penugasan**: ganti tenggat atau PIC dengan alasan. ☐ Tercatat di riwayat; PIC baru mendapat notifikasi. **Batalkan tindak lanjut** dengan alasan. ☐ Tidak lagi dihitung terbuka.

### 4.5 Instruksi langsung dan catatan
1. (Direktur/CEO) buat tindak lanjut **tanpa rapat** untuk orang di cakupannya. ☐ Untuk orang di luar cakupan ditolak.
2. (Notulis) di rincian rapat: **Catatan tanpa penugasan**. ☐ Tidak dihitung sebagai tindak lanjut.

### 4.6 Tampilan
☐ Tab **Tugas saya / Tugas unit / Terlambat**, tampilan daftar dan kanban, ringkasan jumlah. ☐ Tugas lewat tenggat bertanda terlambat.

---

## 5. Notifikasi

### 5.1 Dalam aplikasi
1. Lakukan aksi dari bagian 2–4 dengan dua peramban terbuka (pelaku dan penerima).
2. ☐ Lonceng penerima bertambah **tanpa memuat ulang** (real-time). ☐ Klik notifikasi membuka halaman yang tepat. ☐ Notifikasi untuk rapat yang sudah tidak boleh dilihat tidak membuka isinya.
3. **Terjadwal** (berjalan otomatis setiap menit): rapat yang mulai dalam 24 jam → "Pengingat rapat"; tugas jatuh tempo ≤ 3 hari → "Batas waktu"; lewat tenggat → "Terlambat"; notulen disetujui > 2 hari dengan keputusan tanpa tindak lanjut (data lama) → pemberitahuan. ☐ Masing-masing satu kali saja.

### 5.2 E-mail dan WhatsApp (bila 0.4 diisi)

> **Prasyarat:** migrasi M47 (`20261225000000_notification_channels`) sudah diterapkan ke database pengembangan (2026-12-09). Bagian **Saluran notifikasi** muncul di Akun Saya. Pengiriman e-mail/WhatsApp tetap memerlukan kunci layanan di pengaturan lingkungan (lihat bagian 8).
1. Setiap akun: **Akun Saya → Saluran notifikasi**. Biarkan e-mail aktif; isi nomor WhatsApp (format `08…`) + centang persetujuan → **Simpan saluran**. ☐ Nomor tanpa persetujuan / persetujuan tanpa nomor ditolak.
2. Ulangi beberapa aksi (undangan, tinjauan, tugas baru). ☐ Salinan masuk ke e-mail/WhatsApp, masing-masing sekali, dengan tautan ke halaman terkait.
3. Rapat **Rahasia**: ☐ e-mail/WhatsApp hanya berbunyi "pemberitahuan terkait rapat Rahasia", tanpa judul.
4. Matikan e-mail di Akun Saya. ☐ E-mail berhenti; notifikasi aplikasi tetap.
5. Pengirim berjalan otomatis setelah setiap aksi dan saat halaman dibuka. Untuk pengingat terjadwal saat tidak ada yang membuka aplikasi, jadwalkan pemanggilan `GET /api/notifications/dispatch` setiap 5 menit dengan header `Authorization: Bearer <CRON_SECRET>` (Vercel Cron di paket Pro, atau layanan cron eksternal). ☐ Tanpa header yang benar → 401.

---

## 6. Arsip, pencarian, dasbor, laporan

1. **Arsip Rapat**: cari kata dari isi notulen (bukan hanya judul); saring tanggal, unit, departemen, jenis, peserta, status. ☐ Hasil berhalaman; hanya rapat yang boleh dilihat.
2. **Pencarian global** (Ctrl K). ☐ Saran halaman sesuai peran; rapat/notulen hanya yang boleh dilihat.
3. Daftar Rapat/Notulen/Keputusan/Kalender: ☐ keterangan "Menampilkan rapat sejak … (12 bulan terakhir)". Rapat lebih lama dicari lewat Arsip.
4. **Dasbor** (Manager, Direktur, CEO): ☐ angka sesuai data; filter periode termasuk rentang tanggal; "notulen lengkap" terpisah dari "disetujui".
5. **Laporan** (hanya CEO, Direktur, Manager, Kepala Divisi): filter periode/unit/departemen/jenis/pimpinan; ekspor. ☐ Staff dan Notulis tidak melihat menu Laporan; bila membuka alamat `/reports`, mereka **dikembalikan ke Dasbor** (tanpa pesan), bukan halaman "Akses ditolak".
6. **Persetujuan**: daftar notulen menunggu tinjauan untuk pimpinan.

---

## 7. Hak akses dan keamanan

### 7.1 Matriks hak lihat (lihat lampiran 10.1)
Masuk sebagai tiap peran dan buka rapat Umum/Internal/Rahasia dari 2.1. ☐ Sesuai matriks. ☐ Membuka URL rapat yang tidak boleh dilihat menampilkan "tidak ditemukan" (tidak membocorkan keberadaannya).

### 7.2 Akun Unit B
> Catatan: akun uji **Staf Unit B** (`staf.unit.b`) sekarang berperan **Super Admin Unit** (sisa uji "Super Admin eksklusif"), jadi tidak bisa dipakai untuk uji ini. Gunakan akun Staff lain di Unit B, atau ubah kembali perannya.

☐ Tidak melihat rapat Unit A apa pun kecuali diundang atau diberi izin.

### 7.3 Super Admin
☐ Tidak punya menu alur kerja; URL `/meetings`, `/minutes`, dst. → 403. ☐ Tidak dapat dipilih sebagai peserta, pimpinan, notulis, PIC, atau verifikator.

### 7.4 Rapat Dibagikan
> Rincian rapat yang dibagikan memuat **Penanggung jawab rapat**, **Dibagikan oleh {nama, waktu}**, dan **Catatan pembagian**. Waktu selesai yang kosong tertulis "sampai selesai". Akun penerima biasanya Super Admin Unit atau Grup yang dipilih pada daftar "Pengguna yang diberi akses" (cek akun mana yang terpilih).
(Setelah 2.5 langkah 4) Super Admin → **Rapat Dibagikan**. ☐ Rapat itu tampil, rincian **hanya baca** (info, peserta, notulen), tanpa tombol ubah. ☐ Setelah dicabut, hilang.

### 7.5 Auditor
(Staff yang ditugaskan di 1.4) ☐ Bila akun itu sedang terbuka saat ditugaskan, paling lama sekitar 5 detik muncul kartu "Anda ditugaskan sebagai Auditor" dan aplikasi menyegarkan diri otomatis; isian yang sedang diketik tidak hilang. ☐ Menu **Audit Log** muncul; bisa menyaring dan **Unduh** CSV (unduhan tercatat). ☐ Tidak ada menu administrasi lain; peran tetap Staff. Super Admin mencabut selagi akun itu **berada di Audit Log** → ☐ paling lama sekitar 5 detik halaman dibekukan, lalu kembali ke halaman terakhir yang dibuka sebelumnya (atau halaman utama bila tidak ada) dengan pemberitahuan, dan menu Audit Log hilang. Bila dicabut selagi ia di halaman lain → ☐ layar membeku sebentar ("Memperbarui hak akses…"), tetap di halaman itu dengan isian utuh, menu Audit Log hilang.

### 7.6 Audit Log (Super Admin)
☐ Setiap aksi uji tercatat (pelaku, peran, waktu, objek, perubahan). ☐ Judul/komentar rapat Rahasia tidak tampil di audit. ☐ Tidak ada cara mengubah/menghapus baris audit.

### 7.7 Sesi
1. Masuk di dua peramban dengan akun yang sama. **Akun Saya → Keluar dari perangkat lain**. ☐ Peramban lain keluar.
2. Ubah kata sandi. ☐ Aturan kata sandi ditegakkan.
3. Salah kata sandi berulang. ☐ Tercatat "Masuk gagal" di audit.

---

## 8. Integrasi

| Fitur | Langkah | Hasil |
|---|---|---|
| .ics | Rincian rapat → **Unduh .ics** → impor ke Google Calendar/Outlook | ☐ Judul, jam WIB, lokasi, tautan benar; Rahasia tanpa judul/lokasi |
| Google Calendar | **Tambah ke Google Calendar** | ☐ Formulir Google terisi |
| WhatsApp (bagikan) | **Bagikan via WhatsApp** | ☐ WhatsApp terbuka dengan teks undangan |
| WhatsApp/e-mail otomatis | Bagian 5.2 | ☐ |
| Asisten AI | Bagian 3.2 | ☐ |

Rincian teknis: `docs/production/INTEGRATIONS_TEST_DRAFT.md`.

---

## 9. Mode Demo

Buka `/demo/login` (bila Mode Demo diaktifkan di server) → **Aktifkan Demo** → pilih akun demo. Data tersimpan di peramban, tidak di basis data. Ulangi alur inti (2.1, 3.4, 4.1–4.3, 2.5 berbagi ke Super Admin, 1.3 tim, 1.4 auditor). ☐ Perilaku sama dengan aplikasi sungguhan. Gunakan Demo untuk presentasi klien tanpa data nyata.

---

## 10. Lampiran

### 10.1 Matriks hak lihat rapat (aturan PRD §5, ditegakkan basis data)

| Peran | Umum (unit sendiri) | Internal (dalam cakupan) | Rahasia |
|---|---|---|---|
| Terlibat (pimpinan, notulis, peserta) | ✔ | ✔ | ✔ |
| Diberi izin / akses sementara aktif | ✔ | ✔ | ✔ |
| Penanggung jawab rapat | ✔ | ✔ | ✔ |
| CEO | ✔ | ✔ (seluruh grup) | ✔ (selalu; keputusan pemilik 2026-12-15) |
| Direktur Unit, Manager, Kepala Divisi | ✔ | ✔ (cakupannya) | Hanya bila terlibat/diizinkan |
| Notulis, Pimpinan Rapat, Staff | ✔ (unitnya) | Hanya bila terlibat/diizinkan | Hanya bila terlibat/diizinkan |
| Super Admin | ✘ | ✘ | ✘ — kecuali dibagikan (hanya baca, menu Rapat Dibagikan) |
| Anggota tim/komite | Tim tidak memberi hak lihat apa pun |

### 10.2 Daftar periksa akhir sebelum menghubungi klien

- ☐ Semua skenario 1–8 sesuai (catat pengecualian).
- ☐ Kesehatan Sistem hijau.
- ☐ Mode Demo siap untuk presentasi.
- ☐ Keputusan yang perlu dikonfirmasi manajemen klien: daftar §20.2 di `docs/production/OWNER_DECISIONS_2026-12-07.md`.
- ☐ Kebutuhan dari klien: domain, hosting, database produksi (Supabase/PostgreSQL disarankan), domain pengirim e-mail, akun WhatsApp Business, persetujuan pemakaian AI, tempat penyimpanan backup.

### 10.3 Melaporkan masalah
Catat: nomor skenario, akun/peran, langkah terakhir, hasil yang terlihat, tangkapan layar, dan waktu (WIB). Waktu memudahkan menemukan jejaknya di Audit Log.
