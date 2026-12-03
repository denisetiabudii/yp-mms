# Matriks Kemampuan dan Keterbatasan Mode Demo

Mode Demo adalah simulasi lokal (Zustand + LocalStorage, tanpa Supabase). Dokumen ini membedakan apa yang demo **dapat simulasikan dengan jujur**, apa yang hanya **didekati**, apa yang **tidak dapat dijamin**, dan apa yang harus disediakan produksi dengan mekanisme berbeda. Tidak semua baris perlu ditiru di demo: menambah kerumitan Zustand hanya untuk meniru perilaku database tidak diinginkan.

Kunci: **Simulasi** (perilaku bisnis sama, mekanisme lokal), **Pendekatan** (mirip tetapi tidak setara), **Tidak dijamin** (tidak mungkin tanpa server).

| Aspek | Demo | Tingkat | Tidak dapat dijamin demo | Produksi harus menyediakan |
|---|---|---|---|---|
| Penyimpanan | Zustand + LocalStorage per peramban (sekitar 5 MB) | Pendekatan | Data hilang bila penyimpanan dihapus; tidak dibagi antarperangkat; terbatas kuota | Database durabel dengan cadangan dan uji pemulihan (PRD §9 Backup) |
| Banyak pengguna | 8 akun simulasi, ganti akun di satu peramban | Simulasi | Dua orang bekerja bersamaan di data yang sama | Pengguna nyata terautentikasi, sesi terpisah |
| Otorisasi | Kebijakan domain murni, dijalankan di klien | Simulasi | Penegakan keamanan: pengguna teknis dapat mengubah state | RLS, pemeriksaan sisi server, `SECURITY DEFINER` terkendali (PRD §9, §15.2) |
| Konkurensi | Perintah berurutan pada salinan data | Tidak dijamin | Pembaruan bersamaan, kunci, atomik lintas pengguna | Transaksi, kunci baris, versi baris, uji paralel di Postgres nyata |
| Identitas dan sesi | Kredensial publik `@demo.invalid` | Simulasi | Autentikasi, pencabutan sesi, undangan nyata | Supabase Auth, reset sandi, status akun (FR-001) |
| Jam dan waktu | Jam simulasi tetap (10 Nov 2026 09:00, maju 1 menit per peristiwa) | Pendekatan | Zona waktu nyata, pengingat tepat waktu | Waktu server Asia/Jakarta, `timestamptz` (PRD §10) |
| Tenggat | Tanggal dan jam, dibandingkan dengan jam simulasi | Simulasi | Penjadwalan pengingat berkala | Penghitungan di server, job terjadwal |
| Nomor rapat dan tugas | Pencacah di state | Pendekatan | Aman terhadap pembuatan paralel | Pencacah atomik atau sequence di database |
| Riwayat penugasan | Baris riwayat di state (mulai, berakhir, pelaku) | Pendekatan | Tahan lama dan dapat dikueri lintas waktu | Riwayat durabel (PRD §19; keputusan PD-2) |
| Audit | Catatan di state, ditambah per perintah | Pendekatan | Tidak dapat diubah; sumber tepercaya | Audit hanya-tambah, ditulis server, kolom §15.3 |
| Lampiran | Tautan atau catatan sebagai bukti tindak lanjut | Pendekatan | Penyimpanan berkas, ukuran, jenis, akses | Bucket privat, URL bertanda tangan masa berlaku (PRD §9, §15.2) |
| Notifikasi | Rekaman di state + turunan dari jam | Simulasi | Pengiriman, kegagalan kirim, email | Notifikasi persisten; email bila diputuskan (PRD §20.2 #8) |
| Integritas data | Validasi di perintah domain | Simulasi | Constraint, foreign key, unik | Constraint database, validasi server |
| Kerahasiaan | `canViewMeeting` pada klien | Simulasi | Kebocoran lewat API langsung, agregasi, pencarian | RLS dan uji akses lintas unit (PRD §18) |
| Pencarian dan arsip | Penyaringan di memori | Pendekatan | Skala besar, indeks | Pencarian terindeks, paginasi |
| Hapus data | Tidak ada perintah hapus | Tidak dimodelkan | Hapus lunak, hapus permanen oleh admin | PRD §10 aturan 12 |
| Peserta tanpa akun | 10 profil direktori non-login | Pendekatan | Pemodelan tamu | Keputusan N1; `profiles` terikat `auth.users` |

## Yang ditambahkan pada penyelarasan PRD dan sifatnya

| Kemampuan baru | Sifat di demo | Catatan |
|---|---|---|
| Tenggat berjam | Simulasi bisnis | Hasil bisnis sama dengan PRD §8.2 dan §14.3 |
| Riwayat penugasan | Pendekatan | Hanya menunjukkan hasil bisnis (siapa, kapan, berakhir kapan) |
| Catatan tanpa penugasan | Simulasi | Berdiri sendiri, bukan tindak lanjut |
| Moderator opsional | Simulasi | — |
| Kehadiran oleh notulis | Simulasi | Hak diuji di domain, penegakan sebenarnya di server |
| Penetapan notulis kemudian | Simulasi | — |

## Yang sengaja tidak ditambahkan ke demo

- Kunci, versi baris, atau antrean untuk meniru konkurensi.
- Penyimpanan berkas sungguhan (LocalStorage tidak cocok).
- Pengiriman email dan penjadwal pengingat.
- Peniruan RLS.

Alasannya: tiap tambahan membuat demo tampak memberi jaminan yang hanya dapat diberikan sistem berbasis server, dan memperumit alat yang justru dipertahankan sederhana sebagai referensi alur bisnis.

## Aturan pemisahan

1. Demo tidak mengimpor modul Supabase atau `server-only`. Dijaga sebagian oleh tes yang ada (`demo-gating`, `demo-proxy`) dan pemeriksaan baru di `demo-prd-alignment.test.ts` untuk berkas yang diubah. Tes graf-impor penuh (`demo-isolation.test.ts`, dirujuk di `src/proxy.ts`) **belum ada**.
2. Demo tidak menulis ke database produksi: tidak ada jaringan dan kunci LocalStorage sendiri (`yp-mms-demo`).
3. Produksi tidak mengimpor `src/data/demo`.
4. Kesesuaian diukur pada hasil bisnis (lihat `docs/production/DEMO_PRODUCTION_ACCEPTANCE_MATRIX.md`), bukan kesamaan implementasi.

## Simulasi Keamanan (ditambahkan 2 Desember 2026)

| Kemampuan di demo | Sifat | Batas |
|---|---|---|
| 30 skenario ancaman tersimulasi, kampanye 7 tahap | Simulasi lokal pada data demo (`/demo/security`, hanya Super Admin) | Bukan uji penetrasi, bukan pemantauan nyata, tidak ada permintaan ke Supabase atau jaringan |
| Model peristiwa dan insiden keamanan | Zustand + LocalStorage, terpisah dari audit bisnis | Tidak menjadi bukti produksi; tidak tahan-ubah |
| Alur insiden (akui, selidiki, terkendali, selesai, positif palsu, catatan, eskalasi) | Hanya mencatat status | Tidak menjalankan penahanan, tidak mengirim pesan ke DBA/IT-Security |
| Matriks cakupan dan kemampuan platform | Dihitung dari kemampuan produksi terverifikasi | Menjalankan simulasi tidak mengubah sel menjadi "Didukung" |
| Menu "Simulasi Keamanan" | Hanya Mode Demo dan Super Admin | Tidak ada di produksi |

Yang sengaja **tidak** ada di demo: muatan eksploit, serangan nyata, pemantauan infrastruktur nyata, peringatan eksternal, penyimpanan log independen, akses Super Admin ke isi rapat rahasia (peristiwa tidak memuat data rapat). Lihat `SECURITY_ATTACK_SIMULATION_REPORT.md`.
