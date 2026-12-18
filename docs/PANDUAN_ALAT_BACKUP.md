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
- **Penjadwalan otomatis** sudah ada skripnya (bagian 6), tapi **belum dipasang**: butuh `.env.backup` dari lu dan satu kali backup manual yang lolos.
- **Salinan luar lokasi yang terkunci** belum ada.
- **Akun database khusus baca** belum dibuat. Sementara ini alat memakai alamat yang lu berikan, jadi pakai akun yang paling terbatas yang ada.
- **Peringatan otomatis** ke lu saat backup gagal belum ada.

## 5. Keamanan

- Isi backup mencakup rapat Rahasia dan data akun. Jangan simpan di folder yang tersinkron ke cloud tanpa enkripsi. Berkasnya sudah terenkripsi, tetapi jangan simpan kata sandi enkripsinya di sebelahnya.
- Alat ini hanya **membaca** dari database sumber (transaksi baca-saja). Tidak ada yang diubah di sumber.
- Pemulihan sungguhan ke database produksi tetap lewat keputusan lu, dan penulisan ke database Supabase lewat jembatan persetujuan.

## 6. Penjadwalan otomatis (gratis)

> Repo aplikasi ini **publik**. Log dan hasil unggahan workflow di repo publik bisa dilihat siapa pun, dan jadwal otomatisnya dimatikan GitHub bila repo lama tidak aktif. Karena itu **jangan** menjadwalkan backup dari repo ini. Dua jalur di bawah aman dan gratis.

### Jalur 1: di komputer lu (Task Scheduler Windows)

Syarat: Docker Desktop terpasang, dan `.env.backup` sudah terisi, dan `npm run backup` sudah lolos sekali dengan tangan.

```
pwsh scripts/backup/jadwal-windows.ps1 -Aksi pasang        (tiap 6 jam; ganti dengan -JamSekali 12 bila mau)
pwsh scripts/backup/jadwal-windows.ps1 -Aksi status
pwsh scripts/backup/jadwal-windows.ps1 -Aksi hapus
```

Cara kerjanya:
- Berjalan hanya saat lu masuk ke Windows (tidak menyimpan kata sandi Windows). Kalau komputer mati pada jamnya, dijalankan begitu menyala.
- Docker Desktop dinyalakan otomatis bila belum menyala (menunggu sampai 4 menit).
- Log tiap putaran ada di `yp-mms-backup\log\`.
- **Bila gagal atau ditahan di karantina:** muncul pemberitahuan di Windows, dan berkas `PERINGATAN-BACKUP.txt` tertinggal di folder backup sampai putaran berikutnya berhasil.
- Kelemahan: komputer harus menyala. Jalur 2 menutupnya.

### Jalur 2: GitHub Actions di repo PRIVAT terpisah

Gratis (repo privat mendapat 2000 menit per bulan; satu putaran sekitar 2 sampai 3 menit). Tidak bergantung pada komputer lu.

1. Buat repo **privat** baru di GitHub, misalnya `yp-mms-backup-jadwal`.
2. Salin [docs/templates/backup-workflow-repo-privat.yml](templates/backup-workflow-repo-privat.yml) ke repo itu sebagai `.github/workflows/backup.yml`.
3. Di repo privat itu: Settings, Secrets and variables, Actions, tambah dua rahasia: `BACKUP_DATABASE_URL` (alamat **Session pooler**, bukan koneksi langsung) dan `BACKUP_PASSPHRASE`.
4. Jalankan sekali dengan tangan lewat tab Actions, tombol Run workflow, dan pastikan hijau.
5. Bila gagal atau ditahan di karantina, pekerjaannya gagal dan GitHub mengirim e-mail ke lu.

Salinan terenkripsi disimpan 30 hari sebagai artifact di repo privat. Untuk arsip lebih panjang, unduh satu salinan sebulan ke komputer lu.

### Yang hanya bisa dilakukan lu
- Mengisi `.env.backup`, dan menjalankan `npm run backup` pertama kali.
- Membuat repo privat dan mengisi rahasianya.
- Menyimpan kata sandi enkripsi di pengelola kata sandi dan satu salinan offline.
