# Panduan Backup YP-MMS (versi sederhana)

Ditulis untuk pemilik produk yang sedang memahami konsepnya. Belum ada skrip; ini peta alurnya dulu.

## 1. Dua angka yang menentukan semuanya

| Istilah | Pertanyaannya | Contoh |
|---|---|---|
| **Celah data** (RPO) | Kalau terjadi musibah, **berapa lama data terakhir** boleh hilang? | Backup harian: sampai 24 jam hilang |
| **Waktu pulih** (RTO) | **Berapa lama** sampai aplikasi hidup lagi? | Pulihkan dari file: puluhan menit |

Celah data = jarak dari backup terakhir sampai musibahnya. Semua yang dibuat di jarak itu **hilang permanen**.

## 2. Frekuensi: sehari sekali vs sebulan sekali

```
Waktu →  ──────────────────────────────────────────────────────►
                     musibah terjadi di sini
                              ↓
Tiap bulan:   [B]───────────────X
              └── semua rapat, notulen, tindak lanjut sepanjang bulan HILANG

Tiap hari:    [B][B][B][B][B][B]X
                                └ maksimal 1 hari hilang

Tiap 6 jam:   [B][B][B][B][B][B]X
                                └ maksimal 6 jam hilang
```

**Sebulan sekali lebih buruk, bukan lebih baik.** Notulen yang sudah disetujui dan tindak lanjut yang sudah dikerjakan bisa hilang semua.

Tapi frekuensi **bukan pilihan satu-satunya**. Pakai berlapis:

| Lapis | Seberapa sering | Disimpan berapa lama | Gunanya |
|---|---|---|---|
| Sering | Tiap 6 jam atau harian | 7 hari | Kehilangan data baru-baru ini |
| Mingguan | Seminggu sekali | 4 minggu | Kesalahan yang baru disadari beberapa hari kemudian |
| **Bulanan** | Sebulan sekali | 12 bulan | Arsip jangka panjang, kesalahan yang disadari berbulan-bulan kemudian |

Jadi "sebulan sekali" cocok sebagai **arsip panjang**, bukan sebagai satu-satunya backup.

Untuk celah di bawah beberapa menit, Supabase punya fitur arsip perubahan terus-menerus (PITR) di paket berbayar tambahan. Cek harga terbarunya di dashboard sebelum presentasi.

## 3. Alur satu putaran backup

```
┌──────────┐   ┌─────────────┐   ┌──────────────────┐   ┌────────────┐
│ 1. AMBIL │──►│ 2. KARANTINA│──►│ 3. UJI PULIH     │──►│ 4. PUTUSKAN│
│ salin     │   │ simpan di    │   │ pulihkan ke       │   │            │
│ seluruh   │   │ folder       │   │ database kosong   │   │            │
│ database  │   │ terpisah     │   │ sementara; cek    │   │            │
│ (satu     │   │ (belum       │   │ relasi dan jumlah │   │            │
│ momen)    │   │ dianggap     │   │ baris tiap tabel  │   │            │
└──────────┘   │ aman)        │   └──────────────────┘   └─────┬──────┘
               └─────────────┘                                 │
                                   ┌───────────────────────────┴───────┐
                                   ▼                                   ▼
                          LOLOS                                  GAGAL
                  pindah ke ARSIP SEHAT                  tetap di karantina
                  + rapikan salinan lama                 + kabar ke pemilik
                  + mingguan: salin ke luar              arsip sehat TIDAK disentuh
                    lokasi (terkunci)
```

Aturan emas: **pembersihan salinan lama hanya jalan setelah salinan baru lolos uji pulih.**

## 4. Apa yang harus ikut disalin

| Bagian | Kenapa penting |
|---|---|
| Tabel aplikasi (`public`) | Rapat, notulen, tindak lanjut, Audit Log |
| **Data akun (`auth`)** | Tabel profil menunjuk ke akun ini. Tanpanya, pemulihan gagal di relasi |
| File lampiran (storage) | Terpisah dari database |
| Kode dan migrasi | Sudah ada di GitHub dan di komputer lokal |

## 5. Pemeriksaan sebelum salinan dianggap sehat

1. Diambil dalam satu snapshot (semua tabel dari satu waktu).
2. Mencakup `public` dan `auth`.
3. **Berhasil dipulihkan ke database kosong dengan semua aturan kunci dan relasi menyala.** Satu uji ini membuktikan kunci utama dan relasi.
4. Jumlah baris tiap tabel sama dengan sumber.
5. Tanda kerusakan halus: jumlah baris Audit Log tidak boleh berkurang.

## 6. Memenuhi 3-2-1-1-0

| Angka | Cara memenuhinya |
|---|---|
| 3 salinan | Database hidup + arsip lokal + arsip luar lokasi |
| 2 media | Komputer lokal + penyimpanan cloud |
| 1 luar lokasi | Salinan mingguan ke cloud |
| 1 terkunci/offline | Salinan luar lokasi dengan kunci anti-hapus, atau disk yang dicabut |
| 0 error | Uji pulih otomatis (langkah 3) + uji pulih manual sebulan sekali |

## 7. Yang perlu diputuskan pemilik

1. Berapa lama data baru boleh hilang (6 jam? 1 hari?).
2. Tempat penyimpanan luar lokasi dan siapa yang memegang kuncinya.
3. Ke mana kabar kegagalan dikirim (email atau WhatsApp).
4. Cadangan berisi data Rahasia dan hash akun: **wajib dienkripsi**.
