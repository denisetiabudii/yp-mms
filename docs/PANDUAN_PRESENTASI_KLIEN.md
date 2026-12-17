# Panduan presentasi YP-MMS ke klien

Acuan: PRD YP-MMS v1.0 (5 November 2026). PRD disusun dengan bantuan AI dan berfungsi sebagai gambaran awal; beberapa aturannya sudah diubah mengikuti kebutuhan sebenarnya (misalnya hak lihat CEO dan wakil setiap tingkat di atas rapat). Perkiraan durasi 40 menit: 5 pembukaan, 20 peragaan, 5 keamanan, 10 keputusan dan tanya jawab.

**Kalimat inti:** "PRD menyebut tujuh masalah. Saya tunjukkan satu per satu bagaimana aplikasi ini menjawabnya, lalu apa yang masih kita perlukan dari Bapak/Ibu."

## Kondisi aplikasi saat ini (15 Desember 2026)

**Alamat:** https://yp-mms.vercel.app (database uji, belum subdomain resmi).

| Bagian | Kondisi |
|---|---|
| Rapat, kehadiran, notulen, persetujuan, keputusan, tindak lanjut, arsip, laporan | Berjalan di situs online |
| Hak akses per peran dan unit, kerahasiaan, Audit Log | Berjalan |
| Pengajuan rapat lintas unit | Berjalan |
| Sapaan, kartu "Hari Ini", Dasbor Admin | Berjalan |
| Notifikasi ringkasan 07.00 WIB | Terpasang 15 Desember; pengiriman pertama belum diamati |
| Login Google, verifikasi 2 langkah | Terpasang; login Google belum dicoba sampai selesai |
| Halaman wajib "Angkat CEO" untuk database kosong | Sudah ditulis, **belum di situs** dan belum dicoba di browser |
| Notifikasi e-mail dan WhatsApp otomatis | Belum aktif |
| Uji terima pengguna, latihan cadangan, pelatihan, domain resmi | Belum |

Pengujian otomatis untuk aturan dan database lulus pada perubahan terakhir. Itu **bukan** pengganti uji terima oleh pengguna klien. Data yang ada sekarang adalah data contoh.

## 0. Persiapan (sehari sebelumnya)

- **Bersihkan data contoh.** Di database uji masih ada judul rapat asal-asalan. Ganti dengan contoh yang wajar (misalnya "Rapat Koordinasi Program Ramadan") sebelum dilihat klien.
- Siapkan empat akun: CEO, Manager, Notulis, Staff. Buka di jendela browser terpisah, sudah masuk.
- Siapkan satu rapat di tiap tahap: dijadwalkan, notulen menunggu persetujuan, tindak lanjut berjalan, tindak lanjut menunggu verifikasi.
- Siapkan satu rapat **Rahasia** yang tidak boleh dilihat akun Staff.
- Coba seluruh urutan sekali penuh, termasuk di ponsel.
- Jangan menampilkan kata sandi, berkas `.env`, atau dashboard Supabase/Vercel.

## 1. Pembukaan: masalah (tanpa membuka aplikasi)

Bacakan masalah dari PRD bagian 2, lalu tanyakan: **"Mana yang paling sering terjadi?"** Jawabannya menentukan bagian peragaan yang diperpanjang.

| No | Masalah menurut PRD | Jawaban aplikasi | Diperagakan di |
|---|---|---|---|
| 1 | Notulen sulit ditemukan dan formatnya tidak seragam | Arsip dengan pencarian dan saringan; templat notulen per jenis rapat | Langkah 4 dan 8 |
| 2 | Keputusan tidak terdokumentasi konsisten | Keputusan dicatat di notulen dengan kategori dan dasar | Langkah 4 |
| 3 | Tindak lanjut tanpa PIC dan tenggat | Tiap tindak lanjut wajib punya PIC dan tenggat | Langkah 6 |
| 4 | Sulit memantau yang belum selesai atau terlambat | Dasbor, kartu "Hari Ini", pengingat | Langkah 1 dan 7 |
| 5 | Riwayat perubahan dan persetujuan tidak tercatat | Versi notulen dan Audit Log | Langkah 5 dan bagian 3 |
| 6 | Informasi internal/rahasia bisa diakses yang tidak berhak | Klasifikasi Umum, Internal, Rahasia; hak per peran dan unit | Bagian 3 |
| 7 | Laporan antarunit direkap manual | Laporan dengan saringan, ekspor CSV dan cetak PDF | Langkah 8 |

## 2. Peragaan: ikuti satu rapat dari awal sampai selesai

Urutan ini mengikuti alur bisnis PRD bagian 7. Ceritakan sebagai satu kisah, jangan tur menu. Di ponsel, menu yang tidak ada di bawah layar dibuka lewat tombol **Akun**.

| Langkah | Akun | Layar yang ditampilkan | Tombol / yang ditunjuk | Yang disampaikan |
|---|---|---|---|---|
| 1 | Manager | **Dasbor** (`/dashboard`) | Sapaan dan kartu **Hari Ini** | "Begitu masuk, langsung tahu apa yang harus dikerjakan." |
| 2 | Manager | **Rapat** (`/meetings`) → Buat Rapat | Unit, jenis, waktu, agenda, pimpinan, notulis, klasifikasi; kotak peserta wajib dari atasan | "Rapat tidak bisa dijadwalkan tanpa pimpinan dan agenda." |
| 3 | Staff | **Notifikasi** (lonceng) → detail rapat | Kehadiran saya → **Simpan kehadiran** | "Undangan dan kehadiran tercatat, tidak lagi di grup chat." |
| 4 | Notulis | **Notulen Rapat** (`/minutes`) → buka rapat | Isian per agenda, keputusan, lampiran → **Simpan draf**, **Ajukan** | "Formatnya sama untuk semua unit." |
| 5 | Pimpinan rapat | **Persetujuan** (`/approvals`) | **Minta revisi** sekali, lalu **Setujui** | "Yang sudah disetujui tidak bisa diubah diam-diam; perubahan lewat amandemen dan jadi versi baru." |
| 6 | Manager | **Keputusan Rapat** (`/decisions`) lalu **Tindak Lanjut** (`/action-items`) | Buat tindak lanjut: PIC, tenggat, prioritas | "Setiap keputusan punya penanggung jawab dan batas waktu." |
| 7 | Staff, lalu verifikator | **Tindak Lanjut** → buka tugas | Staff: progres dan bukti → **Ajukan verifikasi**. Verifikator: **Verifikasi** atau **Minta perbaikan** | "Selesai itu bukan kata PIC saja, ada yang memeriksa." |
| 8 | CEO | **Dasbor**, **Arsip Rapat** (`/archive`), **Laporan** (`/reports`), notulen | Saringan unit, pencarian kata, ekspor, **Cetak / simpan PDF** | "Pimpinan melihat semua unit tanpa meminta rekap." |

Tutup peragaan dengan membuka aplikasi di **ponsel** (navigasi bawah, bisa dipasang seperti aplikasi).

## 3. Keamanan dan kerahasiaan

| Akun | Layar yang ditampilkan | Yang dibuktikan |
|---|---|---|
| Staff | **Rapat**, **Kalender Rapat**, pencarian di atas layar | Rapat **Rahasia** yang tidak melibatkannya tidak muncul di mana pun |
| CEO | **Rapat** | CEO melihat semua rapat, termasuk Rahasia; keputusan pemilik (PRD 5.1 hanya asumsi awal, klien tidak menyatakannya) |
| Manager | form **Buat Rapat** | Rapat wajib menyertakan wakil dari setiap tingkat di atasnya sampai grup, dipilih pembuat rapat |
| Super Admin | **Dasbor Admin** (`/dasbor-admin`) | Akun dan keamanan saja, tanpa isi rapat |
| Super Admin | **Audit Log** (`/audit-log`) | Siapa melakukan apa dan kapan |
| Super Admin | **Persetujuan Admin** (`/persetujuan-admin`) | Perubahan hak akses perlu persetujuan |
| Siapa pun | **Akun Saya** (`/account`) | Verifikasi 2 langkah dan daftar perangkat |

## 4. Banyak unit dan pengelolaan

| Akun | Layar yang ditampilkan | Yang disampaikan |
|---|---|---|
| Super Admin | **Organisasi** (`/organization`) | Unit, departemen, divisi, jabatan diubah tanpa mengubah kode; lima unit awal sudah terisi |
| Super Admin | **Organisasi** → **Pohon Hak Akses** | Siapa berwenang di mana; ajak klien memeriksa struktur mereka |
| Super Admin | **Pengguna & Hak Akses** (`/users`) | Undang, beri jabatan, nonaktifkan |
| Manager unit | **Pengajuan Rapat** (`/pengajuan-rapat`) | Rapat lintas unit diajukan, dijadwalkan tingkat grup |

**Jangan ditampilkan:** Mode Demo (tombol bulat di pojok; matikan bila bisa), **Kesehatan Sistem**, dashboard Supabase atau Vercel, dan halaman "Angkat CEO".

## 5. Nilai tambah di luar PRD

Sebutkan singkat di akhir, bukan di awal: pasang di ponsel (PWA), login Google, verifikasi 2 langkah, ringkasan pagi, asisten "Tanya cara pakai", Dasbor Admin, dan draf kesimpulan dengan AI.

Catatan untuk AI: opsional, tidak dipakai untuk rapat Rahasia, dan isi notulen dikirim ke penyedia luar. **Minta persetujuan klien** sebelum dinyalakan untuk data asli. Transkripsi rekaman **tidak** ada (memang di luar lingkup PRD 4.2).

## 6. Sampaikan dengan jujur: yang belum selesai

| Belum | Kenapa | Yang dibutuhkan dari klien |
|---|---|---|
| Uji terima oleh pengguna (UAT) | Belum dilakukan | 3 sampai 5 orang penguji dan jadwal |
| Latihan pemulihan cadangan | Belum dilakukan | Keputusan paket berbayar |
| Pindah ke subdomain resmi | Menunggu klien | Akses DNS |
| Notifikasi e-mail | Butuh domain | Domain dan alamat pengirim |
| Pelatihan pengguna | Belum dijadwalkan | Jadwal |
| Data struktur dan pengguna resmi | Sekarang data contoh | Daftar unit, jabatan, dan pegawai |

Jangan mengatakan "sudah 100%". Katakan: **"Fitur inti PRD sudah dibangun dan diuji otomatis; yang tersisa uji terima, pemasangan resmi, dan keputusan dari manajemen."**

Target keberhasilan PRD 3.3 (misalnya kelengkapan notulen 90%) baru bisa diukur sesudah dipakai. Aplikasi menyediakan angkanya, bukan menjaminnya.

## 7. Biaya

PRD meminta strategi "gratis dulu". Sampaikan apa adanya:

- **Uji coba:** Rp0.
- **Pemakaian resmi:** disarankan US$45 per bulan (Vercel Pro US$20 + Supabase Pro US$25, sekitar Rp720 ribu). Alasannya: paket gratis Vercel untuk pemakaian non-komersial, dan paket gratis Supabase tanpa cadangan otomatis.

Rincian dan sumber harga: `PANDUAN_ENVIRONMENT.md`.

### Mengapa database berbayar dibutuhkan (penjelasan untuk klien yang tidak teknis)

Klien tidak membeli "database". Mereka membeli **keamanan arsip rapat organisasinya** dan **aplikasi yang tidak macet saat dipakai ramai**. Jelaskan dua hal itu dulu, baru angka.

**Perumpamaan yang bisa dipakai**

> "Aplikasi ini seperti kantor. Tampilan yang Bapak/Ibu lihat adalah mejanya. Database adalah **lemari arsip beserta petugas arsipnya**: semua notulen, keputusan, tugas, dan siapa boleh melihat apa tersimpan di sana. Setiap kali ada yang membuka satu halaman, aplikasi bertanya ke petugas arsip."

**Bagaimana cara kerjanya (tiga langkah, tanpa istilah teknis)**

1. Seseorang membuka satu halaman, misalnya daftar rapat.
2. Aplikasi bertanya ke database sekitar **20 pertanyaan kecil**: "ini siapa?", "boleh melihat rapat yang mana?", "ada notifikasi apa?", "rapatnya apa saja?". Semua rapat Rahasia diperiksa haknya satu per satu, jadi pertanyaannya banyak.
3. Database menjawab, lalu halaman ditampilkan.

Satu petugas arsip bisa menjawab banyak orang sekaligus, tetapi **ada batas kecepatannya**. Kalau pertanyaan datang lebih cepat daripada jawabannya, terjadi antrean, seperti satu kasir di jam ramai.

**Hasil uji kami (angka asli, 16 Desember 2026, paket gratis)**

Kami menyuruh pengguna tiruan membuka halaman terus-menerus di situs yang berjalan. Pengguna tiruan membuka halaman tiap 2 sampai 6 detik, jauh lebih sering daripada orang sungguhan (kira-kira sekali tiap 20 detik). Kolom kanan adalah perkiraan setaranya.

| Pengguna tiruan | Setara kira-kira | Waktu buka halaman (tengah) | Yang gagal |
|---|---|---|---|
| 10 | 35 orang | sekitar 2 detik | tidak ada |
| 25 | 90 orang | sekitar 8 detik, yang paling lambat 22 detik | 1 dari 127 |
| 50 | 200 orang | sekitar 19 detik | 42 dari 158 (hampir sepertiga) |

Artinya: pada paket gratis, aplikasi **nyaman untuk puluhan orang yang aktif bersamaan**, lalu melambat tajam setelah itu. Penyebabnya terbukti ada di database: waktu jawab satu pertanyaan naik dari sekitar 0,2 detik menjadi sekitar 2,3 detik saat ramai.

> Catatan jujur: ini perkiraan, bukan janji. Angka setara memakai anggapan "satu halaman tiap 20 detik per orang". Yang diukur persis adalah kolom pengguna tiruan. Uji ini belum diulang di paket berbayar, jadi **jangan menyebut angka kapasitas paket berbayar sebelum diuji**.

**Empat alasan paket gratis tidak cukup untuk pemakaian resmi**

1. **Tenaganya kecil.** Paket gratis memakai mesin terkecil yang dibagi dengan pengguna lain. Itu cukup untuk mencoba, bukan untuk dipakai satu organisasi setiap hari. Paket berbayar memberi mesin yang lebih kuat dan **bisa dinaikkan bertahap** sesuai jumlah pengguna.
2. **Tidak ada cadangan otomatis.** Kalau data terhapus atau rusak, **tidak ada salinan untuk dikembalikan**. Notulen dan keputusan adalah dokumen resmi organisasi. Perumpamaannya: arsip penting tanpa fotokopi. Paket berbayar menyimpan cadangan harian beberapa hari ke belakang.
3. **Bisa dijeda bila lama tidak dipakai.** Proyek di paket gratis dapat dihentikan sementara kalau lama tidak ada aktivitas, dan baru jalan lagi setelah dihidupkan. Itu tidak pantas untuk aplikasi yang dipakai pimpinan.
4. **Syarat pemakaian.** Tempat aplikasi berjalan (Vercel) di paket gratisnya hanya untuk pemakaian pribadi nonkomersial, dan tugas terjadwal paling sering sekali sehari. Pengingat rapat dan ringkasan harian butuh paket berbayar.

> Cek ulang syarat dan angka terbaru di halaman harga resmi Supabase dan Vercel sehari sebelum presentasi. Harga dan batas paket bisa berubah.

> Penting, jangan menjanjikan lebih: mesin bawaan paket Pro (Micro) **masih berbagi CPU** dan hanya sedikit lebih besar dari mesin gratis. Uji kami (17 Desember 2026) menunjukkan CPU database yang kehabisan tenaga saat ramai, jadi untuk pemakai aktif yang banyak bisa perlu mesin yang lebih besar dengan biaya tambahan. Perkiraan tambahan di atas US$25 per bulan (setelah kredit US$10): Small sekitar US$5, Medium sekitar US$50, Large (CPU khusus) sekitar US$100. Angka ini dari halaman dokumentasi dan sumber pihak ketiga; **cek ulang di supabase.com/pricing** sebelum disampaikan. Sarannya: mulai dari Pro, ukur ulang dengan uji yang sama, baru naikkan bila perlu.

**Soal biaya (supaya terasa kecil)**

- Database berbayar mulai sekitar **US$25 per bulan, kira-kira Rp400 ribu**, atau **sekitar Rp13 ribu per hari**.
- Bandingkan dengan akibat kehilangan notulen dan keputusan satu tahun, atau aplikasi yang macet saat rapat besar.
- Total pemakaian resmi yang disarankan tetap **US$45 per bulan** (database US$25 + tempat aplikasi US$20), lihat bagian di atas.

**Kalimat singkat untuk diucapkan (sekitar 30 detik)**

> "Untuk uji coba, gratis tidak masalah. Tetapi begitu notulen dan keputusan resmi masuk, dua hal wajib terjamin: **datanya punya cadangan**, dan **aplikasinya tidak macet saat banyak orang membuka bersamaan**. Paket gratis tidak memberi keduanya. Biaya database sekitar Rp400 ribu sebulan, kurang dari Rp13 ribu sehari, untuk arsip organisasi yang tidak boleh hilang."

**Kalau klien bertanya**

- *"Bisa mulai gratis dulu, nanti naik?"* Bisa, **untuk uji coba dan data tiruan**. Begitu data resmi masuk, pindah ke berbayar. Memindahkan data setelah dipakai lebih repot daripada mulai langsung di paket yang benar.
- *"Kenapa tidak pakai Redis atau cache saja supaya cepat?"* Cache mempercepat data yang sama untuk semua orang. Di sini hampir semua data dibatasi per orang (apalagi rapat Rahasia), jadi cache bersama berisiko menampilkan data ke orang yang salah. Cara yang aman adalah **mesin database yang cukup kuat**.
- *"Apakah aplikasinya yang lambat?"* Sebagian sudah kami perbaiki (pemeriksaan hak akses di tiap tab sudah dikurangi sekitar 85 persen). Pekerjaan berikutnya adalah mengurangi jumlah pertanyaan per halaman. Tetapi sebesar apa pun penghematannya, database yang terlalu kecil tetap menjadi batas.
- *"Berapa orang yang muat?"* Jawab: "Di paket gratis nyaman untuk puluhan orang aktif bersamaan. Angka untuk paket berbayar akan kami ukur dengan uji yang sama setelah dipasang, dan kami laporkan."

## 8. Keputusan yang harus diambil klien (PRD 20.2)

Bawa daftar ini dan isi saat pertemuan.

| No | Keputusan | Yang berlaku di aplikasi sekarang | Jawaban klien |
|---|---|---|---|
| 1 | Akses CEO | Melihat semua rapat, termasuk Rahasia (keputusan pemilik; PRD 5.1 hanya asumsi awal) | |
| 2 | Alur persetujuan notulen | Satu tahap: notulis → pimpinan rapat | |
| 3 | Klasifikasi | Umum, Internal, Rahasia | |
| 4 | Nomor rapat | `YP/unit/departemen/urutan/bulan romawi/tahun` | |
| 5 | Status kehadiran | Termasuk "Online" dan "Belum konfirmasi" | |
| 6 | Verifikasi tindak lanjut | Verifikator terpisah dari PIC | |
| 7 | Lama simpan arsip | Belum ditetapkan; notulen tidak dihapus otomatis | |
| 8 | Notifikasi | Di aplikasi; e-mail siap bila domain ada | |
| 9 | Domain | Subdomain Yuk Peduli | |
| 10 | Hosting | Vercel dan Supabase | |

## 9. Pertanyaan yang mungkin muncul

**"Datanya aman?"** Hak akses ditegakkan di database, bukan hanya di layar, sehingga menebak alamat halaman tidak membuka data. Tidak ada sistem yang bebas risiko; karena itu ada Audit Log, verifikasi 2 langkah, dan rencana cadangan.

**"Kalau internet mati?"** Aplikasi butuh internet. Tidak ada mode luring.

**"Bisa pindah server sendiri?"** Bisa, tetapi itu pekerjaan tersendiri, dan pemeliharaan server menjadi tanggung jawab klien.

**"Bisa kirim WhatsApp?"** Tombol bagikan sudah ada. Pengiriman otomatis berbayar dan di luar versi awal (PRD 4.2).

**"Bagaimana kalau orangnya keluar?"** Akun dinonaktifkan, sesinya berakhir, riwayatnya tetap tersimpan.

**"Kapan bisa dipakai?"** Jawab dengan syarat, bukan tanggal: setelah domain, data pegawai, dan penguji tersedia.

## 10. Penutup: minta tiga hal

1. Penanggung jawab proses dan **dua** admin aplikasi (PRD 19: jangan bergantung pada satu admin).
2. Jawaban daftar keputusan di bagian 8.
3. Jadwal uji terima. Pakai 16 kriteria penerimaan PRD bagian 18 sebagai daftar periksa yang ditandatangani bersama.
