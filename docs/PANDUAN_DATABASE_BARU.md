# Panduan memulai dari database kosong

Dipakai bila aplikasi dipindah ke proyek Supabase baru tanpa membawa data lama.

## Yang terisi otomatis dan yang kosong

| Terisi otomatis oleh migrasi | Kosong |
|---|---|
| Struktur organisasi, daftar jabatan, jenis rapat, pengaturan bawaan, wadah lampiran | Akun pengguna, penugasan, rapat, notulen, tugas, berkas, catatan audit |

Data lama **tidak ikut**. Bila harus dibawa, itu pekerjaan tersendiri (ekspor dan impor database serta berkas).

## Biaya dan kendala

- **Biaya:** proyek Supabase baru paket Free US$0 (maksimal 2 proyek aktif); Pro mulai US$25 per bulan. Lihat `PANDUAN_ENVIRONMENT.md`.
- **Perlu:** program `psql` (bagian dari PostgreSQL, gratis) dan Node.js di komputer yang memasang.
- **Kendala email:** tanpa SMTP sendiri, Supabase hanya mengirim email ke anggota organisasi Supabase dan jumlahnya sangat dibatasi. Undangan ke pengguna lain akan gagal. Lihat langkah 5.

## Langkah

### 1. Buat proyek Supabase baru

Di supabase.com buat proyek, pilih wilayah Singapura, simpan kata sandi database di tempat aman. Wilayah tidak bisa diubah setelah proyek dibuat, dan wilayah ini pula yang dijawab bila ada yang bertanya di mana data disimpan.

### 2. Pasang semua migrasi

Ambil **Connection string** jenis *Session pooler* dari tombol **Connect** di proyek baru. Di folder aplikasi:

```bash
npm run db:apply -- --url "postgresql://postgres.<ref>:<kata-sandi>@<host>:5432/postgres"
```

Jangan pakai `--with-platform-shim` di Supabase. Perintah ini aman diulang; yang sudah terpasang dilewati. Alamat tersebut berisi kata sandi, jadi jangan disalin ke chat.

### 3. Siapkan berkas env proyek baru

Buat `.env.baru.local` (tidak ikut Git):

```
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key>
SUPABASE_SECRET_KEY=<secret key>
```

Nilainya ada di **Project Settings → API Keys**.

### 4. Buat Super Admin pertama (tugas DBA)

```bash
npm run db:first-admin -- .env.baru.local
```

Skrip menampilkan alamat proyek tujuan, lalu menanyakan email, nama, dan kata sandi. Cukup **satu** Super Admin. Skrip menolak bila database sudah punya akun apa pun.

### 5. Setelan proyek baru di Supabase

- **Authentication → Sign In / Providers:** matikan **Allow new users to sign up**.
- **Authentication → URL Configuration:** Site URL = alamat aplikasi; Redirect URLs = alamat itu diakhiri `/**`.
- **Authentication → Password security:** panjang minimal 10.
- **Authentication → SMTP:** isi SMTP sendiri (misalnya Resend; perlu domain).
- **Authentication → Email templates:** salin dari `supabase/email-templates.md`.
- Login Google: ikuti `PANDUAN_LOGIN_KEAMANAN.md`.

### 6. Arahkan aplikasi ke proyek baru

Di Vercel ganti tiga nilai pada langkah 3, lalu matikan Mode Demo (`NEXT_PUBLIC_DEMO_MODE_ENABLED=false`).

Samakan wilayah fungsi Vercel dengan wilayah database di **Settings → Functions → Function Regions**: pilih **Singapore (sin1)** untuk database di Singapura. Bila berbeda, setiap pengambilan data menyeberang negara, sehingga aplikasi lebih lambat dan data ikut diproses di negara lain. Sebagai contoh, proyek uji saat ini memakai database dan fungsi di Mumbai (bom1).

Lalu **Redeploy**. Untuk memastikan wilayahnya, jalankan `curl -sI <alamat aplikasi>/login` dan lihat header `x-vercel-id`: bagian keduanya harus `sin1`.

Masuk sebagai Super Admin, buka **Organisasi → Kesehatan Sistem**, pastikan tidak ada tanda merah.

## Mengangkat CEO pertama (wajib)

Saat Super Admin itu masuk, aplikasi langsung menampilkan halaman **Angkat CEO pertama** dan halaman lain tertutup sampai selesai.

- Isi nama dan email CEO (email diketik dua kali). CEO menerima undangan dan membuat kata sandinya sendiri.
- **Tanpa SMTP:** buat akun CEO di Supabase (**Authentication → Users → Add user**, centang **Auto Confirm User**), lalu muat ulang halaman itu dan tekan **Angkat sebagai CEO**. Minta CEO mengganti sandinya di **Akun Saya** dan menyalakan verifikasi 2 langkah.

Ini satu-satunya perubahan hak akses tanpa persetujuan. Berlaku hanya bila belum pernah ada CEO dan belum ada akun lain, lalu **terkunci permanen** dan tercatat di Audit Log.

**Perhatian:** siapa pun yang memasang bisa mendaftarkan email mana saja sebagai CEO. Pilih orang yang dipercaya dan periksa Audit Log.

## Menambah pengguna

### Urutan yang disarankan

Tambahkan juga **Super Admin kedua** (disetujui CEO); PRD bagian 19 meminta minimal dua admin.

1. **Direktur/Mudir tiap unit**, disetujui CEO di **Persetujuan Admin**.
2. **Manager, staf, dan lainnya.** Perubahan di dalam unit disetujui Direktur unit itu.

Untuk memasukkan banyak orang sekaligus, CEO dapat memberi Super Admin **izin sementara** di halaman Persetujuan Admin, sehingga tidak perlu menyetujui satu per satu.

### Cara A: undang lewat aplikasi (perlu SMTP)

**Pengguna & Hak Akses → Undang**, isi email, nama, unit, dan jabatan. Orangnya menerima email dan membuat kata sandi sendiri.

### Cara B: tanpa email

1. Supabase → **Authentication → Users → Add user → Create new user**. Isi email dan kata sandi sementara, centang **Auto Confirm User**.
2. Di aplikasi, buka **Pengguna & Hak Akses**, pilih akun itu, lalu beri unit dan jabatan.
3. Sampaikan kata sandi sementara langsung ke orangnya, dan minta ia menggantinya di **Akun Saya**.

Belum ada impor massal dari Excel/CSV.
