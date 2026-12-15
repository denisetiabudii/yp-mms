# Panduan mengisi environment YP-MMS

"Environment variable" adalah setelan rahasia atau sakelar yang disimpan di server, bukan di kode. Fitur yang kodenya sudah ada baru berjalan setelah setelannya diisi.

**Jangan pernah** menaruh nilai rahasia di chat, tangkapan layar, atau Git.

## 1. Status sekarang (diperiksa 15 Desember 2026, Vercel Production)

| Fitur | Setelan | Status |
|---|---|---|
| Koneksi database | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | Terisi |
| Login dengan Google | `NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED` | Terisi |
| Asisten "Tanya cara pakai" | `HELP_ASSISTANT_ENABLED`, `GROQ_API_KEY` | Terisi |
| Asisten AI draf kesimpulan | `AI_ASSISTANT_ENABLED`, `AI_PROVIDER`, `GROQ_API_KEY` | Terisi |
| Mode Demo | `NEXT_PUBLIC_DEMO_MODE_ENABLED` | Terisi, matikan sebelum dipakai klien |
| Alamat resmi untuk tautan | `NEXT_PUBLIC_SITE_URL` | **Belum** |
| E-mail | `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM` | **Belum** |
| WhatsApp otomatis | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | **Belum** |
| Pengiriman terjadwal | `CRON_SECRET` | **Belum** |

"Terisi" berarti namanya ada di Vercel. Nilainya tidak ikut diperiksa.

## Ringkasan biaya

Harga dalam dolar AS, diperiksa 15 Desember 2026. Perkiraan rupiah memakai asumsi US$1 = Rp16.000; kurs asli dan pajak bisa berbeda. Cek ulang halaman harga sebelum menjanjikan angka ke klien.

| Poin | Gratis? | Bila berbayar | Kendala utama |
|---|---|---|---|
| Vercel (tempat aplikasi) | Paket Hobby gratis, hanya untuk pemakaian pribadi non-komersial | US$20 per kursi pengembang per bulan (±Rp320 ribu) | Pemakaian organisasi/klien sebaiknya Pro |
| Supabase (database) | Paket Free gratis | Mulai US$25 per bulan (±Rp400 ribu) | Free tidak punya cadangan otomatis |
| Alamat resmi | Gratis | Tidak ada | Subdomain diatur pemilik domain |
| Login Google | Gratis | Tidak ada | Aplikasi Google harus dipublikasikan |
| Asisten AI (Groq) | Ada kuota gratis | Per pemakaian, sangat kecil | Kuota harian terbatas |
| E-mail (Resend) | 3.000 e-mail per bulan, maksimal 100 per hari | US$20 per bulan untuk 50.000 (±Rp320 ribu) | Perlu domain |
| WhatsApp otomatis | Tidak | ±Rp357 per pesan pemberitahuan | Templat belum didukung aplikasi |
| Pengiriman terjadwal | Bisa gratis lewat layanan cron luar | Ikut Vercel Pro | Vercel gratis hanya sekali sehari |

**Perkiraan untuk dipakai klien sungguhan:** Vercel Pro + Supabase Pro = **US$45 per bulan (±Rp720 ribu)**, belum termasuk pesan WhatsApp. Untuk uji coba, semuanya bisa Rp0.

### Vercel (tempat aplikasi dijalankan)

**Biaya:** Hobby US$0. Pro US$20 per kursi pengembang per bulan, termasuk kredit pemakaian US$20. Pengguna aplikasi tidak dihitung sebagai kursi.

**Kendala:** paket Hobby dibatasi untuk pemakaian pribadi non-komersial, dan cron paling sering sekali sehari.

### Supabase (database, akun, berkas)

**Biaya:** Free US$0. Pro mulai US$25 per bulan.

**Kendala:** Free: database 500 MB, maksimal 2 proyek aktif, **tanpa cadangan otomatis**, dan proyek dijeda bila seminggu tidak dipakai. Pro menyimpan cadangan harian 7 hari dan tidak dijeda. Untuk data rapat asli, cadangan adalah alasan utama memakai Pro.

## 2. Cara mengisi (berlaku untuk semua setelan)

### Di situs online (Vercel)

1. Buka vercel.com, pilih proyek **yp-mms**.
2. **Settings** → **Environment Variables** → **Add**.
3. Isi **Name** persis seperti di panduan ini (huruf besar semua) dan **Value** tanpa tanda kutip dan tanpa spasi di ujung.
4. Environment: **Production**. Untuk kunci rahasia, pilih jenis **Sensitive/Secret**.
5. **Save**.
6. **Wajib:** **Deployments** → titik tiga pada deployment teratas → **Redeploy**. Tanpa ini setelan baru belum dipakai.

### Di komputer sendiri (untuk mencoba)

1. Buka `.env.local` di folder proyek (bila belum ada, salin dari `.env.local.example`).
2. Tambahkan satu baris per setelan: `NAMA=nilai`. Satu nama cukup sekali; bila ditulis dua kali, yang terakhir menang.
3. Hentikan server (Ctrl+C), lalu jalankan lagi:

```bash
npm run dev
```

4. Buka http://localhost:3000.

### Memastikan sudah terbaca

Masuk sebagai Super Admin Grup → **Organisasi** → **Kesehatan Sistem**. Halaman itu memeriksa setelan inti (database, kunci rahasia, Mode Demo). Fitur opsional diperiksa lewat cara mencoba di bawah.

## 3. Setelan yang belum diisi

### 3.1 Alamat resmi aplikasi (mudah, gratis)

Dipakai untuk tautan di kalender, e-mail, dan WhatsApp.

```
NEXT_PUBLIC_SITE_URL=https://yp-mms.vercel.app
```

Setelah pindah ke subdomain Yuk Peduli, ganti dengan alamat baru, lalu redeploy. Saat pindah domain, ubah juga **Site URL** dan **Redirect URLs** di Supabase (Authentication → URL Configuration).

**Coba:** buka satu rapat, bagikan atau tambahkan ke kalender, cek tautannya.

**Biaya:** gratis.

**Kendala:** tidak ada biaya. Alamat subdomain baru bisa dipakai setelah pemilik domain memasang catatan DNS; sesudah diganti, login Google dan tautan lama perlu dicek ulang.

### 3.2 E-mail (Resend)

**Syarat:** punya domain dan akses ke pengaturan DNS-nya. Tanpa domain terverifikasi, Resend hanya bisa mengirim ke alamat pemilik akun Resend sendiri. Jadi fitur ini sebaiknya menunggu domain dari klien.

1. Daftar di resend.com.
2. **Domains** → **Add Domain**, lalu pasang catatan DNS yang ditampilkan. Tunggu sampai **Verified**.
3. **API Keys** → **Create API Key** (izin kirim saja), salin sekali.
4. Isi tiga setelan:

```
EMAIL_PROVIDER=resend
RESEND_API_KEY=(kunci dari langkah 3)
EMAIL_FROM=YP-MMS <noreply@domain-klien>
```

**Coba:** di **Akun Saya** centang "Kirim salinan ke e-mail akun saya", lalu buat rapat yang mengundang akun itu.

Paket gratis Resend punya batas harian; cek angka terbarunya di situs Resend.

**Biaya:** Free US$0: 3.000 e-mail per bulan, maksimal 100 per hari, 3 domain. Pro US$20 per bulan untuk 50.000 (kelebihan US$0,90 per 1.000).

**Kendala:** perlu domain dan akses DNS. Satu rapat dengan 20 peserta berarti 20 e-mail, jadi batas 100 per hari bisa tercapai pada hari ramai.

### 3.3 WhatsApp otomatis (jangan dinyalakan dulu)

Tombol **Bagikan via WhatsApp** sudah berfungsi tanpa setelan apa pun.

Pengiriman otomatis memakai WhatsApp Business Cloud API dari Meta. Aplikasi saat ini mengirim **pesan teks biasa**, sedangkan Meta hanya mengizinkan teks biasa dalam 24 jam sesudah penerima mengirim pesan lebih dulu. Pemberitahuan rapat butuh **pesan templat yang disetujui Meta**, dan dukungan templat **belum dibuat** di aplikasi. Mengisi `WHATSAPP_TOKEN` sekarang akan menghasilkan sebagian besar pesan gagal.

Urutan bila klien menghendaki: siapkan akun Meta Business dan nomor khusus → minta dukungan templat ditambahkan → baru isi:

```
WHATSAPP_TOKEN=(token permanen dari Meta)
WHATSAPP_PHONE_NUMBER_ID=(ID nomor dari Meta)
```

Meta menagih biaya per pesan templat.

**Biaya:** tarif Meta untuk pesan pemberitahuan (utility) ke nomor Indonesia sekitar **Rp357 per pesan**. Angka ini dari sumber pihak ketiga; halaman resmi Meta hanya menyediakannya sebagai berkas unduhan, jadi cek sebelum dipakai. Contoh: 20 peserta x 30 rapat = 600 pesan = ±Rp214 ribu per bulan.

**Kendala:** perlu akun Meta Business terverifikasi, nomor khusus, templat yang disetujui Meta, dan pengembangan tambahan di aplikasi.

### 3.4 Pengiriman terjadwal (`CRON_SECRET`)

Hanya berguna bila e-mail atau WhatsApp sudah aktif. Tanpa ini pun salinan tetap terkirim sesudah ada aksi pengguna dan saat halaman dibuka.

1. Buat kata acak panjang:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

2. Isi `CRON_SECRET` dengan hasilnya, lalu redeploy.
3. Pasang penjadwal yang memanggil `https://yp-mms.vercel.app/api/notifications/dispatch` setiap 5 menit dengan header `Authorization: Bearer <CRON_SECRET>`.

Vercel paket gratis hanya menjalankan cron sekali sehari. Untuk tiap 5 menit perlu Vercel Pro atau layanan cron luar. Layanan luar akan memegang rahasia itu, jadi pilih yang terpercaya.

**Coba:** panggil alamat itu tanpa header; jawaban yang benar adalah "Tidak berwenang" (401).

**Biaya:** `CRON_SECRET` sendiri gratis. Penjadwalnya gratis bila memakai layanan cron luar (cek syaratnya), atau ikut Vercel Pro.

**Kendala:** Vercel Hobby tidak bisa tiap 5 menit.

## 4. Yang sudah terisi: cara memakainya

- **Tanya cara pakai:** buka **Bantuan**, ketik pertanyaan.
- **Draf kesimpulan AI:** masuk sebagai notulis rapat, buka notulen yang sudah disimpan, bagian **Asisten AI: draf kesimpulan** → **Buat draf**. Tidak muncul untuk rapat **Rahasia**. Isi notulen dikirim ke Groq, jadi minta persetujuan klien sebelum dipakai untuk data asli.
- **Login Google:** tombol ada di halaman masuk. Hanya akun yang e-mailnya sudah terdaftar di YP-MMS yang bisa masuk. Lihat `PANDUAN_LOGIN_KEAMANAN.md`.

### Biaya dan kendala yang sudah terisi

**Asisten AI (Tanya cara pakai dan draf kesimpulan)**

**Biaya:** Groq punya paket gratis tanpa kartu kredit. Bila berbayar, ditagih per token: sumber pihak ketiga menyebut sekitar US$0,33 per 1 juta token masukan dan US$0,71 per 1 juta token keluaran untuk model bawaan (gpt-oss-120b), jadi satu draf kurang dari Rp100. Alternatif Claude (`AI_PROVIDER` dikosongkan, `ANTHROPIC_API_KEY`) tidak gratis: model yang dipakai aplikasi US$4 per 1 juta token masukan dan US$20 per 1 juta keluaran, perkiraan kasar Rp1.000 per draf.

**Kendala:** kuota gratis dibatasi per menit dan per hari untuk seluruh akun; angka pastinya lihat console.groq.com/settings/limits. Bila kuota habis, asisten gagal menjawab sementara. Isi notulen dikirim ke pihak ketiga.

**Login Google**

**Biaya:** gratis.

**Kendala:** selama aplikasi di Google Cloud berstatus **Testing**, hanya akun yang terdaftar sebagai penguji (maksimal 100) yang bisa masuk. Publikasikan aplikasinya sebelum dipakai klien.

**Database dan kunci (`SUPABASE_SECRET_KEY` dan lainnya)**

**Biaya:** tidak ada biaya terpisah, ikut paket Supabase.

**Kendala:** kunci rahasia memberi akses penuh ke database. Ganti segera bila pernah terlihat orang lain.

**Mode Demo**

**Biaya:** gratis.

**Kendala:** tombolnya membingungkan pengguna asli, jadi matikan sebelum diserahkan.

## 5. Sebelum diserahkan ke klien

- `NEXT_PUBLIC_DEMO_MODE_ENABLED=false`, lalu redeploy (tombol Mode Demo hilang).
- `NEXT_PUBLIC_SITE_URL` memakai alamat resmi.
- Kunci yang pernah terlihat di chat atau tangkapan layar diganti.
- Database dan kunci produksi dipisah dari yang dipakai uji coba.

## 6. Bukan environment variable

Notifikasi ringkasan pagi pukul 07.00 WIB dinyalakan lewat perubahan database (migrasi M89), bukan lewat setelan di Vercel.

Memindahkan aplikasi ke database kosong dan menambah pengguna: lihat `PANDUAN_DATABASE_BARU.md`.

## 7. Sumber harga

- https://vercel.com/pricing dan https://vercel.com/docs/cron-jobs/usage-and-pricing
- https://supabase.com/pricing
- https://resend.com/pricing
- https://developers.facebook.com/docs/whatsapp/pricing (tarif Indonesia sekitar Rp357: https://convia.id/en/blog/biaya-whatsapp-business-api-resmi-2026, pihak ketiga)
- https://console.groq.com/docs/rate-limits (harga per token: https://pricingsaas.com/news/article/groq-raised-gpt-oss-120b-and-20b-token-prices, pihak ketiga)
- https://platform.claude.com/docs/en/about-claude/pricing
