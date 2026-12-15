# Geladi bersih: mulai dari database kosong di situs online

Tujuan: mencoba alur dari nol, persis seperti saat klien pertama kali memakai. Akun Supabase tetap yang sekarang, **proyek baru**, lalu situs Vercel yang sekarang diarahkan ke sana.

**Biaya:** Rp0 (paket gratis).

## Yang perlu dipahami dulu

- Selama geladi, **situs online memakai database kosong**. Data uji yang lama tidak hilang, hanya tidak terlihat. Jangan lakukan saat klien atau teman sedang mencoba.
- Supabase Free hanya mengizinkan **2 proyek aktif**. Kalau sudah dua, jeda salah satu yang tidak dipakai (jangan yang berisi data uji bila mau kembali cepat, dan jangan dihapus).
- Langkah pemasang migrasi (`db:apply`) **belum pernah dijalankan ke Supabase sungguhan**. Geladi ini sekaligus ujiannya.

Pilihan lebih aman bila tidak mau mengganggu situs: jalankan di komputer sendiri dengan mengisi `.env.local` dari proyek baru, lalu `npm run dev`. Alurnya sama.

## A. Persiapan

- [ ] Kode terbaru sudah di-push ke `main` dan Vercel selesai membangun. Tanpa ini halaman **Angkat CEO** belum ada di situs.
- [ ] `psql` terpasang. Di PowerShell:

```powershell
winget install PostgreSQL.PostgreSQL.17
```

Lalu buka terminal baru dan tambahkan `C:\Program Files\PostgreSQL\17\bin` ke PATH bila perintah `psql --version` belum dikenali.

- [ ] Catat tiga nilai lama untuk kembali. Ambil dari proyek **lama** di Supabase (**Project Settings → API Keys**): URL, publishable key, secret key. Simpan di berkas pribadi, bukan di chat.

## B. Buat proyek Supabase baru

1. supabase.com → **New project**, nama misalnya `yp-mms-geladi`, wilayah **Singapore**.
2. Simpan kata sandi database.

## C. Pasang struktur database

1. Di proyek baru tekan **Connect** → salin **Session pooler** connection string.
2. Di folder proyek:

```bash
npm run db:apply -- --url "postgresql://postgres.<ref-baru>:<kata-sandi>@<host>:5432/postgres"
```

- [ ] Selesai tanpa galat. Perintah boleh diulang.
- **Periksa `<ref-baru>` benar.** Jangan pernah memakai alamat proyek lama.
- Bila berhenti dengan galat, jangan lanjut; catat pesannya (tanpa kata sandi).

## D. Setelan proyek baru di Supabase

- [ ] **Authentication → Sign In / Providers:** matikan **Allow new users to sign up**.
- [ ] **Authentication → URL Configuration:** Site URL `https://yp-mms.vercel.app`, Redirect URL `https://yp-mms.vercel.app/**`.
- [ ] **Authentication → Password security:** minimal 10 karakter.

SMTP dilewati: akun dibuat langsung dari Supabase.

## E. Arahkan situs ke database baru

Vercel → proyek `yp-mms` → **Settings → Environment Variables**, ubah yang berlingkup **Production**:

| Nama | Isi |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL proyek baru |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key baru |
| `SUPABASE_SECRET_KEY` | secret key baru |
| `NEXT_PUBLIC_DEMO_MODE_ENABLED` | `false` |
| `NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED` | `false` (Google perlu setelan ulang untuk proyek baru) |

Lalu **Deployments** → titik tiga → **Redeploy**, dengan **Use existing Build Cache dimatikan**.

## F. Admin pertama

1. Buat `.env.baru.local` di folder proyek (tidak ikut Git):

```
NEXT_PUBLIC_SUPABASE_URL=https://<ref-baru>.supabase.co
SUPABASE_SECRET_KEY=<secret key baru>
```

2. Jalankan:

```bash
npm run db:first-admin -- .env.baru.local
```

Untuk geladi, email boleh karangan seperti `admin@example.com` karena tidak ada email yang dikirim.

## G. Jalankan alur dari awal

Buka situs di jendela **Incognito**.

### 1. Angkat CEO
- [ ] Masuk sebagai admin. Yang muncul harus halaman **Angkat CEO pertama**.
- [ ] Di Supabase: **Authentication → Users → Add user → Create new user**, email `ceo@example.com`, kata sandi sementara, centang **Auto Confirm User**. **Buat satu akun ini saja dulu**; bila ada akun lain, halaman itu tidak berlaku.
- [ ] Muat ulang halaman, tekan **Angkat sebagai CEO**.
- [ ] Muncul **Dasbor Admin**. Halaman Angkat CEO tidak bisa dibuka lagi.

### 2. Lengkapi CEO
- [ ] **Pengguna & Hak Akses**: rapikan nama CEO.
- [ ] Masuk sebagai CEO (jendela lain), pastikan bisa masuk.
- [ ] CEO → **Persetujuan Admin**: beri admin **izin sementara** agar pengisian pengguna tidak disetujui satu per satu.

### 3. Tambah pengguna

Buat di Supabase (cara yang sama), lalu beri jabatan di **Pengguna & Hak Akses**.

| Akun | Jabatan di | Untuk mencoba |
|---|---|---|
| `direktur@example.com` | satu unit, sebagai Direktur/Mudir | laporan unit |
| `manager@example.com` | unit itu, sebagai Manager | membuat rapat |
| `notulis@example.com` | unit itu, sebagai Staff | mengisi notulen |
| `staff@example.com` | unit itu, sebagai Staff | tugas |
| `admin2@example.com` | dijadikan Super Admin | admin cadangan |

- [ ] Kalau muncul "perlu persetujuan", setujui sebagai CEO di **Persetujuan Admin**.

### 4. Satu rapat sampai selesai

- [ ] Manager membuat rapat di unit itu. **Sertakan CEO sebagai peserta**: rapat wajib menyertakan pengguna dari tingkat induk (sebanyak yang ada, sampai 3).
- [ ] Pilih Notulis, agenda, waktu hari ini.
- [ ] Staff melihat undangan dan menyimpan kehadiran.
- [ ] Manager memulai rapat, lalu menyelesaikannya.
- [ ] Notulis mengisi notulen dan keputusan, lalu **Ajukan**.
- [ ] Pimpinan rapat: **Minta revisi**, notulis perbaiki, lalu **Setujui**.
- [ ] Manager membuat tindak lanjut untuk Staff.
- [ ] Staff mengisi progres dan bukti, **Ajukan verifikasi**; verifikator **Verifikasi**.
- [ ] CEO melihat **Dasbor**, **Arsip Rapat**, **Laporan**, lalu cetak PDF notulen.

### 5. Uji yang harus ditolak

- [ ] Rapat **Rahasia** tanpa Staff: tidak muncul di akun Staff, termasuk lewat pencarian.
- [ ] Staff membuka `/users` dan `/audit-log` lewat alamat: ditolak.
- [ ] Manager membuka `/dasbor-admin`: ditolak.

### 6. Cek sistem

- [ ] Super Admin → **Organisasi → Kesehatan Sistem**: tidak ada tanda merah.
- [ ] **Audit Log** mencatat pengangkatan CEO.
- [ ] Besok pagi: notifikasi **Ringkasan hari ini** muncul pukul 07.00 WIB bagi yang punya rapat atau tugas hari itu.

## H. Kembali ke database lama

1. Vercel: kembalikan tiga nilai lama, serta `NEXT_PUBLIC_DEMO_MODE_ENABLED` dan `NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED` seperti semula (`true`).
2. **Redeploy** tanpa build cache.
3. Masuk dengan akun uji lama untuk memastikan.
4. Hapus `.env.baru.local`. Proyek geladi boleh dijeda atau dihapus kalau sudah tidak dipakai.

## Catatan hasil

| Langkah | Berhasil? | Masalah yang ditemukan |
|---|---|---|
| Pasang migrasi | | |
| Angkat CEO | | |
| Tambah pengguna | | |
| Alur rapat | | |
| Uji penolakan | | |
| Cek sistem | | |
