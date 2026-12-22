# Geladi bersih: coba aplikasi dari nol

Tujuan: nyobain alurnya dari database kosong, persis kayak klien pas pertama kali pakai. Akun Supabase tetap yang sekarang, tapi bikin **proyek baru**, terus situs Vercel yang sekarang diarahin ke sana.

**Biaya:** Rp0 (paket gratis).

## Baca dulu biar nggak kaget

- Selama geladi, **situs online pakai database kosong**. Data uji yang lama nggak hilang, cuma nggak kelihatan. Jangan geladi pas ada temen atau klien lagi nyoba.
- Supabase gratis cuma boleh **2 proyek aktif**. Kalau udah dua, jeda satu yang nggak dipakai (jangan dihapus).
- Perintah pasang migrasi (`db:apply`) **belum pernah jalan di Supabase beneran**. Geladi ini sekalian ujiannya. Kalau error, berhenti dulu dan kirim pesan error-nya ke gua (tanpa password).
- Mau aman? Jalanin di laptop aja: isi `.env.local` dari proyek baru, terus `npm run dev`. Alurnya sama persis.

## A. Siap-siap

- [ ] Kode terbaru udah di-push ke `main` dan Vercel selesai build. Kalau belum, halaman Angkat CEO belum ada.
- [ ] `psql` udah kepasang (program buat kirim SQL ke database dari terminal). Di PowerShell:

```powershell
winget install PostgreSQL.PostgreSQL.17
```

Pas install, cukup centang **Command Line Tools**. Buka terminal baru, cek `psql --version`. Kalau belum kenal, tambah `C:\Program Files\PostgreSQL\17\bin` ke PATH.

- [ ] Catat 3 nilai lama buat jaga-jaga balik lagi. Ambil dari proyek **lama** (Supabase → **Project Settings → API Keys**): URL, publishable key, secret key. Simpan di catatan pribadi, jangan di chat.

## B. Bikin proyek Supabase baru

1. supabase.com → **New project**. Nama bebas, misal `yp-mms-geladi`. Wilayah **Singapore**.
2. Simpan password database-nya.

## C. Pasang struktur database

1. Di proyek baru klik **Connect**, salin **Session pooler** connection string.
2. Di folder proyek, jalanin:

```bash
npm run db:apply -- --url "postgresql://postgres.<ref-baru>:<password>@<host>:5432/postgres"
```

- [ ] Selesai tanpa error. Aman diulang kok.
- **Cek `<ref-baru>` udah bener.** Jangan sampai nembak ke proyek lama.
- Berhenti di error? Jangan lanjut. Catat pesannya.

## D. Atur proyek baru di Supabase

- [ ] **Authentication → Sign In / Providers:** matiin **Allow new users to sign up**.
- [ ] **Authentication → URL Configuration:** Site URL `https://yp-mms.vercel.app`, Redirect URL `https://yp-mms.vercel.app/**`.
- [ ] **Authentication → Password security:** minimal 10 karakter.

SMTP skip dulu. Akun dibuat langsung dari dashboard Supabase.

## E. Arahin situs ke database baru

Vercel → proyek `yp-mms` → **Settings → Environment Variables**, ganti yang **Production**:

| Nama | Isi |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL proyek baru |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key baru |
| `SUPABASE_SECRET_KEY` | secret key baru |
| `NEXT_PUBLIC_DEMO_MODE_ENABLED` | `false` |
| `NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED` | `false` (Google perlu diatur ulang buat proyek baru) |

Terus **Settings → Functions → Function Regions**: ganti **Mumbai (bom1)** jadi **Singapore (sin1)**, simpan. Database uji yang lama ada di Mumbai, makanya fungsinya juga di Mumbai. Kalau database udah di Singapura tapi fungsinya masih di Mumbai, tiap ambil data bolak-balik antarnegara (lebih lambat), dan data ikut diproses di India.

Terus **Deployments** → titik tiga → **Redeploy**, dan **matiin Use existing Build Cache**.

- [ ] Cek wilayahnya udah pindah. Di PowerShell:

```powershell
curl.exe -sI https://yp-mms.vercel.app/login | findstr /i x-vercel-id
```

Bagian kedua harus `sin1`, contohnya `sin1::sin1::…`. Kalau masih `bom1`, berarti yang jalan belum deploy baru.

## F. Bikin admin pertama

1. Bikin file `.env.baru.local` di folder proyek (nggak ikut Git):

```
NEXT_PUBLIC_SUPABASE_URL=https://<ref-baru>.supabase.co
SUPABASE_SECRET_KEY=<secret key baru>
```

2. Jalanin:

```bash
npm run db:first-admin -- .env.baru.local
```

Buat geladi, email boleh ngarang kayak `admin@example.com` karena nggak ada email yang dikirim.

## G. Jalanin alurnya dari awal

Buka situs di jendela **Incognito**.

### 1. Angkat CEO
- [ ] Masuk sebagai admin. Yang muncul harus halaman **Angkat CEO pertama**.
- [ ] Di Supabase: **Authentication → Users → Add user → Create new user**, email `ceo@example.com`, password sementara, centang **Auto Confirm User**. **Bikin akun ini aja dulu.** Kalau udah ada akun lain, halaman itu nggak berlaku.
- [ ] Muat ulang halaman, klik **Angkat sebagai CEO**.
- [ ] Masuk ke **Dasbor Admin**. Halaman Angkat CEO nggak bisa dibuka lagi.

### 2. Lengkapin CEO
- [ ] **Pengguna & Hak Akses**: rapiin nama CEO.
- [ ] Masuk sebagai CEO (jendela lain), pastiin bisa login.
- [ ] CEO → **Persetujuan Admin**: kasih admin **izin sementara** biar nambah pengguna nggak perlu disetujui satu-satu.

### 3. Tambah pengguna

Bikin di Supabase (cara yang sama), terus kasih jabatan di **Pengguna & Hak Akses**.

| Akun | Jabatan di | Buat nyoba |
|---|---|---|
| `direktur@example.com` | satu unit, sebagai Direktur/Mudir | laporan unit |
| `manager@example.com` | unit itu, sebagai Manager | bikin rapat |
| `notulis@example.com` | unit itu, sebagai Staff | isi notulen |
| `staff@example.com` | unit itu, sebagai Staff | tugas |
| `admin2@example.com` | dijadiin Super Admin | admin cadangan |

- [ ] Kalau muncul "perlu persetujuan", setujuin sebagai CEO di **Persetujuan Admin**.

### 4. Satu rapat sampai tuntas

- [ ] Manager bikin rapat di unit itu. Bagian **Wajib diundang** muncul satu blok per tingkat di atas (unit, terus grup). Pilih orangnya, atau pencet **Pilihkan otomatis**. CEO nggak masuk daftar karena udah otomatis lihat semua rapat.
- [ ] Pilih Notulis, agenda, waktu.
- [ ] Staff lihat undangan dan simpan kehadiran.
- [ ] Manager **Mulai rapat**, terus **Selesaikan rapat**.
- [ ] Notulis isi notulen dan keputusan, terus **Kirim untuk tinjauan**.
- [ ] Pimpinan rapat: **Minta revisi**, notulis benerin, terus **Setujui**.
- [ ] Manager bikin tindak lanjut buat Staff.
- [ ] Staff isi progres dan bukti, **Ajukan verifikasi**. Verifikator **Verifikasi**.
- [ ] CEO lihat **Dasbor**, **Arsip Rapat**, **Laporan**, terus cetak PDF notulen.

### 5. Yang harusnya ditolak

- [ ] Rapat **Rahasia** tanpa Staff: nggak muncul di akun Staff, termasuk di pencarian.
- [ ] Staff buka `/users` dan `/audit-log` lewat alamat: ditolak.
- [ ] Manager buka `/dasbor-admin`: ditolak.

### 6. Cek sistem

- [ ] Super Admin → **Organisasi → Kesehatan Sistem**: nggak ada tanda merah.
- [ ] **Audit Log** nyatat pengangkatan CEO.
- [ ] Besok pagi: notifikasi **Ringkasan hari ini** muncul jam 07.00 WIB buat yang punya rapat atau tugas hari itu.

## H. Balik ke database lama

1. Vercel: balikin tiga nilai lama, plus `NEXT_PUBLIC_DEMO_MODE_ENABLED` dan `NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED` kayak semula (`true`).
2. **Settings → Functions → Function Regions**: balikin ke **Mumbai (bom1)**, karena database lama di Mumbai.
3. **Redeploy** tanpa build cache.
4. Login pakai akun uji lama buat mastiin.
5. Hapus `.env.baru.local`. Proyek geladi boleh dijeda atau dihapus kalau udah nggak dipakai.

## Catatan hasil

| Langkah | Berhasil? | Masalah yang ketemu |
|---|---|---|
| Pasang migrasi | | |
| Angkat CEO | | |
| Tambah pengguna | | |
| Alur rapat | | |
| Uji penolakan | | |
| Cek sistem | | |
