# Daftar Keputusan yang Belum Diselesaikan

PRD YP-MMS v1.0 masih draft. **Tidak satu pun keputusan di bawah disetujui manajemen.** Dokumen ini memisahkan keputusan dari PRD asli dan keputusan turunan, supaya asumsi tidak tampak sebagai persyaratan.

Status yang dipakai: **Belum diputuskan**, **Menunggu Pak Nurwan**, **Menunggu pemilik proyek**. Kolom "Menghambat" menunjukkan bagian yang tidak boleh dikunci sebelum keputusan dibuat.

## Sudah diputuskan oleh pemilik proyek (tercatat di percakapan)

| Keputusan | Dampak |
|---|---|
| Pilot Desember 2026 memakai database Supabase nyata dengan transaksi rapat nyata | Produksi dibangun bertahap per modul |
| Demo Mode (Zustand, LocalStorage, `/demo/*`) permanen dan mandiri | Tidak dihapus, tidak bergantung pada Supabase, tidak menulis ke produksi |
| Produksi tidak memakai data dummy sebagai data nyata | Modul yang belum terhubung menampilkan "Belum tersedia" |
| PRD asli adalah sumber kebenaran; demo adalah referensi alur bisnis yang diselaraskan | Demo diselaraskan (lihat `docs/demo-mode/PRD_ALIGNMENT_REPORT.md`) |

Keputusan bisnis dari Pak Nurwan yang tercatat di repositori: **tidak ada** (belum terverifikasi bila ada di luar repositori).

## A. Keputusan terbuka di PRD §20.2 (asli, semuanya belum diputuskan)

| No. PRD | Keputusan | Opsi dalam PRD | Status | Menghambat | Perilaku demo saat ini (asumsi, bukan keputusan) |
|---|---|---|---|---|---|
| 1 | Kebijakan akses CEO | Dashboard lintas unit saja, atau juga isi rapat; pengecualian rapat rahasia | Menunggu Pak Nurwan | Kebijakan akses rapat, dasbor CEO, laporan | *Terjawab 2026-12-15:* CEO melihat semua rapat termasuk Rahasia (migrasi 20270209000000); Super Admin tidak otomatis melihat Rahasia. |
| 2 | Alur persetujuan | Notulis → pimpinan rapat; atau Notulis → Kepala Departemen → Manager → Direktur/CEO | Menunggu Pak Nurwan | Persetujuan notulen, notifikasi, delegasi | Satu langkah oleh pimpinan rapat |
| 3 | Klasifikasi rapat | Apakah tiga tingkat memadai | Menunggu Pak Nurwan | Enum klasifikasi, aturan akses | Tiga tingkat |
| 4 | Format nomor rapat | Contoh `YP/LAZ/PRG/001/XI/2026` | Menunggu Pak Nurwan | Pembuatan nomor | Mengikuti contoh PRD, urut per unit per tahun |
| 5 | Status kehadiran | Hadir, izin, sakit, tidak hadir, terlambat, online | Menunggu Pak Nurwan | Kehadiran, laporan kehadiran | Tujuh status (termasuk "Belum konfirmasi") |
| 6 | Verifikasi action item | PIC menandai selesai; siapa yang memverifikasi | Menunggu Pak Nurwan | Penutupan tugas | Verifikator dipilih saat membuat tugas, bukan PIC |
| 7 | Retensi arsip | Berapa lama notulen, lampiran, audit disimpan | Menunggu Pak Nurwan | Kebijakan hapus dan arsip, penyimpanan | Tidak ada penghapusan |
| 8 | Notifikasi | In-app saja pada MVP atau email sejak awal | Menunggu Pak Nurwan | Notifikasi, domain, kuota email | Dalam aplikasi saja |
| 9 | Domain | Domain atau subdomain resmi | Menunggu Pak Nurwan / pemilik proyek | Tautan undangan dan reset, penerapan | — |
| 10 | Hosting produksi | Provider yang sesuai untuk organisasi | Menunggu pemilik proyek | Penerapan, backup | — |

## B. Keputusan turunan dari asumsi demo (BUKAN keputusan PRD)

Nomor lama dari `docs/audit/BUSINESS_DECISIONS_FOR_MR_NURWAN.md`.

| # | Pertanyaan | Catatan terhadap PRD |
|---|---|---|
| 11 | Siapa yang boleh membuat rapat | PRD §7 hanya menyebut "pengguna berwenang". Demo: direktur unit, manager, kepala divisi |
| 12 | Rapat lintas unit atau tingkat grup | PRD tidak membatasi |
| 13 | Administrator unit dan peran auditor | PRD §13 menyebut "Admin/auditor berwenang" tanpa mendefinisikan auditor |
| 14 | Kosakata atribut keputusan | **Atribut itu sendiri adalah persyaratan Must PRD (FR-008, §8.1)**; yang terbuka hanya kosakatanya (lihat PD-5) |
| 15 | Template notulen per jenis | PRD FR-019 (Should) |
| 16 | Siapa memberi izin akses Rahasia | PRD FR-017 menyebut izin per rapat tanpa pemberi |
| 17 | Dasbor CEO dan tren | PRD §14.1 mendefinisikan isinya; terbuka apakah dan kapan |
| 18 | "Sampai Selesai" (tanpa jam akhir) | Hanya di demo; PRD §8.1 memuat waktu mulai/selesai |
| 19 | Akses baca Super Admin ke alur kerja | PRD §5: akses isi rapat mengikuti kebijakan dan penugasan khusus |

## C. Keputusan turunan dari spesifikasi produksi (N1–N18)

| # | Pertanyaan | Status | Catatan |
|---|---|---|---|
| N1 | Peserta eksternal (tamu) | Menunggu Pak Nurwan dan pemilik proyek | PRD §20.1 mengasumsikan akun individual; PRD diam soal tamu |
| N2 | Siapa melihat notulen yang belum disetujui | Belum diputuskan | — |
| N3 | Versi mana resmi saat amandemen | Belum diputuskan | PRD §10 r5 hanya menyatakan read-only dan amandemen berversi |
| N4 | Pencatat kehadiran dan jendela waktu | **Sebagian dijawab PRD** (peserta mengisi, notulis melengkapi, §5 dan §7); jendela waktu belum | — |
| N5 | Siapa dan kapan memulai atau menutup rapat | Belum diputuskan | PRD tidak mendefinisikan status rapat |
| N6 | Bukti dan lampiran: jenis, ukuran, retensi, pemindaian | Belum diputuskan | Berkas: PRD Phase 2 |
| N7 | Jadwal pengingat dan zona waktu | Belum diputuskan | PRD §10: Asia/Jakarta |
| N8 | Penggantian saat pengguna dinonaktifkan | Belum diputuskan | — |
| N9 | Judul rapat Rahasia di audit dan notifikasi | Belum diputuskan | Usulan teknis: samarkan |
| N10 | Pembaca catatan ketidakhadiran | Belum diputuskan | — |
| N11 | Data tamu dan retensinya | Belum diputuskan | — |
| N12 | Notulis boleh sama dengan pimpinan | Belum diputuskan | — |
| N13 | Rapat berulang | Belum diputuskan | Tidak ada di PRD maupun demo |
| N14 | Cakupan pilot | Menunggu pemilik proyek dan Pak Nurwan | — |
| N15 | Kebijakan tenggat lampau | Belum diputuskan | PRD tidak melarang; demo menolak (penyederhanaan) |
| N16 | Membuka kembali tugas yang selesai | Belum diputuskan | Usulan status "perlu perbaikan" **ditarik** (PRD §8.2 lima status) |
| N17 | Mengubah PIC saat Menunggu verifikasi; membatalkan tugas terakhir suatu keputusan | Belum diputuskan | — |
| N18 | Kumpulan calon peserta (subtree, unit penuh, termasuk atasan) | Belum diputuskan | **Premis "harus dari unit yang sama" tidak ada di PRD** (lihat PD-10); implementasi demo saat ini tidak membatasi menurut unit (bukan keputusan; PD-10 tetap terbuka) |

## D. Keputusan baru dari tinjauan PRD (PD-1 sampai PD-15)

| ID | Pertanyaan | Dasar PRD | Status | Menghambat | Perilaku demo saat ini |
|---|---|---|---|---|---|
| PD-1 | Kapan aturan "keputusan yang memerlukan aksi wajib punya ≥1 action item" ditegakkan: menahan persetujuan, dipantau setelah persetujuan, atau saat penutupan siklus | §10 r6; §7; §17; KPI §3.3 | Belum diputuskan | Persetujuan notulen (gerbang atau tidak) | Ditandai, tidak menahan persetujuan |
| PD-2 | Bentuk riwayat penugasan (tabel terpisah atau soft-end) | §19 | Belum diputuskan | Skema penugasan | Simulasi riwayat |
| PD-3 | Perlakuan catatan tanpa penugasan; apakah memenuhi aturan keputusan wajib bertindak lanjut | §10 r7 | Belum diputuskan | Skema tugas | Catatan terpisah; tidak dihitung |
| PD-4 | Kebijakan "Selesai perlu catatan atau bukti" per unit | §10 r9 | Belum diputuskan | Validasi penutupan tugas | Catatan atau bukti wajib global |
| PD-5 | Kosakata kategori keputusan; apakah status keputusan tersendiri | FR-008; §8.1; §14.3 | Belum diputuskan | Skema keputusan | Kategori teks bebas; status turunan dari tindak lanjut |
| PD-6 | Siapa "pengguna berwenang" yang boleh mengedit draf, mengisi daftar hadir, menetapkan notulis | §10 r3, r4; §7 | Belum diputuskan | Otorisasi notulen dan peserta | Draf: notulis; kehadiran: pengelola, notulis, peserta (barisnya); notulis kemudian: pengelola |
| PD-7 | Moderator: internal saja? Wajib atau opsional | §8.1 | Belum diputuskan (opsional menurut PRD) | Skema rapat | Opsional, pengguna aktif |
| PD-8 | Kebijakan hapus permanen oleh admin | §10 r12 | Belum diputuskan | Fungsi admin | Tidak ada perintah hapus |
| PD-9 | Makna "struktur atasan" dan "Tim/Komite" | FR-002; §6 | Belum diputuskan | Master organisasi | Tidak ada |
| PD-10 | Apakah ada batasan unit bagi peserta, pimpinan, notulis | §7 | Belum diputuskan | Validasi rapat, `assignable_people` | Implementasi demo saat ini tidak membatasi peserta menurut unit organisasi; PRD tidak mendefinisikan batasan ini secara eksplisit. **Apakah batasan unit harus ada tetap terbuka (PD-10).** |
| PD-11 | Kolom tambahan audit wajib | §15.3 | Belum diputuskan | Skema audit | `objectId` ada; metadata sumber dan alasan terstruktur belum |
| PD-12 | Pasang Zod, React Hook Form, Recharts, atau catat deviasi | §11 | Belum diputuskan | Validasi dan grafik | Belum terpasang |
| PD-13 | Definisi cohort completion rate | §14.3 | Belum diputuskan | Dasbor dan laporan | Selesai ÷ semua tidak dibatalkan |
| PD-14 | Menunda lampiran dari pilot menyimpang dari PRD Phase 2 | §17 | Menunggu pemilik proyek | Cakupan pilot | Hanya tautan atau catatan |
| PD-15 | Momen mana yang menandai "selesai" untuk tepat waktu: PIC mengajukan atau verifikator menyetujui | §14.3 | Belum diputuskan | Metrik tepat waktu | Saat diverifikasi |

## E. Perilaku demo yang bergantung pada keputusan (tidak boleh dibawa sebagai aturan)

| Perilaku demo | Keputusan terkait |
|---|---|
| Tenggat yang sudah lewat ditolak saat membuat atau mengubah | N15 |
| Persetujuan satu langkah oleh pimpinan rapat | PRD §20.2 #2 |
| Kategori keputusan teks bebas | PD-5 |
| Catatan tanpa penugasan tidak dihitung sebagai tindak lanjut | PD-3 |
| Selesai dihitung pada saat diverifikasi | PD-15 |
| Notulis boleh mengisi kehadiran semua peserta tetapi tidak menambah atau menghapus | PD-6 (dasar §7 jelas; batas tepat tidak) |
| Pembuat rapat Rahasia otomatis mendapat akses | derived D10 |
| Tugas tanpa rapat terlihat oleh CEO dan direktur unit | PRD §20.2 #1 |

## F. Ketergantungan modul

| Bagian produksi | Tidak boleh dikunci sebelum |
|---|---|
| Nomor rapat | PRD §20.2 #4 |
| Persetujuan notulen (alur, gerbang, delegasi) | PRD §20.2 #2; PD-1; N3; N12 |
| Kehadiran | PRD §20.2 #5; N4 (jendela); N10 |
| Skema peserta (tamu) dan Migrasi 8 | N1; N10; derived #18 |
| Tugas: verifikator, tenggat lampau, penutupan | PRD §20.2 #6; N15; N16; N17; PD-4; PD-15 |
| Riwayat penugasan | PD-2 |
| Notifikasi | PRD §20.2 #8; N7; N9 |
| Hapus dan retensi | PRD §20.2 #7; PD-8 |
| Penerapan pilot | PRD §20.2 #9, #10; N14; PD-14 |

## G. Keputusan keamanan dan pemantauan (SM-1 sampai SM-8, ditambahkan 2 Desember 2026)

Turunan dari simulasi keamanan Mode Demo. Belum diputuskan; tidak ada yang diselesaikan diam-diam.

| ID | Keputusan | Pilihan awal | Dampak bila tidak diputuskan |
|---|---|---|---|
| SM-1 | Apakah pgaudit dipasang dan kelas log apa yang dicatat | Ya/tidak; ruang lingkup | Tidak ada jejak tingkat basis data untuk baca/tulis |
| SM-2 | Penyimpanan log independen (log drain/SIEM) dan penyedia | Kelola sendiri / layanan | Titik buta (hasil E) tetap ada |
| SM-3 | Saluran peringatan dan penerima (Super Admin, IT, DBA) | Email/chat/pager | Deteksi tidak berujung pada tindakan |
| SM-4 | Pemilik respons insiden dan SLA | Internal / pihak ketiga | Eskalasi DBA/IT-Security tidak punya penerima |
| SM-5 | Retensi log keamanan | Mis. 90 hari / 1 tahun | Bukti hilang sebelum diperlukan |
| SM-6 | Apakah kegagalan penulisan audit membatalkan semua aksi sensitif | Hanya admin (sekarang) / semua | Aksi tanpa jejak dapat lolos |
| SM-7 | Perlindungan kata sandi bocor Supabase Auth diaktifkan | Ya/tidak (dampak paket) | Risiko kredensial bocor (SEC-04) |
| SM-8 | Pemindaian dependensi otomatis (mis. Dependabot) | Ya/tidak | Rantai pasok (SEC-30) tanpa pemeriksaan |

| ID | Keputusan (notifikasi keamanan) | Pilihan awal | Dampak bila tidak diputuskan |
|---|---|---|---|
| SM-9 | Ambang keparahan notifikasi dan penerima tambahan (IT/keamanan, DBA) | Tinggi+kritis, hasil bermasalah, kampanye; hanya Super Admin vs. daftar penerima | Terlalu banyak atau terlalu sedikit peringatan; penerima tidak lengkap |
| SM-10 | Jam respons dan eskalasi bila notifikasi tidak dibaca/diakui | Mis. eskalasi setelah N menit | Peringatan yang tidak dibaca tidak berujung tindakan |

Rujukan: `SECURITY_NOTIFICATION_ARCHITECTURE.md`.

## H. Keputusan dari implementasi modul produksi 1 (rapat, jalur tulis)

Lihat `MEETING_WRITE_MODULE.md`. Tidak ada yang diselesaikan diam-diam; perilaku interim berikut tertanam di migrasi 9 yang BELUM diterapkan dan mudah diubah.

| ID | Keputusan | Perilaku interim di migrasi 9 | Dampak bila berbeda |
|---|---|---|---|
| MW-1 | Peran yang boleh membuat/mengelola rapat (derived #11) | direktur_unit, manager, kepala_divisi dalam cakupan node | Ubah `can_create_meeting_at` dan `can_manage_meeting` |
| MW-2 | Izin akses otomatis bagi pembuat rapat Rahasia (derived #16) | Tidak ada; pembuat wajib terlibat | Tambah pemberian izin pada `meeting_create` (dan penyamaran judul pada trigger audit akses) |
| MW-3 | Jendela waktu pengisian kehadiran (N4) dan catatan ketidakhadiran | Tanpa jendela; tanpa catatan | Tambah pemeriksaan waktu; desain privasi kolom catatan |
| MW-4 | Penerapan migrasi 8 dan 9: ke staging dahulu; waktu dan pelaksana | Belum diterapkan | Produksi tetap tanpa tabel rapat |

| ID | Keputusan (direktori dan lingkungan) | Perilaku interim | Dampak |
|---|---|---|---|
| MW-5 | Siapa yang boleh melihat daftar semua pengguna aktif (`assignable_people`) dan apakah dibatasi unit (PD-10) | Peran pengelola rapat; tanpa batas unit; hanya id/nama/jabatan | Privasi daftar pengguna; ubah satu fungsi |
| MW-6 | Basis data akhir dan hosting | Supabase hanya pratinjau sementara; keputusan hosting belum ada | Penggantian `auth.uid()`, penyedia identitas, dan peran basis data (lihat `PORTABILITY_AND_SUPABASE_DEPENDENCIES.md`) |
