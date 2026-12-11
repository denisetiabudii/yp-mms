# Draf uji singkat — integrasi (PRD §16, FR-020)

Untuk pemilik proyek, diuji sendiri di lingkungan lokal atau preview. Semua integrasi **mati secara bawaan**. Kode tidak berisi kredensial; nilai hanya diisi di `.env.local` (lokal) atau di pengaturan variabel lingkungan hosting. Nama variabel ada di `.env.local.example`.

Setelah mengubah variabel, mulai ulang server (`npm run dev`, atau deploy ulang).

## 1. Kalender dan WhatsApp tanpa kredensial (langsung bisa diuji)

Tidak perlu variabel apa pun. `NEXT_PUBLIC_SITE_URL` opsional (alamat publik untuk tautan; bila kosong dipakai alamat yang sedang dibuka).

1. Masuk sebagai peserta atau pengelola sebuah rapat, buka **Rapat → (pilih rapat)**.
2. Di bawah judul ada tiga tombol: **Unduh .ics**, **Tambah ke Google Calendar**, **Bagikan via WhatsApp**.
3. **Unduh .ics** → buka berkasnya (Google Calendar: Setelan → Impor). Periksa: judul, jam WIB benar, lokasi, tautan "Rincian" kembali ke aplikasi.
4. **Tambah ke Google Calendar** → tab baru Google Calendar terisi; simpan, cek jamnya.
5. **Bagikan via WhatsApp** → WhatsApp Web/aplikasi terbuka dengan teks undangan; pilih penerima sendiri.
6. Ulangi pada rapat **Rahasia**: judul dan lokasi **tidak boleh** muncul (hanya "Rapat Rahasia", waktu, dan tautan).
7. Rapat yang tidak boleh Anda lihat: buka `/meetings/<id>/ics` secara langsung → harus "Rapat tidak ditemukan" (404).

## 2. E-mail undangan (perlu akun Resend)

Isi: `EMAIL_PROVIDER=resend`, `RESEND_API_KEY=<kunci Anda>`, `EMAIL_FROM="YP-MMS <noreply@domain-terverifikasi>"`. Juga perlu `SUPABASE_SECRET_KEY` (sudah dipakai aplikasi) untuk membaca alamat e-mail peserta di server.

1. Buat rapat baru dengan diri Anda (akun uji dengan e-mail yang bisa Anda buka) sebagai peserta.
2. Dalam ±1 menit, e-mail "Undangan rapat: <judul>" masuk, berisi waktu WIB, lokasi, tautan rincian, dan tautan Google Calendar.
3. Rapat **Rahasia**: subjek hanya "Undangan rapat", tanpa judul/lokasi.
4. Kosongkan `RESEND_API_KEY` → buat rapat lagi → rapat tetap tersimpan normal, tidak ada e-mail, tidak ada pesan galat.

## 3. WhatsApp Business Cloud API (opsional, perlu akun Meta)

Variabel: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`. Adaptor sudah ada (`src/lib/integrations/whatsapp.ts`, `sendWhatsAppText`) tetapi **belum dipanggil otomatis** dari alur mana pun: pengiriman otomatis ke nomor pribadi memerlukan keputusan (nomor siapa disimpan di mana, persetujuan penerima, templat pesan yang disetujui Meta). Tombol "Bagikan via WhatsApp" di atas sudah memenuhi kebutuhan berbagi tanpa kredensial.

## 4. Asisten AI — draf kesimpulan notulen (perlu kunci Anthropic)

Isi: `AI_ASSISTANT_ENABLED=true` dan kunci penyedia: `AI_PROVIDER=groq` + `GROQ_API_KEY=<kunci>` (model bawaan `openai/gpt-oss-120b`), atau `ANTHROPIC_API_KEY=<kunci>` (model `claude-opus-5-5`). Isi rapat dikirim ke layanan Anthropic; **minta persetujuan klien** sebelum dipakai dengan data nyata.

1. Masuk sebagai **notulis** sebuah rapat Umum/Internal, buka notulennya, isi pembahasan atau keputusan, lalu **Simpan draf**.
2. Di bawah editor muncul kartu **Asisten AI: draf kesimpulan** → klik **Buat draf**. Dalam beberapa detik muncul 3–6 kalimat.
3. Periksa: tidak ada fakta/angka/nama baru yang tidak ada di catatan. **Salin teks** lalu tempel ke kolom Kesimpulan bila setuju. Tidak ada yang tersimpan otomatis.
4. Rapat **Rahasia**: kartu tidak muncul sama sekali.
5. Akun bukan notulis (mis. pimpinan): kartu tidak muncul.
6. Kosongkan `AI_ASSISTANT_ENABLED` → kartu hilang.

## Yang diuji otomatis (tanpa jaringan)

`tests/unit/integrations.test.ts`: isi .ics (UTC, escape, lipat baris, Rahasia tanpa judul), tautan Google/WhatsApp, semua adaptor mati tanpa variabel dan tidak memanggil jaringan, AI menolak rapat Rahasia walau aktif, e-mail menyaring alamat dan mengirim satu permintaan per penerima.
