# Panduan Pengujian Keamanan YP-MMS (alat open-source dan pihak ketiga)

Untuk pemilik/pengembang aplikasi, menguji situs produksi atau pratayang milik sendiri. Semua alat di sini bekerja dari **luar** aplikasi: cukup memberi tautan (URL), tidak perlu kode sumber maupun akses ke server. Hasilnya untuk Anda baca sendiri; tidak satu pun yang mengubah data di YP-MMS.

Lihat juga [SECURITY_CHECK_2026-12-11.md](SECURITY_CHECK_2026-12-11.md) untuk hasil pemeriksaan kode dan database yang sudah dikerjakan dari dalam repo.

## Sebelum mulai

- Pakai URL **pratayang/dev** (`https://yp-mms.vercel.app` atau domain uji Anda), bukan domain yang sudah dipegang klien, kecuali Anda memang berwenang mengujinya.
- Simpan setiap hasil (ekspor PDF/JSON atau tangkapan layar) di satu folder, misalnya `C:\PROJECT\PAK NURWAN\keamanan-hasil\`, di luar repo ini.
- Alat pemindai otomatis ("scanner") kadang menghasilkan **positif palsu**: sebelum melaporkan sebagai celah, cek dulu apakah memang bisa direproduksi secara manual.

## 1. Header dan konfigurasi (paling cepat, gratis, tanpa akun)

| Alat | Alamat | Yang diperiksa |
|---|---|---|
| Mozilla Observatory | https://observatory.mozilla.org/ | Header keamanan (CSP, HSTS, X-Frame-Options, dll), memberi nilai A–F |
| securityheaders.com | https://securityheaders.com/ | Sama, laporan lebih ringkas |
| SSL Labs | https://www.ssllabs.com/ssltest/ | Kekuatan sertifikat TLS dan konfigurasi HTTPS |

**Cara pakai:** buka salah satu tautan di atas, tempel URL `https://yp-mms.vercel.app`, tekan tombol pindai, tunggu hasilnya (biasanya di bawah satu menit, SSL Labs bisa beberapa menit). Baca bagian yang ditandai merah/kuning lebih dulu.

Header yang sudah dipasang di aplikasi ini ada di [next.config.ts](../../next.config.ts) (`X-Frame-Options`, `Content-Security-Policy`, dll, lihat bagian 1 dan 2 laporan 11 Desember). Hasil pindai seharusnya mencerminkan itu; kalau nilainya rendah, berarti Vercel belum menyajikan header itu atau konfigurasinya belum ter-deploy.

## 2. Pemindai kerentanan web menyeluruh

| Alat | Jenis | Cara pakai singkat |
|---|---|---|
| **OWASP ZAP** (open-source) | Program yang dijalankan di laptop Anda | Unduh dari https://www.zaproxy.org/download/. Buka ZAP → masukkan URL di kolom "URL to attack" → pilih "Automated Scan" → Attack. Laporan muncul di tab kiri, bisa diekspor HTML/JSON. Mode "Baseline" (lewat Docker: `docker run -t ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t https://yp-mms.vercel.app`) lebih aman untuk aplikasi yang sedang dipakai, karena tidak mencoba menulis data |
| **Nuclei** (open-source, baris perintah) | Program CLI, memakai kumpulan "templates" komunitas | Pasang dari https://github.com/projectdiscovery/nuclei. Jalankan `nuclei -u https://yp-mms.vercel.app -t http/` untuk memindai dengan templat bawaan |
| **Pentest-Tools.com** | Layanan daring, sebagian gratis | Buka https://pentest-tools.com/website-vulnerability-scanning/website-scanner, masukkan URL, mulai pindai. Butuh verifikasi kepemilikan domain untuk pindaian penuh |
| **Qualys FreeScan** | Layanan daring, gratis dengan pendaftaran | https://freescan.qualys.com/freescan/ — pilih "Web Application Scan", masukkan URL |

**Catatan penting:** mode pemindaian "Active"/"Full" pada ZAP dan sejenisnya **mencoba mengirim data** (termasuk formulir login dan isian lain) untuk melihat reaksi aplikasi. Pada aplikasi yang memakai akun uji (bukan data klien), ini aman dilakukan, tapi:
- Pakai akun uji, bukan akun dengan data rapat sungguhan.
- Setelah selesai, periksa Audit Log Super Admin untuk melihat apakah pemindai membuat banyak entri aneh, dan bersihkan rapat/akun uji yang tidak diperlukan.
- Jangan arahkan ke domain produksi klien tanpa izin tertulis.

## 3. Celah khusus yang relevan untuk YP-MMS

Alat umum di atas tidak tahu alur bisnis aplikasi ini. Untuk menguji hal yang spesifik, lakukan manual dengan dua akun uji berbeda peran (lihat `docs/PANDUAN_UJI_ALUR_BISNIS.md` bagian 0):

- **Kontrol akses (IDOR):** salin URL rapat Rahasia dari akun yang berhak (mis. `/meetings/<id>`), lalu buka tautan itu persis sama di akun yang **tidak** terlibat rapat tersebut. Harus tampil "tidak ditemukan", bukan isi rapat.
- **Eskalasi peran:** dari akun Staff, coba buka langsung URL halaman admin (`/users`, `/organization`) dan rute API (`/api/notifications/dispatch`). Harus ditolak (403), bukan dialihkan diam-diam ke data.
- **Unggah berkas:** lihat [SECURITY_CHECK_2026-12-11.md](SECURITY_CHECK_2026-12-11.md) bagian 2 — sudah diuji di repo ini (bukan alat pihak ketiga).

## 4. Memeriksa dependensi (paket npm)

| Alat | Cara pakai |
|---|---|
| `npm audit` | Di folder proyek: `npm audit --omit=dev` untuk paket yang benar-benar ikut ke produksi |
| GitHub Dependabot | Otomatis aktif bila repo ada di GitHub (Settings → Security → Dependabot). Memberi tahu lewat email/PR saat ada paket rentan |
| Snyk | https://snyk.io/ — hubungkan repo GitHub, pindai otomatis, gratis untuk proyek kecil |

## 5. Melaporkan hasil

Untuk setiap temuan yang Anda anggap nyata (bukan dari membaca laporan alat begitu saja, tapi sudah dicoba ulang manual):
1. Tuliskan: halaman/URL, langkah reproduksi, akun yang dipakai, apa yang seharusnya terjadi vs apa yang terjadi.
2. Jangan tempelkan data rapat/notulen sungguhan ke laporan atau ke mana pun di luar sistem.
3. Bawa temuan itu kembali untuk diperbaiki di kode, sama seperti proses migrasi M44–M54 sebelumnya.
