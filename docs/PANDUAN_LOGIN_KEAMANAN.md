# Panduan: keamanan masuk dan persiapan uji harian

## 1. Segera: tutup pendaftaran umum

Supabase → **Authentication → Sign In / Providers** → matikan **Allow new users to sign up**.

Selama menyala, siapa pun yang punya kunci publik aplikasi (terlihat di browser) bisa mendaftar, mengonfirmasi emailnya, lalu mendapat profil "staff" aktif. Undangan dari admin tetap berjalan setelah dimatikan. Migrasi M84 menutup celah yang sama di database, jadi lakukan keduanya.

## 2. Terapkan dua migrasi

| Migrasi | Isi |
|---|---|
| M84 `20270201000000_sign_in_security` | Verifikasi 2 langkah ditegakkan di database, akun daftar sendiri ditolak, tautan rapat wajib http/https |
| M85 `20270202000000_login_devices` | Daftar perangkat yang sedang masuk |

Sebelum diterapkan, kartu verifikasi 2 langkah dan daftar perangkat tidak muncul di Akun Saya. Aplikasi lainnya berjalan seperti biasa.

## 3. Mengaktifkan login Google (gratis)

1. [Google Cloud Console](https://console.cloud.google.com/) → buat proyek → **Google Auth Platform**: isi nama aplikasi dan email dukungan, audiens **External**. Untuk uji coba biarkan statusnya **Testing** dan daftarkan email penguji di **Audience → Test users** (maksimal 100). **Publish** baru dilakukan untuk pemakaian klien, karena Google meminta halaman beranda dan kebijakan privasi.
2. **Clients → Create client → Web application**. Pada **Authorized redirect URIs** isi `https://lilwtmuciqsaftoysama.supabase.co/auth/v1/callback`.
3. Supabase → **Authentication → Sign In / Providers → Google**: aktifkan, tempel Client ID dan Client Secret. Simpan secret hanya di sana, jangan di berkas proyek.
4. Supabase → **Authentication → URL Configuration**: **Site URL** tetap alamat utama (`https://yp-mms.vercel.app`, jangan ditambah `/auth/callback`, karena dipakai tautan email). **Redirect URLs** harus mencakup `https://yp-mms.vercel.app/**` (dan `http://localhost:3000/**` untuk uji lokal).
5. Vercel → **Settings → Environment Variables**: `NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED` = `true`, lalu deploy ulang.

Yang perlu diketahui:
- Hanya email yang **sudah diundang** yang bisa masuk. Email lain ditolak.
- Akun undangan baru harus membuat kata sandinya dulu lewat email undangan. Sesudah itu baru bisa memakai tombol Google.
- Saat pindah subdomain, langkah 4 diulang untuk alamat baru.

## 4. Verifikasi 2 langkah

- Dipasang sendiri oleh tiap orang di **Akun Saya → Verifikasi 2 Langkah**, memakai Google Authenticator atau sejenisnya. Belum diwajibkan.
- **CEO dan Super Admin yang belum memasangnya melihat spanduk pengingat** di bagian atas semua halaman, dengan tombol "Pasang sekarang" ke Akun Saya. Spanduk tidak mengunci apa pun, dapat ditutup untuk sesi peramban itu, muncul lagi pada sesi berikutnya, dan hilang setelah 2 langkah terpasang. Peran lain tidak melihatnya.
- Saran: Super Admin dan CEO memasangnya lebih dulu. Mewajibkannya (akses data ditahan sampai terpasang) direncanakan untuk produksi, bukan untuk akun uji.
- **Ponsel pengguna hilang:** Super Admin Grup → Pengguna → Ubah → **Atur ulang verifikasi 2 langkah**.
- **Ponsel Super Admin Grup hilang:** diatur ulang oleh Super Admin Grup lain. Karena itu siapkan **dua** Super Admin Grup. Kalau hanya satu, faktornya harus dihapus lewat database Supabase (`auth.mfa_factors`).

## 5. Perangkat yang sedang masuk

**Akun Saya** menampilkan perangkat, peramban, lokasi perkiraan, dan waktu masuk. Perangkat lain bisa dikeluarkan satu per satu atau sekaligus. Lokasi hanya perkiraan dari alamat internet dan hanya terisi di situs (Vercel).

## 6. Daftar uji harian

Pakai akun uji, bukan data asli klien.

| Peran | Yang dicoba tiap hari |
|---|---|
| Semua | Masuk, keluar, ganti tema, buka lonceng notifikasi, buka dari ponsel |
| Manager / Notulis | Buat rapat, ubah, batalkan; tulis notulen, simpan draf, ajukan; unggah lampiran |
| Pimpinan rapat / CEO | Tinjau dan setujui atau minta revisi notulen; putuskan persetujuan |
| Staff / PIC | Perbarui progres tindak lanjut, unggah bukti |
| Super Admin | Undang akun, ubah penugasan, lihat Audit Log |

Catat setiap masalah: akun apa, halaman apa, jam berapa, apa yang diharapkan, apa yang terjadi, dan tangkapan layar.

## 7. Batas yang belum ditutup

- Pemeriksaan unggahan melihat isi berkas (jenis, skrip, makro, program), tetapi **bukan antivirus**.
- Belum ada kebijakan `script-src` (CSP) penuh.
- Proyek Supabase masih proyek pengembangan tanpa cadangan otomatis. Untuk data asli, buat proyek produksi.
