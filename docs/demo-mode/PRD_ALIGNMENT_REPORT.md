# Laporan Penyelarasan Alur Demo dengan PRD

Sumber utama: `PRD_YP-MMS_Yuk_Peduli_Grup_v1.0.docx` (v1.0, 5 November 2026, status "Draft kebutuhan produk"). Berkas PRD tidak ada di repositori; teksnya dibaca dari salinan di mesin pengembang. Semua rujukan "PRD §n" menunjuk bagian dokumen itu.

Prinsip: PRD mendefinisikan kebutuhan; Mode Demo adalah simulasi alur bisnis yang diselaraskan dengan PRD. Perilaku demo yang tidak tertulis di PRD **bukan** persyaratan, dan ditandai sebagai asumsi demo. Produksi adalah implementasi terpisah (lihat `docs/production/`). Demo tetap mandiri: Zustand, LocalStorage, rute `/demo/*`, tanpa Supabase.

## 1. Ringkasan perubahan

| # | PRD | Alur sebelumnya | Alur selaras PRD | Status |
|---|---|---|---|---|
| A1 | §10 aturan 6; §7 urutan; §17 fase | Persetujuan notulen **ditahan** sampai setiap keputusan "perlu tindak lanjut" punya tugas (`missing_action`) | Persetujuan tidak ditahan. Keputusan yang belum punya tindak lanjut **ditandai** (hasil perintah, ringkasan audit, banner daftar Keputusan, pemberitahuan saat menyetujui) | Dilakukan |
| A2 | §8.2 Deadline; §14.3 Overdue dan On-time | Tenggat hanya tanggal | Tenggat = tanggal **dan jam** (WIB). Terlambat dan tepat waktu dihitung sampai jam | Dilakukan |
| A3 | §8.2 Status | Lima status | Tetap lima status. Tidak ada "perlu perbaikan" | Terverifikasi, tes ditambah |
| A4 | §7 Verifikasi | Perbaikan mengembalikan ke Berjalan | Tetap; perbaikan adalah aksi, bukan status | Terverifikasi, tes ditambah |
| A5 | §19 | Perubahan penugasan tidak berjejak | Riwayat penugasan disimulasikan (mulai, berakhir, pelaku) dan ditampilkan di halaman Pengguna | Dilakukan (simulasi) |
| A6 | §5 Staff; §7 Penyusunan notulen | Hanya pengelola atau peserta (barisnya sendiri) mengisi kehadiran; notulis tidak bisa | Peserta mengisi kehadirannya; **notulis melengkapi daftar hadir** semua peserta tanpa menambah atau menghapus orang | Dilakukan |
| A7 | §8.1 | Tidak ada moderator | Moderator **opsional** per rapat; otomatis menjadi peserta | Dilakukan |
| A8 | FR-008 (Must); §8.1 | Keputusan: rumusan, dasar, perlu tindak lanjut | Ditambah **kategori** (teks bebas) dan **penanggung jawab keputusan**. Status keputusan tetap turunan dari tindak lanjut | Dilakukan |
| A9 | §10 aturan 7 | PIC dan deadline selalu wajib | Tersedia **catatan tanpa penugasan** (tanpa PIC, tenggat, status, verifikator); bukan tindak lanjut dan tidak dihitung | Dilakukan |
| A10 | §7 "pengguna berwenang… peserta, pimpinan, notulis" | Pimpinan, notulis, peserta, pemilik agenda **wajib** dari unit rapat (asumsi demo A7) | Tidak dibatasi unit. Syaratnya hanya pengguna aktif. Pilihan orang dikelompokkan, unit rapat tampil lebih dulu | Dilakukan |
| A11 | §10 aturan 3 | Notulis hanya bisa diubah saat rapat Dijadwalkan | Pengelola dapat menetapkan atau mengganti notulis **kapan pun** rapat belum dibatalkan | Dilakukan |

## 2. Perubahan teknis per alur

### A1. Persetujuan tidak ditahan
- **Sebelum:** [minutes.ts](../../src/domain/commands/minutes.ts) `reviewMinute` menolak `approve` dengan `missing_action`.
- **Sesudah:** gerbang dihapus. Fungsi baru `decisionsAwaitingFollowUp(db, meetingId)` mengembalikan keputusan `needsAction` tanpa tindak lanjut aktif. Tugas dibatalkan tidak dihitung; catatan tanpa penugasan tidak dihitung (keputusan PD-3). Hasil `reviewMinute` memuat `awaitingFollowUp`, ringkasan audit menyebutnya, editor menampilkan pemberitahuan, daftar Keputusan menampilkan banner (tanpa kata "wajib sebelum disetujui").
- **Mengapa:** PRD §10 hanya menyatakan keputusan yang memerlukan aksi wajib punya minimal satu action item. PRD §7 menempatkan "Review dan persetujuan" **sebelum** "Penetapan tindak lanjut", dan PRD §17 menempatkan alur persetujuan di Phase 4, setelah keputusan dan tindak lanjut di Phase 3. Catatan lama (`BUSINESS_DECISIONS_FOR_MR_NURWAN.md` §1) menulis "sebelum notulen disetujui (PRD §10)"; kutipan itu tidak sesuai PRD dan sudah dikoreksi di sana.
- **Belum diputuskan:** kapan aturan ditegakkan (PD-1): menahan persetujuan, dipantau setelah persetujuan, atau saat penutupan siklus.

### A2. Tenggat tanggal dan jam
- Tipe: `ActionRec.deadlineTime?: string` ("HH:mm", WIB); `completedAt` kini ISO (data lama tanggal saja tetap valid).
- Fungsi murni baru di [deadline.ts](../../src/lib/deadline.ts): `deadlineMoment`, `completionMoment`, `isValidClockTime`. Data lama tanpa jam dianggap berakhir **23:59** (sama dengan perilaku tanggal-saja sebelumnya), sehingga data demo yang tersimpan tidak perlu direset.
- `createAction` mewajibkan tanggal dan jam; `reassignAction` menganggap perubahan jam saja sebagai perubahan batas waktu (alasan tetap wajib).
- Jam simulasi: [clock.ts](../../src/lib/demo/clock.ts) kini juga menyimpan momen simulasi lengkap, yang dipasang layout demo dari jam data (tanggal acuan 09:00 + 1 menit per peristiwa).
- Terlambat: `isOverdue` membandingkan tenggat berjam dengan momen sekarang. Notifikasi "terlambat" mengikuti hal yang sama. On-time (`completedOnTime`, `onTimeRate`, laporan) dibandingkan sampai jam.
- UI: formulir tindak lanjut (tanggal + jam), ubah penugasan (tanggal + jam), tampilan detail, daftar, dasbor.
- **Penyederhanaan demo yang dipertahankan dan bukan aturan PRD:** tenggat yang sudah lewat ditolak saat membuat atau mengubah (keputusan terbuka N15). Pencatatan tugas yang baru dimasukkan setelah tenggatnya adalah kemampuan yang harus dimiliki produksi bila kebijakan mengizinkan.
- **Keputusan baru:** momen mana yang menandai "selesai" untuk tepat waktu: saat PIC mengajukan atau saat verifikator menyetujui (PD-15). Demo memakai saat diverifikasi.

### A5. Riwayat penugasan (simulasi)
- `DemoDb.assignmentHistory?` (opsional). `setUserAssignments` mencatat baris awal untuk data sebelum riwayat (`changedBy: null`), mengakhiri penugasan yang dilepas, dan mencatat yang baru dengan pelakunya. Himpunan penugasan yang tidak berubah tidak menulis riwayat maupun audit.
- Halaman Pengguna demo menampilkan "Riwayat penugasan".
- Ini simulasi. Produksi membutuhkan riwayat yang tahan lama dan dapat dikueri (PD-2).

### A6. Kehadiran
- `saveRoster`: pengelola (semua), notulis rapat itu (kehadiran semua peserta, tanpa menambah atau menghapus), peserta (barisnya sendiri). Pimpinan yang bukan pengelola tetap hanya barisnya sendiri.
- UI daftar peserta: `RosterAccess.canFillAttendance`.
- **Belum diputuskan:** siapa "pengguna berwenang" lain, dan jendela waktu pencatatan (N4, PD-6).

### A7 dan A11. Moderator dan notulis kemudian
- `MeetingRec.moderatorId?`, `MeetingInput.moderatorId?`; moderator harus pengguna aktif dan menjadi peserta. Perubahan moderator masuk perubahan audit.
- `assignNotetaker(db, actor, meetingId, notetakerId)`: hanya pengelola, rapat belum dibatalkan, pengguna aktif, ada perubahan. Notulis baru otomatis peserta. Tersedia di panel "Kontrol Mode Demo".

### A8. Atribut keputusan
- `DecisionRec.category?` (maksimal 60 karakter, teks bebas karena PRD tidak menetapkan kosakata, PD-5) dan `ownerId?` (pengguna aktif). Tersimpan di isi notulen dan di snapshot versi.
- Status keputusan: tetap status turunan yang sudah ada ("Tanpa tindak lanjut", "Belum ada tindak lanjut", "Dalam tindak lanjut", "Selesai"), yang sesuai PRD §8.1 "status tindak lanjut". Apakah PRD menghendaki status keputusan tersendiri belum jelas (PD-5).

### A9. Catatan tanpa penugasan
- `ActionNoteRec` dan `addActionNote`: pihak yang boleh membuat tindak lanjut dari rapat itu. Sengaja **bukan** `ActionRec` agar tidak menyentuh logika PIC, tenggat, status, dan metrik. Dibuat dan dilihat di panel demo rapat.

### A10. Tanpa batas unit
- `checkUnitScope` dihapus dari `createMeeting` dan `updateMeeting`. Kode galat `outside_unit` tidak ada lagi. Formulir memakai `groupAllPeopleByOrg`: unit rapat lebih dulu, lalu unit lain, lalu "Di luar unit" (mis. pimpinan grup). Pembantu lama `eligiblePeople` dan `reconcileSelection` tetap ada di `src/domain/org-selection.ts` tetapi **hanya dipakai tes** (`tests/unit/meeting-schedule-and-org.test.ts`, `tests/unit/demo-seed-integrity.test.ts`); tidak ada kode aplikasi (formulir, daftar pengguna, produksi) yang memanggilnya. Diverifikasi dengan pencarian `src/` pada 2 Des 2026.
- Pilihan orang tidak lagi dibuang saat unit diganti.

## 3. Yang diperiksa dan tidak diubah

- Lima status tindak lanjut dan perbaikan melalui Berjalan (A3, A4): sudah sesuai; tes ditambahkan agar tidak bergeser.
- Notifikasi perubahan jadwal: PRD §16.1 menyebutnya; demo mengirimnya sebagai jenis "pengingat" dengan pesan perubahan jadwal (`updateMeeting`). Jenis tersendiri tidak ada. Koreksi atas audit sebelumnya yang menyebutnya tidak ada.

## 4. Belum diselaraskan (di luar permintaan atau menunggu keputusan)

| PRD | Kesenjangan demo | Alasan belum |
|---|---|---|
| §4.1, §17 Phase 2, FR-007 | Lampiran notulen/rapat | LocalStorage tidak menyimpan berkas; hanya tautan atau catatan sebagai bukti tindak lanjut. Keputusan N6/PD-14 |
| FR-004 | Filter departemen di kalender | Perubahan kecil; belum dikerjakan |
| FR-012 | Filter peserta di arsip | Belum dikerjakan |
| FR-019 | Template notulen per jenis | Perlu contoh template nyata (derived #15) |
| §10 aturan 9 | "Selesai" sesuai kebijakan unit | Kebijakan per unit belum ada (PD-4) |
| §10 aturan 12 | Soft delete dan hapus permanen oleh admin | Tidak ada perintah hapus (PD-8) |
| FR-002 | Struktur atasan, Tim/Komite | Makna belum jelas (PD-9) |
| §14.1 | Dasbor CEO khusus dan tren | Perlu keputusan PRD §20.2 #1 dan derived #17 |
| §15.3 | Audit: `entity_id` sudah ada di demo; metadata sumber dan alasan terstruktur belum | Fokus produksi (PD-11) |

## 5. Verifikasi

- Tes baru: [demo-prd-alignment.test.ts](../../tests/unit/demo-prd-alignment.test.ts), 25 tes (termasuk kasus negatif dan pemeriksaan bahwa kode yang diubah tidak mengimpor Supabase).
- Tes lama yang disesuaikan karena aturan memang berubah: gerbang persetujuan (kini ditandai), batasan unit (kini tidak ada), `completedAt` (kini ISO), `createAction` (butuh jam).
- Hasil akhir: `tsc` bersih, `eslint` bersih, 369 tes lulus (28 berkas), `next build` berhasil untuk demo hidup, demo mati, dan demo hidup dengan variabel Supabase kosong.
- **Belum diuji:** antarmuka di browser sungguhan (tidak ada tes UI otomatis; tes yang ada pada tingkat domain). Lihat `manual-test-matrix.md` untuk uji manual yang direncanakan.
