# Keputusan pemilik 2026-12-09 dan cara kerjanya

Untuk pemilik proyek dan pengembang berikutnya.

| Topik | Keputusan | Hasil |
|---|---|---|
| Editor peran (PRD §13) | **A. Tetap kamus** | Delapan peran PRD tetap; halaman `/users/roles` hanya referensi. Kebutuhan khusus lewat penugasan (Auditor, izin akses rapat, akses sementara, tim). Butir PRD ini dianggap selesai. |
| Notifikasi e-mail dan WhatsApp | **Semua jenis notifikasi** | M47 `20261225000000_notification_channels` + pengirim server (lihat di bawah). |
| Google Calendar | **Cukup .ics + tautan** | Sinkronisasi dua arah (OAuth) tidak dibangun; PRD menaruhnya di fase berikutnya. |
| Form rapat & undangan → React Hook Form + Zod | **Ya** | Selesai; aturan bisnis tetap satu sumber (lihat di bawah). |
| Data uji preview | **Tidak dihapus** | Database dan Vercel sekarang lingkungan pengembangan. |

## Cara kerja notifikasi e-mail dan WhatsApp

1. Basis data tetap menulis notifikasi dalam aplikasi seperti biasa (saluran utama, real-time).
2. Setiap pengguna mengatur salurannya sendiri di **Akun Saya → Saluran notifikasi**: e-mail (bawaan aktif) dan nomor WhatsApp + persetujuan. WhatsApp hanya dikirim bila nomor diisi DAN disetujui. Nomor tidak pernah ditulis ke Audit Log.
3. Pengirim server mengklaim notifikasi baru **satu kali** (`notification_outbox_claim`, hanya kunci rahasia server; aman bila berjalan bersamaan) lalu mengirim salinan sesuai pilihan penerima dan layanan yang terpasang (Resend untuk e-mail, WhatsApp Cloud API).
4. Pengirim berjalan otomatis setelah setiap aksi yang membuat notifikasi dan setelah halaman dimuat. Untuk pengingat terjadwal saat tidak ada yang membuka aplikasi: panggil `GET /api/notifications/dispatch` setiap 5 menit dengan `Authorization: Bearer <CRON_SECRET>` (Vercel Cron paket Pro, atau layanan cron eksternal). `vercel.json` sengaja tidak ditambahkan: paket Hobby hanya mengizinkan cron harian dan jadwal 5 menit akan menggagalkan deploy.
5. Rapat Rahasia: pesan di luar aplikasi netral, tanpa judul atau isi. Notifikasi yang lebih tua dari 1 hari tidak dikirim; notifikasi yang ada sebelum M47 tidak dikirim ulang.
6. Mode Demo menyimpan pilihan saluran tetapi tidak mengirim apa pun.

E-mail undangan khusus (dibuat 2026-12-07) dihapus karena kini tercakup pengirim umum (mencegah undangan terkirim dua kali).

## React Hook Form + Zod

Form rapat Produksi dan form undangan pengguna kini dikelola React Hook Form dengan `zodResolver`. Skema Zod memanggil aturan yang sudah ada (`validateMeetingFields` — sama dengan Mode Demo — dan `validateInviteFields` — sama dengan Server Action), jadi pesan, urutan fokus, dan perilaku tidak berubah. Form rapat versi Demo (prototipe) tetap memakai aturan domain yang sama tanpa React Hook Form.

Uji di peramban menemukan dan memperbaiki dua bug lama pada form rapat: (a) konfirmasi "Rapat berhasil dibuat" bisa hilang setelah melanjutkan draf atau karena simpan otomatis berbunyi tepat setelah rapat dibuat (membuat draf baru) — kini simpan otomatis berhenti saat formulir dikirim dan konfirmasi ditampilkan dari URL `?created=<id>`; (b) draf rapat BARU yang dipulihkan meminta "alasan perubahan" bila tanggal diubah — kini hanya untuk mengubah rapat yang sudah ada.

## Panduan uji

`docs/PANDUAN_UJI_ALUR_BISNIS.md`: langkah uji semua alur bisnis dengan akun milik sendiri (termasuk cara membuat satu akun per peran memakai satu kotak masuk Gmail).
