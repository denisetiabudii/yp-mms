# Matriks Penerimaan Demo dan Produksi

Tujuan: membandingkan demo dan produksi pada **hasil bisnis**, bukan pada kesamaan layar, struktur data, atau langkah internal. Skenario yang sama dapat memakai operasi berbeda: demo menjalankan perintah domain murni di klien; produksi menjalankan fungsi database, Server Action, dan RLS.

- **Bukti demo** menunjuk tes otomatis yang ada (`tests/unit/...`). Tes itu berjalan pada tingkat domain; **antarmuka belum diuji di peramban sungguhan.**
- **Produksi** adalah rencana, belum diimplementasikan. Kolom kriteria menjadi dasar tes [PG] (PGlite) dan [REAL] (Supabase staging).
- Rujukan PRD memakai nomor bagian PRD v1.0.
- Skenario yang bergantung pada keputusan terbuka ditandai.

| # | Skenario bisnis bersama | Hasil bisnis yang diharapkan | Implementasi demo (bukti) | Implementasi produksi (rencana) | Kriteria uji |
|---|---|---|---|---|---|
| S1 | Pengelola membuat dan menjadwalkan rapat | Rapat tersimpan dengan judul, unit, tanggal, pimpinan, ≥1 agenda, nomor unik; peserta diberi tahu; non-pengelola ditolak (PRD §10 r1–r2, FR-005) | `createMeeting` (`tests/unit/demo-domain.test.ts` "full lifecycle"; `tests/unit/meeting-schedule-and-org.test.ts`) | `meeting_create` atomik, nomor dari pencacah di database | Pembuat sah berhasil; peran salah ditolak; field wajib kosong ditolak; dua pembuatan paralel menghasilkan nomor berbeda [REAL] |
| S2 | Peserta dan pimpinan dari unit lain | Pimpinan, notulis, moderator, peserta tidak dibatasi unit; hanya pengguna aktif (PRD §7) | `demo-prd-alignment.test.ts` "does NOT restrict…"; "still requires active users" | Validasi pengguna aktif di fungsi; tanpa batas unit (kumpulan calon pemilih menunggu N18) | Orang dari unit lain diterima; nonaktif ditolak |
| S3 | Kehadiran | Peserta mengisi kehadirannya; notulis melengkapi daftar hadir; hanya pengelola menambah atau menghapus peserta (PRD §5, §7, FR-006) | `demo-prd-alignment.test.ts` "PRD 5 dan 7" (3 tes) | `meeting_rsvp` (peserta), `meeting_record_attendance` (notulis dan pengelola) | Notulis mengisi semua; tidak bisa menambah atau menghapus; peserta tak bisa mengubah baris orang lain; status tak dikenal ditolak |
| S4 | Notulis ditetapkan kemudian | Pengelola dapat menetapkan atau mengganti notulis, termasuk setelah rapat dimulai (PRD §10 r3) | `demo-prd-alignment.test.ts` "PRD 10 aturan 3" (2 tes) | `meeting_assign_notetaker` | Setelah mulai: berhasil oleh pengelola; staf dan pimpinan non-pengelola ditolak; rapat batal ditolak; notulis baru menjadi peserta |
| S5 | Moderator opsional | Rapat boleh tanpa moderator; bila ada, pengguna aktif dan tercatat (PRD §8.1) | `demo-prd-alignment.test.ts` "PRD 8.1: moderator opsional" (2 tes) | Kolom `moderator_id` nullable | Tanpa moderator berhasil; moderator tak dikenal ditolak; perubahan tercatat di audit |
| S6 | Notulen draf dan diajukan | Notulis menyimpan draf dan mengirim; hanya notulis rapat itu; versi baru per pengajuan (PRD FR-007, §7) | `demo-domain.test.ts` "full lifecycle" | `minute_save_draft`, `minute_submit` | Non-notulis ditolak; notulen tak lengkap ditolak; versi tak-berubah tersimpan |
| S7 | Keputusan dengan atribut | Keputusan memuat kategori dan penanggung jawab; atribut ikut ke versi (PRD FR-008, §8.1) | `demo-prd-alignment.test.ts` "kategori dan penanggung jawab" (2 tes) | `meeting_decisions` (kategori, `owner_id`) | Pemilik nonaktif atau tak dikenal ditolak; kategori > 60 karakter ditolak; keduanya opsional |
| S8 | Tindak lanjut dari keputusan | Tugas punya satu PIC, pendukung, tenggat berjam, prioritas, verifikator ≠ PIC (PRD FR-009, §8.2, §10 r7) | `demo-prd-alignment.test.ts` "tenggat = tanggal dan waktu"; `demo-domain.test.ts` | `action_items` + `action_assignees`, `deadline_at timestamptz` | Tanpa jam atau jam tidak valid ditolak; verifikator = PIC ditolak; PIC tidak membuat |
| S9 | Catatan tanpa penugasan | Dapat dicatat tanpa PIC dan tenggat; bukan tindak lanjut; tidak dihitung (PRD §10 r7) **[PUTUS PD-3]** | `demo-prd-alignment.test.ts` "an unassigned note is not a follow-up"; "only people who may create follow-ups" | Tabel `action_notes` (usulan) | Hanya pihak berwenang; tidak memenuhi aturan keputusan wajib bertindak lanjut |
| S10 | Progres, bukti, verifikasi, perbaikan | Lima status saja; perbaikan mengembalikan ke Berjalan; hanya verifikator menutup (PRD §8.2, §7, §10 r8–r9) | `demo-prd-alignment.test.ts` "lima status"; `demo-domain.test.ts` | RPC per aksi; `CHECK` lima status | Status di luar lima tidak pernah muncul; PIC tak dapat memverifikasi; perbaikan butuh komentar |
| S11 | Persetujuan notulen | Pimpinan menyetujui, menolak, atau meminta revisi; keputusan yang belum bertindak lanjut **ditandai, tidak menahan persetujuan** (PRD §7, §10 r6, §17) **[PUTUS PD-1]** | `demo-prd-alignment.test.ts` "PRD 10 aturan 6" (4 tes) | `minute_review`; penandaan lewat kueri; gerbang hanya bila diputuskan | Persetujuan berhasil dengan keputusan tanpa tugas; ditandai di hasil dan audit; tugas dibatalkan tidak dihitung |
| S12 | Notulen disetujui dan amandemen | Read-only setelah disetujui; amandemen memberi versi baru, versi lama tetap (PRD §10 r5, §18) | `demo-domain.test.ts` "full lifecycle" | Trigger larangan ubah; `minute_versions` tak-berubah | Edit pasca-persetujuan ditolak; versi lama tidak hilang |
| S13 | Tenggat, terlambat, tepat waktu | Terlambat bila tenggat < waktu sekarang; tepat waktu bila selesai ≤ tenggat (jam) (PRD §14.3) | `demo-prd-alignment.test.ts` "overdue…", "completion is stored as a moment", "simulated clock" | Dihitung di server dengan waktu server | Tenggat hari ini 10:00 terlambat setelah 10:00; data lama tanpa jam berakhir 23:59 |
| S14 | Mengubah tenggat atau PIC | Alasan wajib; perubahan jam saja dihitung sebagai perubahan; tercatat (PRD §10 r10) | `demo-prd-alignment.test.ts` "changing only the time…" | RPC ubah penugasan | Alasan kosong ditolak; tidak ada perubahan ditolak |
| S15 | Rapat Rahasia | Tidak terlihat, tercari, atau terhitung oleh yang tidak berhak (PRD §10 r11, §15.1, §18) | `demo-domain.test.ts`, `role-visibility.test.ts`; konformansi `tests/db/demo-visibility-conformance.test.ts` (belum di Git) | `can_view_meeting()` di RLS; agregat `security_invoker` | Uji IDOR dan lintas unit [PG] dan [REAL]; hasil pencarian dan jumlah tidak membocorkan |
| S16 | Riwayat penugasan dan audit | Perubahan penugasan berjejak: mulai, berakhir, pelaku; audit mencatat tiap aksi (PRD §19, FR-016, §15.3) | `demo-prd-alignment.test.ts` "PRD 19" (2 tes); audit di tes lifecycle | `user_assignment_history` (opsi, PD-2); kolom audit tambahan | Penugasan lama dapat dibaca; tidak ada perubahan tanpa riwayat |
| S17 | Kemandirian demo | Demo berjalan tanpa Supabase dan tidak menulis ke produksi | `demo-prd-alignment.test.ts` "batas demo"; build tanpa kredensial | — | Build demo hidup dengan variabel Supabase kosong; tidak ada impor server dari kode demo |

## Catatan perbandingan

- Demo dan produksi dinilai **lulus** bila hasil bisnis di kolom 3 terpenuhi, termasuk kasus negatif. Layar yang berbeda, struktur data yang berbeda, dan operasi internal yang berbeda tidak dihitung sebagai kegagalan.
- Perbedaan yang disengaja (misalnya produksi mendukung tamu, atau produksi menghitung terlambat di server) dicatat di daftar perbedaan demo dan produksi dan tidak dianggap regresi.
- Skenario S1–S16 yang bergantung pada keputusan terbuka tidak boleh dijadikan kriteria lulus final sebelum keputusan dibuat.

## Simulasi keamanan: kriteria penerimaan produksi (ditambahkan 2 Desember 2026)

Demo memperlihatkan **apa yang harus dapat dibuktikan** pada produksi; ia tidak membuktikan produksi mampu.

| ID | Kriteria penerimaan produksi | Dasar demo | Status produksi |
|---|---|---|---|
| SEC-A1 | Penolakan otorisasi dan kegagalan login tercatat sebagai peristiwa keamanan terstruktur, terpisah dari audit bisnis | Model peristiwa dan skenario SEC-01, 09, 10 | Belum diimplementasikan |
| SEC-A2 | Korelasi lintas akun (spraying) menghasilkan peringatan | SEC-02 | Belum diimplementasikan |
| SEC-A3 | Pembacaan data rapat lintas departemen ditolak RLS dan penolakan berulang ditandai | SEC-07, 08 | Menunggu migrasi 8 diterapkan dan diuji dengan peran nyata |
| SEC-A4 | Percobaan UPDATE/DELETE audit_logs ditolak dan perubahan trigger/fungsi terdeteksi dari salinan independen | SEC-20 s.d. 22 | Sebagian (trigger ada; salinan independen belum) |
| SEC-A5 | Kegagalan penulisan audit membatalkan aksi sensitif dan kegagalannya terlihat di saluran independen | SEC-23 | Sebagian (fungsi admin saja) |
| SEC-A6 | Pipeline log yang mati memicu peringatan melalui pemantau kedua | SEC-24 | Belum diimplementasikan |
| SEC-A7 | Volume baca/ekspor abnormal per akun ditandai | SEC-15, 26, 27 | Belum diimplementasikan (ekspor audit dicatat) |
| SEC-A8 | Bukti insiden dapat disusun tanpa bergantung pada audit_logs saja | Hasil D/E pada konsol | Belum diimplementasikan |
| SEC-A9 | Latihan respons insiden (eskalasi DBA/IT-Security) terdokumentasi | Alur insiden | Belum diimplementasikan (runbook belum ada) |

Aturan: status produksi hanya berubah menjadi "Didukung" setelah diuji pada lingkungan nyata, bukan karena disimulasikan.
