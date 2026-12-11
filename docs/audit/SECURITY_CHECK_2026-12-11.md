# Pemeriksaan keamanan masukan, lampiran, dan AI (11 Desember 2026)

Acuan: [OWASP Top 10:2025](https://owasp.org/Top10/2025/0x00_2025-Introduction/) (web) dan [OWASP Top 10 untuk aplikasi LLM](https://genai.owasp.org/llm-top-10/) (AI). Ini pemeriksaan mandiri oleh pengembang, **bukan** uji penetrasi independen dan bukan jaminan "tanpa celah".

Keterangan: **Aman** = diperiksa dan diuji; **Diperbaiki** = ada celah, sudah ditutup; **Sisa** = belum tertutup.

## 1. Risiko web beserta turunannya

| Kategori OWASP 2025 | Turunan yang diperiksa | Hasil |
|---|---|---|
| A01 Kontrol akses rusak | Membuka data orang lain lewat ID (IDOR/BOLA), memanggil fungsi di luar peran (BFLA), SSRF, pengalihan terbuka, pembingkaian halaman (clickjacking), CSRF | Aman: RLS di semua tabel, 73 aksi server berpenjaga, fungsi database memeriksa wewenang sendiri, tanpa akses anonim; tujuan pengalihan dibatasi; asal permintaan Server Action diperiksa Next.js. **Diperbaiki:** clickjacking (header `X-Frame-Options`, `frame-ancestors`) |
| A02 Salah konfigurasi | Header keamanan, bocornya versi server, bucket publik | **Diperbaiki:** header keamanan ditambahkan, `X-Powered-By` dimatikan. Bucket lampiran privat |
| A03 Rantai pasok perangkat lunak | Paket rentan | **Diperbaiki:** paket produksi 0 kerentanan. **Sisa:** 3 kerentanan pada alat pengujian (vitest), tidak ikut ke produksi |
| A04 Kegagalan kriptografi | Rahasia di kode atau di peramban, HTTPS | Aman: kunci hanya di server; HSTS dipasang |
| A05 Injeksi | **SQL injection**, filter PostgREST, **XSS** (tersimpan, terpantul, DOM), rumus CSV/Excel, injeksi pada cetak/PDF, kalender (.ics), e-mail, tautan `javascript:` / `data:` | Aman: semua tulis lewat fungsi berparameter; SQL dinamis memakai parameter; React meng-escape semua teks; satu-satunya HTML mentah adalah skrip tema yang statis; cetak, CSV, dan .ics di-escape; tautan rapat hanya `http(s)` |
| A06 Desain tidak aman | Unggah berkas, batas ukuran, penyalahgunaan fitur berbayar | **Diperbaiki:** lihat bagian 2; batas permintaan draf AI |
| A07 Kegagalan autentikasi | Tebak kata sandi, enumerasi akun, sesi | Aman: kunci 15 menit setelah 3 gagal, pesan tidak membocorkan akun, sesi dapat dicabut. **Sisa:** perlindungan kata sandi bocor di Supabase belum dinyalakan; belum ada verifikasi dua langkah |
| A08 Integritas data/perangkat lunak | Menimpa berkas atau data | Aman: berkas tidak dapat ditimpa atau dihapus pengguna; versi baris mencegah timpa diam-diam |
| A09 Pencatatan dan peringatan | Jejak audit | Aman: audit append-only. **Sisa:** belum ada peringatan otomatis untuk pola serangan |
| A10 Penanganan kondisi tak terduga | Pesan galat membocorkan detail, gagal-terbuka | Aman: pesan netral; pemeriksaan hak dan berkas gagal-tertutup |

## 2. Lampiran (serangan unggah berkas)

**Celah yang ditemukan:** yang diperiksa hanya nama berkas, bukan isinya. Berkas berisi kode yang diberi nama `.jpg` diterima.

**Perbaikan:**
1. **Karantina** (migrasi M54, **sudah diterapkan** 11 Desember 2026): unggahan masuk ke penampungan yang tidak bisa dibaca siapa pun; hanya yang lulus pemeriksaan server yang dipindahkan ke penyimpanan utama.
2. **Pemeriksaan isi untuk semua jenis:** gambar, PDF, Office baru dan lama, OpenDocument, RTF, ZIP, audio, video, teks. Jenis yang tidak dapat diperiksa ditolak.

Yang ditolak: program menyamar, kode PHP/HTML/skrip di dalam gambar (termasuk *polyglot*), SVG/HTML, tanda berkas tidak cocok ekstensi, makro Office, objek RTF, PDF berskrip atau bersisipan, program atau arsip di dalam ZIP.

**Sisa:** bukan antivirus. Malware yang disamarkan di dalam dokumen berbentuk sah, isi arsip yang terkompresi, atau skrip PDF yang dikompresi dapat lolos. Antivirus memerlukan layanan tambahan.

## 3. Asisten AI

| Risiko | Hasil |
|---|---|
| Injeksi perintah (langsung dan lewat isi notulen) | Dampak kecil: AI tidak punya alat atau akses apa pun, hasilnya hanya teks usulan; ditambah instruksi bahwa catatan adalah data |
| Bocornya informasi sensitif | Rapat Rahasia tidak pernah dikirim. Rapat Umum/Internal **dikirim ke pihak ketiga**: perlu persetujuan klien |
| Penanganan keluaran tidak aman | Aman: ditampilkan sebagai teks di kolom baca-saja, tidak pernah sebagai HTML, tidak tersimpan otomatis |
| Pemakaian tanpa batas | **Diperbaiki:** 5 permintaan per 10 menit per pengguna (per instans server); pasang juga batas di penyedia |
| Wewenang berlebihan | Aman: hanya notulis rapat itu |

## 4. Bukti pengujian

- Serangan injeksi lewat fungsi database (salinan lokal): teks tersimpan apa adanya, pencarian tidak melebar, nilai terlalu besar dan tautan berbahaya ditolak.
- Di aplikasi hasil build: judul, tujuan, tempat, dan agenda berisi skrip tidak dijalankan di daftar, detail, notulen, kalender, dan notifikasi; `.jpg` berisi PHP dan `.jpg` polyglot ditolak serta dihapus; PNG asli diterima.
- Setelah M54: unggah langsung ke penyimpanan utama ditolak, berkas di karantina tidak dapat dibaca, dan pendaftaran tanpa pemeriksaan ditolak; berkas asli tetap masuk dan dapat diunduh.
- Dua lampiran yang sudah tersimpan diperiksa ulang: keduanya lulus.

## 5. Yang perlu dilakukan pemilik

1. Supabase → Authentication → Password security: nyalakan perlindungan kata sandi bocor (bila paket mendukung).
2. Sebelum dipakai klien: uji penetrasi independen.
