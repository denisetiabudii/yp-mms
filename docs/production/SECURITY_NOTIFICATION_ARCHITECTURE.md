# Arsitektur Notifikasi Insiden Keamanan (usulan produksi)

Tanggal: 2 Desember 2026. Status: **usulan**, belum diimplementasikan. Tidak ada perubahan skema, migrasi, atau Supabase.

## 1. Apa yang ada di Mode Demo (simulasi)

Insiden keamanan simulasi muncul sebagai notifikasi Super Admin pada halaman Notifikasi yang sudah ada (tab "Keamanan", lencana header yang sama).

- Notifikasi **diturunkan** dari insiden tersimpan (ID stabil `keamanan:<incidentId>`), satu per insiden; insiden identik yang masih terbuka digabung dengan hitungan "Terulang N kali".
- Tautan `/security?incident=<incidentId>` membuka insiden yang tepat; akses diperiksa ulang saat tautan dipakai.
- Status baca (`notificationReads`, per pengguna) **terpisah** dari status insiden. Membaca/menutup notifikasi tidak mengakui, mengendalikan, atau menyelesaikan insiden; mengakui insiden tidak menandai notifikasi dibaca.
- Hanya Super Admin yang menerima; peran lain mendapat daftar kosong dan penolakan pada tautan (dijaga pada data, bukan hanya UI).
- Semua isi bertanda **SIMULATED EVENT**. Tidak ada pengiriman nyata (email, chat, pager) dan tidak ada klaim bahwa peringatan eksternal terkirim.

## 2. Prinsip produksi

1. **Jangan bergantung pada satu basis data.** Jika integritas basis data utama diragukan (hasil D/E pada konsol), jalur peringatan tidak boleh hanya bergantung pada `audit_logs` atau tabel `notifications` di basis data yang sama. Pengiriman harus memiliki jalur independen.
2. **Notifikasi dalam aplikasi adalah salah satu saluran, bukan satu-satunya.** Notifikasi dalam aplikasi memberi pengalaman yang sama dengan notifikasi lain; peringatan kritis harus juga keluar lewat saluran eksternal.
3. **Tidak ada klaim terkirim tanpa konfirmasi.** Status pengiriman hanya "terkirim" bila penyedia saluran mengonfirmasi; selain itu "menunggu", "gagal", atau "tidak diketahui".
4. **Status baca bukan status insiden**, sama seperti demo.

## 3. Arsitektur usulan

| Tahap | Rancangan | Catatan |
|---|---|---|
| Ingesti peristiwa keamanan | Aplikasi, PostgreSQL (pgaudit/log), dan log edge mengirim peristiwa ke penyimpanan log independen (log drain/SIEM) selain ke tabel peristiwa keamanan | Keputusan SM-1, SM-2. Peristiwa memakai model yang sama dengan demo (tanpa rahasia/token) |
| Pembentukan insiden | Pengelompokan di sisi independen (korelasi, deduplikasi per sidik jari: skenario/aturan + hasil + sumber, selama insiden terbuka) | Satu insiden, banyak peristiwa |
| Pembuatan notifikasi tingkat insiden | Satu notifikasi per insiden (bukan per peristiwa); pembaruan hitungan pada insiden yang sama | Ambang keparahan: tinggi/kritis, hasil bermasalah, kampanye |
| Pengiriman andal | Antrean pengiriman dengan ID idempoten per (insiden, saluran, penerima); outbox transaksional pada sisi yang menghasilkan insiden | Mencegah ganda dan kehilangan |
| Percobaan ulang dan kegagalan | Backoff eksponensial; batas percobaan; kegagalan permanen menaikkan peringatan sekunder ke saluran lain dan dicatat sebagai status pengiriman "gagal" yang terlihat di konsol | Status: menunggu, terkirim (terkonfirmasi), gagal, ditunda |
| Peringatan pemantau independen | Pemantau kedua (dead-man's switch) memberi peringatan bila pipeline log atau pengiriman berhenti | Skenario SEC-24; keputusan SM-2, SM-3 |
| Kontrol akses | Notifikasi keamanan hanya untuk Super Admin (dan personel IT/keamanan yang ditunjuk); RLS pada tabel notifikasi + pemeriksaan ulang saat membuka tautan; isi tidak memuat data rapat rahasia | Keputusan SM-4 |

## 4. Kegagalan yang harus dirancang

- Basis data utama tidak tersedia atau tidak tepercaya: peringatan tetap keluar dari jalur independen.
- Penyedia saluran gagal: percobaan ulang, lalu saluran cadangan; kegagalan terlihat.
- Peringatan banjir: deduplikasi per insiden dan pembatasan laju per penerima.
- Penerima tidak merespons: eskalasi berjenjang (belum diputuskan; SM-4).

## 5. Kesenjangan produksi saat ini

Belum ada: tabel/saluran peristiwa keamanan, log drain/SIEM, saluran peringatan eksternal, antrean pengiriman, retry, pemantau kedua, runbook respons. Notifikasi produksi saat ini masih turunan dari data prototipe (tabel `notifications` belum terhubung). Semua berstatus **Belum diimplementasikan**; kemampuan Supabase/Vercel terkait (log drain, webhook, retensi) **perlu verifikasi** sebelum diandalkan.

## 6. Keputusan terkait

SM-1 s.d. SM-8 pada `UNRESOLVED_DECISIONS_REGISTER.md`, ditambah SM-9 (ambang keparahan notifikasi dan penerima tambahan) dan SM-10 (jam respons dan eskalasi bila notifikasi tidak dibaca).
