# Panduan Alat Backup YP-MMS

Ditulis untuk pemilik produk yang ingin mencoba alat backup langsung. Semua gratis: Node, Docker Desktop (sudah terpasang), dan image Postgres resmi (sudah ada di komputer ini). Latar belakang konsepnya ada di [PANDUAN_BACKUP_SEDERHANA.md](PANDUAN_BACKUP_SEDERHANA.md) dan [RENCANA_TANGGAP_INSIDEN.md](RENCANA_TANGGAP_INSIDEN.md).

## 1. Coba dulu peragaannya (aman, tanpa database sungguhan)

1. Buka **Docker Desktop** dan tunggu sampai ikonnya hijau (mesin berjalan).
2. Di terminal, di folder proyek:

```
npm run backup:demo
```

Butuh sekitar 4 menit. Peragaan membuat database tiruan di Docker, menerapkan semua migrasi aplikasi, lalu menjalankan tujuh langkah:

| Langkah | Yang terjadi | Yang harus terlihat |
|---|---|---|
| 1 dan 2 | Dua backup berturut-turut | ✓ LOLOS, masuk arsip sehat |
| 3 | Penyerang menghapus 60% akun | Akun turun dari 40 menjadi 16 |
| 4 | Backup berikutnya | ✗ DITAHAN di karantina, arsip sehat tidak disentuh |
| 5 | Pulihkan salinan sehat ke database kosong | ✓ 40 akun kembali |
| 6 | Pulihkan ke database yang sudah berisi | ✗ DITOLAK |
| 7 | Salinan dirusak satu byte | ✗ latihan pulih GAGAL |

Setelah selesai, database tiruan dan folder sementara dihapus otomatis.

## 2. Memakai untuk database sungguhan (dev)

### Yang perlu lu siapkan
1. **Alamat database untuk backup.** Di dashboard Supabase: tombol **Connect** lalu pilih **Session pooler**, salin alamat `postgresql://...`. Pakai pooler karena koneksi langsung memakai IPv6.
2. **Kata sandi enkripsi.** Buat yang panjang dan acak. **Simpan di pengelola kata sandi dan satu salinan di tempat offline.** Kalau hilang, semua backup tidak bisa dibuka.

### Mengisi pengaturan
Buat berkas `.env.backup` di akar proyek (sudah otomatis tidak masuk Git):

```
BACKUP_DATABASE_URL=postgresql://postgres.xxxx:KATA-SANDI-DB@aws-0-ap-south-1.pooler.supabase.com:5432/postgres
BACKUP_PASSPHRASE=kata-sandi-enkripsi-yang-panjang
```

Pengaturan tambahan (opsional):

| Nama | Arti | Bawaan |
|---|---|---|
| `BACKUP_DIR` | Folder hasil backup | `C:\Users\<nama>\yp-mms-backup` |
| `BACKUP_MAX_AGE_HOURS` | Umur maksimal salinan sehat sebelum diberi peringatan | 30 |
| `BACKUP_PG_IMAGE` | Versi Postgres untuk alat dump | `postgres:17-alpine` |

> Jangan kirim isi `.env.backup` ke siapa pun, termasuk ke gua.

### Perintah

| Perintah | Fungsinya |
|---|---|
| `npm run backup` | Ambil salinan, uji pulih otomatis, lalu arsip sehat atau karantina |
| `npm run backup:status` | Daftar salinan dan umurnya, peringatan kalau sudah lama |
| `npm run backup:latihan` | Uji pulih salinan sehat terbaru ke database sementara |
| `npm run backup:pulihkan -- <berkas> --ke <alamat-database-baru>` | Pulihkan ke database **kosong** |

Folder hasil:

```
yp-mms-backup/
  karantina/     salinan baru, atau yang ditahan karena ada temuan
  arsip-sehat/   salinan yang lolos uji pulih
```

Tiap salinan punya berkas `.manifest.json` berisi jumlah baris tiap tabel dan hasil pemeriksaan. Isinya tidak memuat data.

## 3. Cara membaca hasil

| Tanda | Artinya | Tindakan |
|---|---|---|
| ✓ | Lolos | Tidak ada |
| ✗ DITAHAN di karantina | Ada temuan: data anjlok, atau uji pulih gagal | Baca temuannya. Kalau memang disengaja (misalnya pembersihan data), salinan boleh diterima manual. Kalau tidak, **selidiki sebelum apa pun** |
| ✗ DITOLAK | Tujuan pemulihan tidak kosong | Pakai database baru |
| ✗ kata sandi salah atau isi diubah | Kunci salah atau berkas rusak | Coba salinan lain dari arsip sehat |

Aturan simpan otomatis: satu salinan per hari untuk 7 hari, satu per minggu untuk 4 minggu, satu per bulan untuk 12 bulan. Pembersihan hanya jalan setelah salinan baru lolos.

## 4. Yang sudah terbukti dan yang belum

**Sudah terbukti (di database tiruan):**
- Satu snapshot konsisten, terenkripsi (AES-256-GCM), dengan deteksi berkas diubah atau terpotong.
- Uji pulih otomatis memeriksa galat, relasi, dan jumlah baris tiap tabel.
- Deteksi data anjlok dan Audit Log yang berkurang, lalu karantina.
- Penolakan memulihkan ke database yang berisi.
- Pembuatan database sementara yang meniru ekstensi database sumber.

**Belum terbukti, jangan dianggap sudah aman:**
- **Backup database Supabase sungguhan.** Skema `auth` dan peran bawaan Supabase bisa menimbulkan galat yang tidak muncul di database tiruan. Jalankan `npm run backup` sekali, lalu `npm run backup:latihan`, dan kirim hasilnya ke gua kalau ada ✗.
- **Pemulihan ke project Supabase baru** (bukan database tiruan). Perlu latihan sendiri.
- **File lampiran** di storage belum ikut dicadangkan.
- **Penjadwalan otomatis** (GitHub Actions atau Task Scheduler) belum dibuat.
- **Salinan luar lokasi yang terkunci** belum ada.
- **Akun database khusus baca** belum dibuat. Sementara ini alat memakai alamat yang lu berikan, jadi pakai akun yang paling terbatas yang ada.
- **Peringatan otomatis** ke lu saat backup gagal belum ada.

## 5. Keamanan

- Isi backup mencakup rapat Rahasia dan data akun. Jangan simpan di folder yang tersinkron ke cloud tanpa enkripsi. Berkasnya sudah terenkripsi, tetapi jangan simpan kata sandi enkripsinya di sebelahnya.
- Alat ini hanya **membaca** dari database sumber (transaksi baca-saja). Tidak ada yang diubah di sumber.
- Pemulihan sungguhan ke database produksi tetap lewat keputusan lu, dan penulisan ke database Supabase lewat jembatan persetujuan.
