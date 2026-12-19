# Rencana Tanggap Insiden Database YP-MMS

Ditulis untuk pemilik produk dan siapa pun yang memegang kunci sistem saat terjadi serangan. Belum pernah dijalankan sungguhan: bagian 6 adalah **simulasi di atas kertas** dengan angka contoh. Sistem backup otomatis (lihat [PANDUAN_BACKUP_SEDERHANA.md](PANDUAN_BACKUP_SEDERHANA.md)) **belum dibangun**, jadi langkah yang bergantung padanya ditandai **(butuh backup)**.

## 1. Prinsip

1. **Hentikan kerusakan dulu, pulihkan kemudian.** Memulihkan data selagi penyerang masih di dalam sia-sia.
2. **Ganti kunci sebelum memulihkan.** Tanpa itu penyerang bisa merusak lagi.
3. **Jangan menimpa database yang tercemar.** Simpan sebagai barang bukti, pulihkan ke database baru.
4. **Catat semuanya** dengan jam, siapa, dan apa yang dilakukan.
5. **Tulis ke database asli hanya lewat jembatan persetujuan** dengan kode APPROVE dari pemilik.

## 2. Tingkat keparahan

| Tingkat | Contoh | Waktu bereaksi |
|---|---|---|
| 1. Curiga | Login gagal beruntun, satu akun bertingkah aneh | Hari itu juga |
| 2. Terbukti sebagian | Data diubah di luar alur aplikasi, kunci bocor | Segera, dalam jam |
| 3. Parah | Data massal dihapus atau diubah, data Rahasia terbaca pihak luar | **Langsung**, hentikan dulu |

## 3. Alur tanggap: delapan fase

| Fase | Tindakan | Siapa |
|---|---|---|
| **1. Deteksi** | Konfirmasi sumber kecurigaan. Catat jam pertama kali terlihat | Siapa pun yang melihat, lapor ke pemilik |
| **2. Isolasi** | Tutup akses yang dicurigai: nonaktifkan akun, cabut sesi, jadikan aplikasi mode pemeliharaan atau matikan deployment | Pemilik |
| **3. Ganti kunci** | Ganti semua kunci di bagian 4, urut dari yang paling berbahaya | Pemilik |
| **4. Selidiki** | Cari jalur masuk dan cakupan kerusakan: Audit Log, log Supabase, log Vercel. Tentukan **jam awal tercemar** | Pemilik, dibantu |
| **5. Pulihkan** | Pilih salinan **sebelum** jam awal tercemar, pulihkan ke database baru **(butuh backup)** | Pemilik |
| **6. Verifikasi** | Periksa relasi, jumlah baris, login, notulen Rahasia, lalu coba alur utama | Pemilik |
| **7. Pindah dan umumkan** | Arahkan aplikasi ke database baru, umumkan ke pengguna apa yang hilang | Pemilik |
| **8. Pelajaran** | Tulis penyebab, tutup celahnya, perbarui dokumen ini | Semua |

## 3a. Membuka kunci rapat (darurat)

Rapat yang terkunci (migrasi 20270228000000) tidak dapat diubah siapa pun di aplikasi, termasuk penanggung jawab utama, dan tidak ada tombol untuk membukanya. Bila kunci jatuh pada rapat yang salah, pemilik membukanya lewat perubahan database yang disetujui (kode APPROVE), dengan langkah yang tertulis di bagian ROLLBACK berkas migrasi: matikan pemicu `meetings_lock_guard`, kosongkan `locked_at` dan `locked_by`, nyalakan lagi pemicunya, lalu catat di Audit Log. Jangan menghapus pemicu kuncinya.

## 4. Daftar kunci yang diganti

Nama variabel saja, tanpa nilainya. Rujukan cara mengisi ada di [PANDUAN_ENVIRONMENT.md](PANDUAN_ENVIRONMENT.md).

| Urutan | Kunci | Letaknya | Kalau bocor | Setelah diganti |
|---|---|---|---|---|
| 1 | `SUPABASE_SECRET_KEY` | Vercel | Penyerang melewati semua aturan akses | Ganti di Supabase lalu di Vercel, publikasi ulang |
| 2 | Kata sandi database | Supabase | Akses langsung ke database | Ganti, perbarui semua yang memakainya (alat backup) |
| 3 | Kunci rahasia penanda JWT | Supabase | Pemalsuan sesi | Semua pengguna harus masuk ulang |
| 4 | `CRON_SECRET` | Vercel | Memicu tugas terjadwal | Ganti dan perbarui penjadwal |
| 5 | Rahasia klien Google (OAuth) | Google Cloud dan Supabase | Pembajakan login Google | Buat baru, matikan yang lama |
| 6 | `RESEND_API_KEY`, `WHATSAPP_TOKEN` | Vercel | Pengiriman palsu atas nama organisasi | Cabut dan buat baru |
| 7 | `ANTHROPIC_API_KEY`, `GROQ_API_KEY` | Vercel | Tagihan dan penyalahgunaan | Cabut dan buat baru |
| 8 | Token GitHub, token Vercel | Akun masing-masing | Kode atau penerbitan diambil alih | Cabut dan buat baru |
| 9 | Akun Super Admin | Aplikasi | Pengambilalihan penuh | Ganti kata sandi, pastikan verifikasi dua langkah, periksa daftar perangkat |

Kunci publik (`NEXT_PUBLIC_*`) memang terlihat pengguna dan bukan rahasia.

## 5. Memilih salinan yang dipulihkan

Aturannya: **salinan terbaru yang diambil SEBELUM jam awal tercemar.**

```
   Hari H 02.00     Hari H 08.00     Hari H 14.00     Hari H 14.20     Hari H 15.40
        │               │               │               │               │
      B-1             B-2             B-3        serangan mulai      terdeteksi
   (sehat)          (sehat)       (sehat, hanya      (jam awal         (dilaporkan)
                                  6 menit sebelum    tercemar)
                                  serangan)
```

- Pilih salinan yang lolos uji pulih **dan** diambil sebelum jam awal tercemar.
- Bila jam awal tidak pasti, **mundur satu salinan** lebih awal, dan periksa isinya. Lebih baik kehilangan beberapa jam data daripada memulihkan data yang sudah diubah.
- Salinan setelah jam awal **tidak boleh dipakai**, walaupun lolos uji pulih. Uji pulih membuktikan struktur, bukan keaslian isi.

## 6. Simulasi: dari database tercemar sampai pulih

Contoh fiktif. Semua angka dan jam hanya ilustrasi. Disimulasikan di atas kertas dan belum dijalankan.

### Skenario
Kunci `SUPABASE_SECRET_KEY` tercetak di log sebuah layanan pihak ketiga yang kemudian bocor. Seseorang memakainya untuk mengubah dan menghapus data langsung ke database tanpa lewat aplikasi.

### Jalan ceritanya

| Jam | Kejadian | Fase |
|---|---|---|
| H 14.20 | Penyerang menghapus 12 rapat dan mengubah isi 5 notulen yang sudah disetujui | (belum terdeteksi) |
| H 15.40 | Seorang pengguna melapor: "rapat saya hilang". Pemilik mencatat jam laporan | **1. Deteksi** |
| 15.45 | Pemilik menaikkan tingkat ke 3 karena notulen yang sudah terkunci bisa berubah | 1 |
| 15.50 | Aplikasi diumumkan sedang pemeliharaan dan akses penulisan dihentikan. Sesi pengguna dicabut | **2. Isolasi** |
| 16.00 | Kunci diganti sesuai urutan bagian 4, mulai dari `SUPABASE_SECRET_KEY` dan kata sandi database | **3. Ganti kunci** |
| 16.20 | Pemilik membaca Audit Log dan log Supabase. Menemukan sekumpulan perubahan pada pukul **14.20** tanpa jejak di Audit Log aplikasi, tanda penulisan langsung ke database | **4. Selidiki** |
| 16.40 | Kesimpulan penyelidikan: jam awal tercemar **14.20**. Jalur masuk: kunci bocor di log pihak ketiga. Cakupan: 12 rapat dihapus, 5 notulen diubah | 4 |
| 16.45 | Dipilih salinan **B-3** (14.14, 6 menit sebelum serangan) yang sehat | **5. Pulihkan** |
| 16.50 | Database baru dibuat (kosong), salinan B-3 dibuka dan dimasukkan | 5 |
| 17.20 | Pulih selesai. Uji pulih: semua relasi lolos, jumlah baris sama dengan catatan di salinan | **6. Verifikasi** |
| 17.30 | Pemilik masuk dengan satu akun uji: membuka rapat Rahasia, notulen yang tadinya diubah sudah kembali ke isi aslinya | 6 |
| 17.40 | Alamat dan kunci aplikasi di Vercel diarahkan ke database baru, alamat login diperbarui, aplikasi dipublikasikan ulang | **7. Pindah** |
| 17.55 | Pengumuman ke pengguna (contoh di bagian 7) | 7 |
| Hari berikutnya | Penyebab dicatat. Kunci tidak boleh tercetak di log. Database lama tercemar disimpan sebagai barang bukti, lalu dihapus setelah selesai | **8. Pelajaran** |

### Apa yang hilang, apa yang kembali

| Bagian | Hasil |
|---|---|
| 12 rapat yang dihapus | **Kembali**, karena ada di B-3 |
| 5 notulen yang diubah | **Kembali** ke isi asli |
| Kerja pengguna antara 14.14 dan 15.50 | **Hilang**, perlu dimasukkan ulang. Sebagian bisa dibangun ulang dari catatan yang dikirim keluar, jika ada |
| Waktu henti | sekitar 2 jam (15.50 sampai 17.55) |

Seandainya backup tiap 6 jam saja dan B-3 baru pukul 08.00, kerja 6 jam hilang. Itu sebabnya seberapa sering backup menentukan seberapa besar kerugiannya.

### Hal yang akan terjadi kalau urutannya salah
- Memulihkan sebelum mengganti kunci: penyerang yang masih memegang kunci bisa menghapus lagi.
- Menimpa database yang tercemar: barang bukti hilang dan jam awal tercemar tidak bisa dipastikan.
- Memakai salinan terbaru tanpa melihat jam: data yang sudah diubah ikut kembali.

## 7. Contoh pengumuman ke pengguna

> Pada [tanggal kejadian] sekitar pukul 14.20 sampai 15.50 terjadi akses tidak sah ke data YP-MMS. Sistem sudah diamankan dan dipulihkan ke keadaan pukul 14.14. Data yang Anda masukkan setelah pukul 14.14 sampai 15.50 perlu dimasukkan ulang. Silakan masuk kembali. Tidak ditemukan tanda bahwa kata sandi Anda terbaca. Bila Anda memakai kata sandi yang sama di layanan lain, sebaiknya gantilah.

Kalau ada data pribadi atau Rahasia yang terpapar, pemilik menentukan kewajiban memberi tahu pihak berwenang dan pihak yang terdampak.

## 8. Latihan berkala

| Latihan | Seberapa sering | Lulus bila |
|---|---|---|
| Pulihkan salinan ke project sementara | Sebulan sekali **(butuh backup)** | Semua relasi lolos dan aplikasi bisa dibuka |
| Ganti satu kunci dari daftar bagian 4 | Tiga bulan sekali | Aplikasi tetap jalan setelah diganti |
| Baca ulang dokumen ini | Enam bulan sekali | Daftar kunci dan langkahnya masih sesuai |

## 9. Yang belum ada (jujur)

- Backup otomatis dan uji pulih belum dibangun.
- Pengiriman catatan yang hanya bertambah (Audit Log, riwayat notulen) ke luar database belum ada.
- Akun database khusus baca untuk alat backup belum dibuat.
- Penjadwal peringatan ke pemilik bila backup gagal belum ada.
- Latihan penuh belum pernah dijalankan.
