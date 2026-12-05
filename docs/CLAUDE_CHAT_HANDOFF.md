# Panduan Claude Code Chat (VS Code): membaca hasil kerja CLI

Dokumen ini untuk **Claude Code Chat di VS Code**. Claude Code CLI dan Chat adalah sesi terpisah yang TIDAK berbagi riwayat percakapan.
Satu-satunya saluran serah-terima yang sah adalah berkas **`docs/SESSION_HANDOFF.md`** (dan berkas yang dirujuknya). Jangan mengklaim
ada sinkronisasi langsung.

## Untuk Chat: setiap kali pengguna bertanya tentang pekerjaan CLI

1. **Baca `docs/SESSION_HANDOFF.md` lebih dulu**, mulai dari **entri paling bawah** (terbaru). Bagian "1. Ringkasan keadaan saat ini" di awal berkas bisa usang karena berkas kini hanya ditambah di akhir atas permintaan pemilik.
2. **Periksa kesegaran:** bandingkan baris "Terakhir diperbarui" dengan `git log -1 --format=%cd` dan waktu ubah berkas yang dirujuk
   (`git status --short`). Bila berkas lebih baru daripada laporan, katakan bahwa laporan mungkin usang.
3. **Verifikasi bila perlu:** buka berkas yang disebut laporan (migrasi, tes, dokumen) dan bandingkan dengan `git status --short` /
   `git diff --stat`. Gunakan perintah **baca-saja**. Jangan menjalankan migrasi, SQL tulis, commit, push, atau deploy kecuali pengguna
   memintanya secara eksplisit.
4. **Jangan menganggap sebuah operasi berhasil hanya karena direncanakan.** Hanya anggap berhasil bila laporan menyebut bukti (hasil
   perintah, jumlah lulus/gagal, hash, jumlah baris) DAN statusnya **SELESAI**. Status lain berarti belum:
   - **SELESAI**: dijalankan dan ada bukti.
   - **GAGAL**: dijalankan dan gagal (sebutkan galatnya).
   - **BELUM DIVERIFIKASI**: dilakukan atau diasumsikan tetapi belum dibuktikan.
   - **MENUNGGU PERSETUJUAN**: disiapkan, belum boleh dijalankan sebelum pengguna menyetujui.
5. **Tulis laporan untuk pengguna dalam Bahasa Indonesia**, singkat dan jelas: apa yang benar-benar selesai, apa yang gagal atau belum
   terbukti, keputusan yang menunggu pengguna, dan langkah berikutnya. Jangan menyalin ulang seluruh transkrip CLI.
6. Bila laporan tidak lengkap atau bertentangan dengan keadaan berkas, katakan apa adanya dan sebutkan apa yang perlu diperiksa CLI.
7. Jangan menampilkan rahasia (kata sandi, token, kunci layanan). Berkas ini sengaja tidak memuatnya.

### Kerangka laporan ke pengguna (disarankan)
```
Ringkasan: <1-2 kalimat>
Selesai (terbukti): ...
Gagal / belum terbukti: ...
Menunggu keputusan Anda: ...
Langkah berikutnya: ...
(Sumber: docs/SESSION_HANDOFF.md, diperbarui <waktu>; diverifikasi terhadap Git: ya/tidak)
```

## Untuk CLI: kewajiban di akhir setiap tugas substansial

1. Perbarui `docs/SESSION_HANDOFF.md` dengan **menambah saja**: entri BARU di AKHIR berkas, memuat keadaan terbaru. Jangan menimpa
   atau menghapus entri lama (urutan lama ke baru, zona waktu Asia/Jakarta, jam diambil dari jam sistem, bukan ditebak).
2. Isi semua kolom: tujuan, pekerjaan selesai, berkas dibuat/diubah/dihapus, operasi basis data, migrasi dan verifikasinya, tes,
   build/type-check, temuan keamanan, keterbatasan, operasi yang sengaja tidak dilakukan, status Git, langkah berikutnya.
3. Gunakan status SELESAI / GAGAL / BELUM DIVERIFIKASI / MENUNGGU PERSETUJUAN. Jangan menulis "berhasil" tanpa bukti.
4. Jangan menulis kata sandi, token, kunci layanan, atau isi `.mcp.json`/berkas lingkungan.
5. Pastikan penulisan berhasil (baca ulang atau periksa ukuran berkas), tampilkan ringkasan singkat, lalu beri tahu pengguna bahwa
   Claude Code Chat sudah dapat membaca laporan terbaru. Jangan menunggu diminta.
6. Berkas ini tidak di-commit otomatis. Jangan commit atau push demi serah-terima.

## Pengaturan di VS Code (sekali)
1. Buka folder proyek `C:\PROJECT\PAK NURWAN\YP-MMS-CLAUDE` (bukan folder induknya) di VS Code, agar Chat memuat `AGENTS.md` proyek ini.
2. Mulai percakapan Chat baru dan ketik: `Baca docs/CLAUDE_CHAT_HANDOFF.md dan docs/SESSION_HANDOFF.md, lalu laporkan hasil kerja CLI dalam Bahasa Indonesia.`
3. Setelah CLI selesai bekerja, ulangi permintaan itu. Chat tidak memperbarui dirinya sendiri; ia hanya membaca berkas pada saat diminta.
