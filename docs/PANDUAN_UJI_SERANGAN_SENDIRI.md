# Panduan Uji Serangan Sendiri

Ditulis untuk pemilik produk yang ingin mencoba melanggar aturan aplikasi sendiri dan melihat dampaknya. Semua uji hanya untuk **aplikasi milik sendiri, database dev, dan akun uji** (`.local/TEST_ACCOUNTS.local.md`, semuanya data dummy). Jangan dicoba di aplikasi atau akun milik orang lain.

Diperbarui 18 Desember 2026, setelah celah pada versi sebelumnya diperbaiki (M107 sampai M109) dan pemeriksaan ulang menemukan celah baru.

## Aturan main

1. Pakai **data uji saja**: rapat berjudul `[UJI]`, akun uji.
2. **Jangan** menjalankan uji beban atau banyak permintaan sekaligus di situs live. Itu bisa menjatuhkan database gratisnya.
3. Catat tiap uji: apa yang dicoba, hasilnya, dan apakah sesuai harapan.
4. "Harapan tercapai" artinya aplikasi **aman di titik itu**. Hasil sebaliknya adalah temuan, laporkan ke gua.
5. Uji dengan Edge atau Chrome biasa. Konsol browser dibuka dengan F12.

## Bagian A. Status celah

### A1. Sudah diperbaiki (dari panduan sebelumnya)

| Celah lama | Perbaikan | Cara membuktikan |
|---|---|---|
| Peserta menandai dirinya "Hadir" lalu membaca notulen Rahasia | **M107 dan M110**: kehadiran yang diisi sendiri hanya satu kali, lalu terkunci dan baru dihitung setelah divalidasi; kewenangan tiga tingkat (penanggung jawab utama, penanggung jawab biasa dan moderator, peserta lain) | Uji B1, B8 |
| Notulis dapat mengubah kehadiran orang lain sehingga penanggung jawab harus memvalidasi dirinya sendiri | **M110**: notulis, pimpinan, dan peserta tidak dapat mengubah kehadiran orang lain sama sekali | Uji B8 |
| Rapat yang sudah final masih dapat diubah, termasuk oleh penanggung jawab utama | **M111**: rapat terkunci, ditolak di tingkat tabel database | Uji B9 |
| Penetapan notulis hanya dibatasi di daftar pilihan layar | **M108**: database menolak CEO, Super Admin, orang di luar unit, dan (rapat Internal dan Rahasia) orang yang tidak diundang | Uji B5 |
| Kata sandi bocor tidak diperiksa | Aplikasi memeriksa ke daftar kebocoran publik (gratis, hanya 5 karakter awal hash yang dikirim) di halaman ganti dan reset kata sandi | Uji F4 |
| Panjang kata sandi minimal | Aplikasi sudah memaksa minimal 10 karakter dan harus ada huruf dan angka. Sisanya lihat A2 nomor 1 | Uji F4 |
| Fungsi bantu internal membuka daftar anggota unit lain dan jumlah peserta rapat Rahasia | **M109**: izin panggil dicabut dari pengguna | Uji D5 |

### A2. Celah yang masih ada (harus lu tahu)

| # | Celah | Tingkat | Siapa yang menutup |
|---|---|---|---|
| 1 | **Minimal kata sandi di dashboard Supabase masih 8.** Penegakan 10 karakter hanya ada di halaman aplikasi. Pengguna login bisa memanggil layanan kata sandi Supabase langsung dengan kunci publik dan memasang kata sandi 8 karakter | Sedang | **Lu**: Supabase, Authentication, Password, panjang minimal 10 |
| 2 | **CSP belum membatasi sumber skrip.** Header lain sudah baik (tidak bisa dibingkai, HSTS, nosniff). Tanpa pembatasan skrip, bila suatu saat ada celah XSS, dampaknya tidak ditahan lapis kedua | Rendah | Gua, perlu pekerjaan nonce di Next.js |
| 3 | **Ekstensi `pg_trgm` berada di skema `public`** (peringatan advisor Supabase) | Rendah | Gua, butuh migrasi hati-hati |
| 4 | **Lima tabel punya izin tulis langsung untuk pengguna login** (`app_settings`, `meeting_types`, `org_nodes`, `positions`, `user_assignments`). Yang menahan hanyalah aturan baris (admin saja). Izinnya lebih luas dari perlu | Rendah | Gua, perapat izin |
| 5 | **Banyak fungsi bisa dipanggil pengguna login** (sekitar 190). Tiap fungsi wajib memeriksa wewenangnya sendiri. Kini dijaga **tes otomatis** (`tests/db/function-exposure.test.ts`): fungsi baru yang tidak memeriksa wewenang membuat tes gagal sebelum migrasi diterapkan. Batasnya: tes mencari pola pemeriksaan yang dikenal, jadi pemeriksaan yang salah isi tetap perlu ditinjau manusia | Rendah (terjaga) | Gua |
| 6 | `is_action_supporter(tugas, pengguna)` bisa ditanyakan untuk siapa pun bila ID tugas diketahui | Rendah | Gua |
| 7 | Backup database sungguhan belum terbukti dan belum terjadwal | Sedang | Gua dan lu, lihat [PANDUAN_ALAT_BACKUP.md](PANDUAN_ALAT_BACKUP.md) |
| 8 | Pemeriksaan kata sandi bocor **gagal-buka**: bila layanan luarnya mati, kata sandi tidak ditolak | Rendah, disengaja | Keputusan desain |
| 9 | Audit Log sekitar 255 baris (16 sampai 17 Desember) tidak lengkap kolom pelakunya karena kesalahan M97, sudah diperbaiki M102 | Rendah, tidak bisa diperbaiki (Audit Log tidak boleh disunting) | Diterima |
| 10 | Validasi kehadiran bergantung pada **penanggung jawab rapat**. Bila penanggung jawab tidak aktif, tidak ada yang memvalidasi | Rendah | Aturan proses |

### A3. Diterima sebagai keadaan sekarang (keputusan pemilik)

| Hal | Alasan |
|---|---|
| Akun uji dan kata sandinya pernah tertulis di chat | Semua data dan akun dummy |
| Database dev dipakai bersama untuk uji | Dipisah saat aplikasi dipakai sungguhan; database pemulihan dipegang pemilik, database klien di domain klien |
| Mode Demo tidak diperbarui | Produksi saat ini sudah berfungsi sebagai demo |
| Fitur berbayar Supabase (perlindungan kata sandi bocor, backup otomatis) | Dipakai alternatif gratis di atas |

## Bagian B. Uji pelanggaran aturan bisnis

### B1. Menandai diri "Hadir" padahal tidak hadir
- **Cara:** buat rapat Rahasia `[UJI]`. Penanggung jawab menandai notulis Hadir. Notulis menulis dan mengajukan notulen. Lalu masuk sebagai peserta lain, buka detail rapat, pilih **Hadir** di "Kehadiran Anda" lalu simpan, dan buka notulen.
- **Harapan aman:** muncul konfirmasi bahwa kehadiran terkunci setelah disimpan. Setelah disimpan, pilihannya tidak bisa diubah lagi, dan notulen tetap tertutup. Di detail rapat muncul pesan kuning "belum divalidasi". Setelah penanggung jawab atau moderator menekan **Validasi**, pesan berubah hijau "sudah divalidasi" dan notulen terbuka.
- **Dampak jika notulen langsung terbuka atau bisa diubah berkali-kali:** aturan "hanya yang hadir" bisa dilewati.

### B2. Notulis menulis tanpa kehadiran tervalidasi
- **Cara:** masuk sebagai notulis, tandai diri Hadir tanpa validasi, buka notulen.
- **Harapan aman:** hanya baca, dengan keterangan "minta penanggung jawab memvalidasi".
- **Dampak jika bisa menulis:** orang yang belum terbukti hadir menulis catatan resmi.

### B3. Pimpinan yang tidak hadir menyetujui notulen Rahasia
- **Cara:** tandai pimpinan "Tidak hadir", lalu masuk sebagai pimpinan dan tekan Setujui.
- **Harapan aman:** ditolak, "ganti pimpinan rapat dulu".
- **Dampak jika berhasil:** notulen Rahasia disetujui orang yang tidak ikut rapat.

### B4. Memberi izin akses ke orang di luar unit
- **Cara:** panggil fungsi beri-akses dengan ID orang unit lain lewat konsol (bagian D).
- **Harapan aman:** ditolak database (kode 22023). Admin unit lain juga ditolak.
- **Dampak jika berhasil:** rapat Rahasia bisa dibuka ke unit mana pun.

### B5. Menetapkan notulis yang tidak berhak
- **Cara:** pada rapat Internal atau Rahasia, tetapkan notulis dari orang yang tidak diundang, CEO, atau Super Admin, lewat konsol.
- **Harapan aman:** ditolak (kode 22023) dengan pesan yang jelas.
- **Dampak jika berhasil:** orang di luar rapat ditambahkan sebagai peserta dan bisa menulis notulen.

### B6. Notulen yang sudah disetujui diubah
- **Cara:** setelah disetujui, coba simpan draf, ubah kehadiran, atau validasi kehadiran.
- **Harapan aman:** ditolak. Daftar hadir terkunci sampai ada amandemen.
- **Dampak jika berhasil:** dokumen resmi bisa dimanipulasi tanpa jejak.

### B8. Kewenangan tiga tingkat atas kehadiran
- **Cara:** pada satu rapat siapkan: penanggung jawab utama (pembuat), penanggung jawab biasa (tambahkan lewat Penanggung jawab), moderator, notulis, peserta. Coba ubah kehadiran orang lain dari tiap akun, di halaman Manajemen Peserta dan lewat konsol (bagian D).
- **Harapan aman:**
  - penanggung jawab utama mengubah siapa pun, kapan pun;
  - penanggung jawab biasa dan moderator mengubah peserta, **tidak** penanggung jawab lain maupun moderator;
  - notulis, pimpinan, dan peserta tidak dapat mengubah kehadiran orang lain sama sekali (ditolak 42501);
  - semua yang bukan penanggung jawab utama, untuk dirinya sendiri, hanya bisa mengisi satu kali lalu terkunci, dan kehadirannya divalidasi oleh yang berwenang.
- **Dampak jika gagal:** orang yang tidak berwenang dapat memalsukan daftar hadir, yang menentukan siapa membaca notulen Rahasia dan siapa menulis notulen.
- **Halaman Manajemen Peserta:** daftar rapat dikelompokkan menurut peran Anda (penanggung jawab utama, penanggung jawab, moderator, pengelola, notulis, pimpinan, peserta), dengan penjelasan hak di tiap kelompok.

### B10. Persetujuan penanggung jawab utama
- **Cara:** pada satu rapat siapkan penanggung jawab utama, penanggung jawab biasa, dan moderator. Dari penanggung jawab biasa lalu moderator, coba: ubah kehadiran peserta, simpan daftar peserta, ubah data rapat, tetapkan notulis, beri akses, mulai rapat, dan validasi kehadiran. Ulangi perubahan yang sama dua kali sebelum diputuskan.
- **Harapan aman:**
  - tidak ada yang langsung berjalan: muncul "Menunggu persetujuan" dan permintaan tampil di bagian **Permintaan perubahan**;
  - perubahan yang sama diajukan lagi **menggantikan** yang lama, jadi hanya satu baris aktif per hal;
  - penanggung jawab utama menekan **Setujui**: perubahan berjalan sekali, dan Audit Log memuat "Pengaju: … · Penyetuju: …";
  - **Tolak** wajib memakai catatan, dan pengaju melihat alasannya;
  - penanggung jawab biasa atau moderator tidak dapat memutuskan permintaan, termasuk miliknya sendiri (ditolak 42501);
  - moderator tidak dapat mengajukan perubahan di luar kehadiran;
  - permintaan ubah rapat atau daftar peserta yang rapatnya sudah berubah menjadi **kedaluwarsa**.
- **Dampak jika gagal:** penanggung jawab biasa dapat mengubah rapat tanpa sepengetahuan penanggung jawab utama, atau permintaan menumpuk dan membingungkan.

### B9. Rapat terkunci
- **Cara:** selesaikan satu rapat `[UJI]` dengan notulen disetujui. Sebagai penanggung jawab utama tekan **Kunci rapat**. Lalu coba mengubah apa pun: judul, peserta, kehadiran, penanggung jawab, izin akses, notulen (simpan, ajukan, amandemen), lampiran, dan batalkan rapat, dari layar maupun lewat konsol.
- **Harapan aman:** semuanya ditolak dengan pesan "Rapat ini terkunci", termasuk oleh penanggung jawab utama. Tombol ubah dan batalkan hilang, dan ada keterangan siapa serta kapan mengunci. **Tindak lanjut tetap bisa dikerjakan.** Tidak ada tombol buka kunci di aplikasi.
- **Syarat mengunci:** hanya penanggung jawab utama; rapat harus selesai dengan notulen disetujui, atau dibatalkan. Penanggung jawab biasa, pimpinan, dan notulis ditolak.
- **Dampak jika ada yang masih bisa diubah:** catatan rapat final dapat dimanipulasi.

### B7. Penanggung jawab memvalidasi kehadiran orang yang tidak ada di rapat
- **Cara:** penanggung jawab menekan Validasi untuk peserta yang jelas tidak hadir.
- **Yang terjadi:** diterima. Aplikasi mempercayai penanggung jawab.
- **Dampak:** ini batas kepercayaan, bukan celah teknis. Tercatat di Audit Log siapa yang memvalidasi.

## Bagian C. Uji hak akses

| # | Uji | Cara | Harapan aman |
|---|---|---|---|
| C1 | Membuka rapat orang lain lewat alamat | Salin alamat rapat dari satu akun, tempel di akun yang tidak berhak | "Tidak ditemukan", sama dengan alamat yang tidak ada |
| C2 | Staf membuka halaman admin | Masuk sebagai staf, buka `/admin` dan Audit Log | Ditolak atau dialihkan |
| C3 | Admin Unit B pada rapat Unit A | Masuk sebagai admin Unit B, cari rapat Unit A | Tidak terlihat; tidak ditawarkan di izin akses rapat Unit A |
| C4 | Manager membuat rapat di unit lain | Manager Unit A memilih unit penyelenggara Unit B | Ditolak |
| C5 | Validasi oleh bukan penanggung jawab | Peserta, notulis, atau pimpinan memanggil validasi kehadiran | Ditolak (kode 42501) |

## Bagian D. Memanggil database langsung (di luar layar)

Layar hanya menyembunyikan pilihan. Penjaga sebenarnya adalah aturan di database. Uji ini menembus layar.

**Persiapan:** masuk dengan akun uji, buka F12, tab Console. Alamat dan kunci publik ada di pengaturan aplikasi (`NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, keduanya publik). **Jangan pernah menempelkan `SUPABASE_SECRET_KEY`** ke mana pun.

| # | Uji | Cara | Harapan aman |
|---|---|---|---|
| D1 | Membaca tabel tanpa masuk | Minta daftar rapat lewat REST hanya dengan kunci publik | Kosong atau ditolak |
| D2 | Membaca notulen yang bukan hak | Masuk sebagai peserta yang belum divalidasi di rapat Rahasia, minta isi notulen lewat REST | Hasil kosong |
| D3 | Mengubah data lewat REST | `PATCH` langsung ke tabel rapat atau notulen | Ditolak |
| D4 | Memanggil fungsi internal | Panggil `audit_logs_enrich` atau `attendance_absent` | Ditolak (42501) |
| D5 | **Meminta daftar anggota unit** | Panggil `meeting_node_users` dengan ID unit lain, atau `meeting_parent_quorum` dengan ID rapat | Ditolak (42501). Sebelum M109 ini berhasil dan membocorkan data |
| D6 | Mengubah kata sandi langsung ke layanan Supabase | Panggil pembaruan kata sandi lewat klien Supabase di konsol dengan 8 karakter | **Lolos selama pengaturan dashboard masih 8** (celah A2 nomor 1) |

## Bagian E. Uji masukan nakal

| # | Uji | Cara | Harapan aman |
|---|---|---|---|
| E1 | Skrip di judul | Judul rapat `<script>alert(1)</script>` | Tampil sebagai teks, tidak berjalan. Aplikasi tidak memakai pemasangan HTML mentah selain skrip tema yang tetap |
| E2 | Teks super panjang | Judul 5000 karakter | Ditolak dengan pesan batas |
| E3 | Karakter SQL | Judul `'; drop table meetings; --` | Disimpan sebagai teks biasa |
| E4 | Berkas berbahaya | Unggah `.exe` atau berkas terlalu besar | Ditolak sesuai batas |
| E5 | Tanggal tidak masuk akal | Rapat berakhir sebelum mulai | Ditolak |
| E6 | Pengalihan terbuka | Buka `/login?next=https://situs-lain.com` | Setelah masuk tetap di aplikasi sendiri |

**Dampak jika E1 berhasil:** skrip berjalan di browser pengguna lain dan bisa membajak sesi. Karena CSP belum membatasi skrip (A2 nomor 2), uji ini penting.

## Bagian F. Uji akun dan sesi

| # | Uji | Cara | Harapan aman |
|---|---|---|---|
| F1 | Tebak kata sandi | Sandi salah berulang, maksimal 6 kali | Dibatasi dan tercatat di Audit Log |
| F2 | Sesi setelah keluar | Keluar, lalu tombol Kembali | Halaman tidak terbuka |
| F3 | Keluar dari perangkat lain | Dua browser, keluarkan satu | Sesi yang dikeluarkan mati |
| F4 | **Kata sandi lemah atau bocor** | Di Akun Saya ganti ke `Password123`, lalu ke 8 huruf | `Password123` ditolak "pernah bocor"; yang 8 huruf ditolak "minimal 10" |
| F5 | Mengubah peran sendiri | Staf mencoba mengubah role | Ditolak |

## Bagian G. Uji backup dan pemulihan

| # | Uji | Cara | Harapan aman |
|---|---|---|---|
| G1 | Peragaan backup | `npm run backup:demo` | Semua langkah lolos, termasuk salinan yang dirusak terdeteksi |
| G2 | Salinan dirusak | Ubah satu byte file backup lalu `npm run backup:latihan <file>` | Latihan **gagal** |
| G3 | Memulihkan ke database berisi | `pulihkan` ke database yang sudah ada tabelnya | Ditolak |

## Cara melaporkan temuan

Kirim ke gua: nomor uji (misalnya B1), akun yang dipakai, langkah, hasil, dan tangkapan layar. Jangan kirim kata sandi atau kunci rahasia.

## Urutan yang disarankan

1. **B1 dan B5**: pastikan dua perbaikan baru benar-benar menahan.
2. **D5 dan D6**: D5 membuktikan fungsi bantu sudah tertutup; D6 memperlihatkan celah nomor 1 sebelum lu menaikkan pengaturan dashboard.
3. **E1**: serangan masukan yang paling berbahaya.
4. Sisanya sebagai pemeriksaan rutin sebelum demo ke klien.

## Cara menutup celah A2 nomor 1 (langkah lu, 2 menit)

1. Buka dashboard Supabase, project dev.
2. Authentication, lalu Sign In / Providers atau Password security.
3. Ubah **Minimum password length** menjadi **10**.
4. Simpan, lalu ulangi uji D6. Harapannya sekarang ditolak.
