# Keputusan Bisnis yang Perlu Dikonfirmasi — Bapak Nurwan

Dokumen ini untuk **Business Flow Preview YP-MMS**. Aplikasi yang diperlihatkan adalah simulasi alur kerja (data fiktif di browser), bukan sistem operasional. Tujuan: Bapak menilai apakah alur ini sesuai dengan proses nyata Yuk Peduli. Setiap butir di bawah adalah **asumsi** yang saat ini dipakai aplikasi, **bukan** aturan yang sudah disetujui.

Catatan: dokumen PRD asli (`.docx`) tidak ada di repositori saat audit; rujukan PRD di bawah berasal dari catatan proyek dan belum dicocokkan ulang dengan PRD aslinya.

## 1. Sudah dinyatakan eksplisit (menurut catatan proyek)

* Tiga klasifikasi rapat: Umum, Internal, Rahasia (PRD §15.1; keputusan #3 masih menunggu konfirmasi apakah cukup).
* Keputusan yang memerlukan aksi wajib memiliki minimal satu action item (PRD §10). **Koreksi (setelah PRD asli dibaca):** PRD tidak menyebut aturan ini sebagai syarat persetujuan notulen; PRD §7 menempatkan persetujuan sebelum penetapan tindak lanjut. Demo kini hanya menandai keputusan yang belum bertindak lanjut. Kapan aturan ditegakkan: keputusan terbuka PD-1 (`docs/production/UNRESOLVED_DECISIONS_REGISTER.md`).
* Tindak lanjut memiliki PIC, batas waktu, verifikasi, dan alasan wajib saat mengubah PIC/batas waktu atau membatalkan.
* Staf mengisi kehadiran; notulis menyusun notulen; semua aksi penting tercatat di log aktivitas.

## 2. Asumsi yang dipakai aplikasi saat ini (mohon dikonfirmasi)

| # | Asumsi di aplikasi | Di mana terlihat saat demo |
|---|---|---|
| A1 | Yang boleh **membuat/mengelola rapat**: Direktur Unit, Manager, Kepala Divisi (dalam cakupan organisasinya). Notulis, Pimpinan Rapat, CEO, Staf tidak. | Tombol *Buat Rapat* |
| A2 | **Persetujuan notulen satu langkah** oleh Pimpinan Rapat. Direktur/CEO tidak menyetujui. | Halaman Notulen/Persetujuan |
| A3 | Induk mencakup bawahan: Direktur Unit melihat rapat Internal semua departemen di unitnya; CEO melihat Internal seluruh grup. | Jumlah rapat per akun |
| A4 | **CEO dan Super Admin tidak otomatis** melihat isi rapat Rahasia; hanya yang terlibat atau diberi izin khusus. | Rapat Rahasia Direksi |
| A5 | Tindak lanjut dapat dibuat oleh pimpinan, notulis, atau pengelola rapat tersebut; **instruksi langsung** tanpa rapat hanya oleh CEO dan Direktur Unit. | Menu Tindak Lanjut |
| A6 | Verifikator dipilih saat membuat tindak lanjut, wajib bukan PIC. | Form tindak lanjut |
| A7 | ~~Peserta, pimpinan, notulis hanya dari unit yang sama dengan rapat.~~ **Demo saat ini tidak membatasi:** PRD §7 tidak mendefinisikan batasan unit bagi peserta, pimpinan, atau notulis; syarat yang diterapkan demo hanya pengguna aktif. Apakah batasan unit harus ada TETAP TERBUKA (PD-10); demo belum memutuskannya. | Form Buat Rapat |
| A8 | Rapat tidak boleh dimiliki "Grup" langsung (harus unit/departemen/divisi). | Form Buat Rapat |
| A9 | Rapat dapat **"Sampai Selesai"** (tanpa jam selesai). Ini hanya ada di demo. | Jadwal rapat |
| A10 | Pembuat rapat tidak otomatis menjadi peserta/terlibat. | — |
| A11 | Status kehadiran: Belum konfirmasi, Hadir, Online, Terlambat, Izin, Sakit, Tidak hadir. | Manajemen Peserta |
| A12 | Nomor rapat: `YP/<unit>/<departemen atau UMUM>/<urut>/<bulan romawi>/<tahun>`, urutan per unit per tahun. | Detail rapat |
| A16 | **Super Admin hanya melihat menu administrasi**; menu/halaman alur kerja disembunyikan kecuali ia diberi izin akses pada suatu rapat. | Sidebar Super Admin |
| A13 | Hanya Super Admin mengelola organisasi, pengguna, dan membaca log; tidak ada administrator unit dan tidak ada peran *auditor*. | Menu Administrasi |
| A14 | Notifikasi hanya di dalam aplikasi (tanpa email). Pengingat batas waktu muncul ≤ 3 hari sebelum jatuh tempo. | Notifikasi |
| A15 | Peran "Pimpinan Rapat" berlaku per rapat (bukan jabatan global). | Akun Pimpinan |

## 3. Pertanyaan keputusan terbuka (PRD §20.2 dan tambahan)

| # | Pertanyaan untuk Bapak Nurwan | Mengapa penting |
|---|---|---|
| 1 | Apakah CEO hanya melihat dasbor lintas unit, atau juga isi rapat? Bagaimana pengecualian rapat Rahasia? | Menentukan akses data di semua modul |
| 2 | Siapa menyetujui notulen: (a) Notulis → Pimpinan Rapat, atau (b) bertingkat Kepala Departemen → Manager → Direktur/CEO? Bagaimana bila penyetuju berhalangan? | Alur dan notifikasi persetujuan |
| 3 | Apakah tiga klasifikasi (Umum/Internal/Rahasia) cukup? | Perubahan nanti mahal |
| 4 | Format dan urutan nomor rapat sudah sesuai? Apakah nomor rapat batal dipakai ulang? | Identitas dokumen |
| 5 | Daftar status kehadiran final? "Online" status atau cara hadir? | Laporan kehadiran |
| 6 | Setelah PIC selesai, siapa memverifikasi (pemberi tugas, pimpinan rapat, atau penilai khusus)? | Penutupan tugas |
| 7 | Berapa lama notulen, lampiran, dan log disimpan? | Kewajiban pencatatan |
| 8 | Notifikasi cukup di aplikasi, atau perlu email sejak awal? | Biaya dan domain |
| 9 | Domain/subdomain resmi? | Tautan undangan, email |
| 10 | Hosting produksi (termasuk kelayakan paket gratis untuk organisasi)? | Biaya dan keandalan |
| 11 | Siapa saja yang berwenang **membuat rapat**? Apakah Notulis atau Sekretaris perlu? | Lihat A1 |
| 12 | Apakah perlu **rapat lintas unit**/rapat tingkat grup? | Lihat A7, A8 |
| 13 | Apakah perlu administrator unit/departemen (pendelegasian) dan peran auditor? | Lihat A13 |
| 14 | Keputusan rapat perlu **pemilik, kategori, tenggat, dan status** sendiri? | Saat ini hanya turunan dari tindak lanjut |
| 15 | Perlu template notulen berbeda per jenis rapat? Mohon contoh template nyata. | Fitur belum ada |
| 16 | Siapa yang boleh memberi izin akses khusus pada rapat Rahasia? | Lihat A4 |
| 17 | Perlu dasbor khusus CEO (lintas unit) dan grafik tren? | Belum ada |
| 18 | Apakah "Sampai Selesai" (tanpa jam selesai) memang dibutuhkan? | Perlu perubahan basis data |
| 19 | Apakah **Super Admin** hanya mengelola administrasi (organisasi, pengguna, peran, audit), atau juga perlu **akses baca** ke alur kerja rapat (rapat, notulen, tindak lanjut, laporan)? | Saat ini Super Admin hanya melihat menu administrasi; menu alur kerja baru muncul bila ia diberi izin akses pada rapat tertentu. Mengubahnya = keputusan akses data (lihat butir 1) |

## 4. Hal yang belum ada dan akan dijelaskan saat presentasi
Template notulen per jenis rapat · atribut keputusan (pemilik/status) · halaman pengelolaan jenis rapat dan pengaturan sistem · lampiran berkas · moderator dan struktur atasan · email · dasbor CEO khusus.

## 5. Cara membaca demo
Data bersifat fiktif dan tersimpan di browser masing-masing; perubahan Bapak tidak mengubah data siapa pun. Tombol *Kontrol Mode Demo* di detail rapat (mulai/selesaikan rapat, izin akses) adalah aksi bisnis yang sebenarnya, hanya diberi label demo untuk keperluan simulasi.
