# Rancangan Arsitektur Data Produksi YP-MMS (usulan)

**Status: usulan desain. Tidak ada migrasi yang ditulis atau dijalankan, dan Supabase tidak diubah.** Rancangan ini diturunkan dari PRD v1.0 (terutama §8, §10, §12, §15, §19), alur demo yang sudah diselaraskan, dan fondasi produksi yang ada. Struktur state Zustand **tidak** disalin menjadi skema.

Setiap fitur database harus dapat ditelusuri ke persyaratan PRD dan alur demo, atau ke alasan mengapa tidak ada padanan demo (bagian 9). Pola akses (R, W-DEF, W-INV, dan seterusnya) mengikuti `Spesifikasi Implementasi Produksi Revisi 3`.

## 1. Fondasi yang dipertahankan

| Struktur | Catatan |
|---|---|
| `profiles`, `user_assignments`, `org_nodes`, `positions`, `app_settings`, `audit_logs`, `login_attempts` | Dipakai apa adanya. Perubahan yang dibutuhkan ada di bagian 5 dan 7 |
| Fungsi `is_super_admin`, `is_session_valid`, `my_role`, `my_org_scope`, `write_audit`, RPC `admin_*` | Dipertahankan. Catatan: `my_org_scope()` tidak menyaring node dan profil aktif; fungsi baca baru harus menyaringnya sendiri |
| Pemetaan nama PRD §12 | `organizations/units/departments/divisions` direalisasikan sebagai satu pohon `org_nodes` (deviasi sudah tercatat di `docs/phase1-database-design.md`, perlu persetujuan); `system_settings` = `app_settings`; `roles/permissions/role_permissions` belum ada (peran berupa enum `app_role`; keputusan terbuka) |

## 2. Entitas dan relasi (menurut PRD §12.1)

Nama tabel mengikuti PRD bila ada. Tanda **(M8)** berarti sudah ada di berkas migrasi 8 yang belum diterapkan.

| Tabel | Isi dan kunci utama | Relasi dan constraint penting |
|---|---|---|
| `meeting_types` (M8) | Jenis rapat; kode, nama, aktif | Template notulen per jenis menunggu keputusan |
| `meetings` (M8) | Rapat: nomor, judul, tujuan, jenis, `org_node_id`, klasifikasi, status, mode, lokasi, tautan, `starts_at`, `ends_at`, pimpinan, notulis, **moderator**, pembuat, `deleted_at` | FK RESTRICT ke pengguna dan node. Ditambah: `moderator_id` (nullable, PRD §8.1), `row_version`, `created_request_id` unik, `started_at`/`ended_at` aktual |
| `meeting_participants` (M8) | Peserta, undangan, kehadiran | Ditambah kolom tamu (N1) dan **snapshot** `org_node_id` dan `position_label` saat undangan (agar histori tidak berubah bila orang pindah) |
| `meeting_participant_notes` | Catatan ketidakhadiran, tabel terpisah | Perlindungan kolom sensitif; siapa yang boleh membaca menunggu N10 |
| `meeting_agendas` (M8) | Agenda berurutan | Unik `(meeting_id, position)` deferrable |
| `meeting_access` (M8) | Izin eksplisit rapat | Trigger audit harus tidak menulis judul rapat Rahasia |
| `meeting_number_counters` | Pencacah nomor per unit dan tahun | Penaikan atomik di dalam transaksi pembuatan rapat |
| `meeting_changes` | Riwayat perubahan jadwal/klasifikasi, tak-berubah | Ringkasan, alasan, pelaku |
| `meeting_minutes` | Notulen per rapat: status, versi kerja | Satu per rapat (PRD §12.1 menyebut `meetings 1—N meeting_minutes`; rancangan 1:1 perlu persetujuan) |
| `minute_agenda_notes` | Pembahasan per agenda | FK ke `meeting_agendas` (PRD §12.1) |
| `minute_versions` | Snapshot versi notulen, tak-berubah | Snapshot memuat daftar hadir, nama, dan unit saat itu |
| `approvals` | Review dan persetujuan: keputusan, komentar, pelaku, waktu | Nama PRD §12; satu baris per keputusan peninjau. Mendukung satu tahap sekarang, rantai nanti tanpa mengubah tabel notulen |
| `meeting_decisions` | Keputusan: rumusan, **kategori**, dasar, **penanggung jawab**, perlu tindak lanjut, status | FK ke rapat; dirujuk tindak lanjut (RESTRICT). Kosakata kategori dan status menunggu PD-5 |
| `action_items` | Tugas: nomor, judul, rapat, keputusan, **`deadline_at timestamptz`**, prioritas, status (5 nilai), progres 0–100, hasil diharapkan, verifikator, `completed_at timestamptz`, `row_version` | `CHECK` lima status; `CHECK (progress between 0 and 100)`; verifikator bukan PIC |
| `action_assignees` | PIC utama dan pendukung (nama PRD §12) | Indeks unik parsial: tepat satu PIC per tugas; PIC dan verifikator berbeda |
| `action_updates` | Update progres, komentar, bukti, perubahan PIC/deadline, tak-berubah | PRD §8.2 Riwayat |
| `action_notes` | **Catatan tanpa penugasan**: rapat, keputusan opsional, teks | Tidak punya PIC, tenggat, status; bukan tindak lanjut (PD-3) |
| `attachments` | Metadata berkas: rapat atau tugas, nama, jenis, ukuran, path penyimpanan | `CHECK` tepat satu induk; berkas di bucket privat |
| `notifications` | Penerima, jenis, entitas, parameter non-sensitif, `dedupe_key`, `read_at` | Judul diambil saat dibaca di bawah RLS |
| `user_assignment_history` | Riwayat penugasan (PRD §19) | Lihat bagian 5 |
| `audit_logs` (ada) | Ditambah kolom (bagian 6) | Tetap hanya-tambah |

## 3. Kepemilikan data dan daur hidup

| Data | Pemilik | Daur hidup |
|---|---|---|
| Rapat, agenda, peserta | Pengelola rapat (dalam scope) | Dibuat, diubah saat Dijadwalkan; selesai atau batal; hapus lunak. Hapus permanen hanya admin dan tercatat (PRD §10 r12) |
| Notulen | Notulis (susun), pimpinan (tinjau) | Draf → menunggu review → disetujui/revisi/ditolak; disetujui read-only; amandemen membuat versi baru, versi lama tetap |
| Keputusan | Notulis menyusun; mengikuti notulen | Tidak dihapus bila sudah punya tugas |
| Tindak lanjut | PIC (progres), verifikator (penutupan), pengelola (ubah dan batal) | Lima status; tak-berubah di `action_updates` |
| Audit, versi, riwayat | Sistem | Hanya-tambah; retensi menunggu PRD §20.2 #7 |

## 4. Pola akses dan batas otorisasi

Mengikuti Revisi 3 (R / R-DEF / W-LANGSUNG / W-INV / W-DEF / SVC / JOB). Prinsip: RLS saja tidak cukup untuk kolom; fungsi `SECURITY DEFINER` hanya bila perlu menulis tabel yang tak boleh ditulis klien atau membaca data pengguna lain, dengan daftar periksa wajib (identitas dari `auth.uid()`, sesi valid, peran, scope, kunci, validasi, galat generik, audit satu transaksi).

| Area | Baca | Tulis | Catatan |
|---|---|---|---|
| Rapat, peserta, agenda | R lewat `can_view_meeting` | W-DEF (`meeting_create`, `meeting_update`, roster, start/finish/cancel) | Pimpinan, notulis, moderator, peserta adalah pengguna aktif; **tanpa** batas unit |
| Kehadiran | R | W-INV (peserta sendiri); W-DEF (notulis dan pengelola, banyak baris) | Notulis melengkapi tanpa menambah atau menghapus (PRD §7) |
| Pemilih orang (`assignable_people`) | R-DEF dengan kolom minimum | — | Bukan direktori global; kumpulan calon menunggu N18 |
| Notulen | R status-sadar | W-INV simpan draf; W-DEF ajukan, tinjau, amandemen | Tidak ada gerbang tindak lanjut di `approve` kecuali diputuskan (PD-1) |
| Keputusan | Mengikuti notulen | Lewat simpan draf | — |
| Tindak lanjut | R lewat `can_view_action` | W-DEF per aksi | Deadline berjam |
| Catatan tanpa penugasan | Mengikuti rapat | W-DEF | Tidak masuk metrik |
| Notifikasi | R milik sendiri | W-LANGSUNG (`read_at`); dibuat oleh RPC/job | — |
| Dasbor, laporan | View `security_invoker` atau fungsi `INVOKER` | — | Tidak ada agregat `DEFINER` atau materialized view lintas pengguna |

## 5. Riwayat penugasan (PRD §19), usulan dengan dua opsi

| | **A. Tabel riwayat terpisah** (direkomendasikan) | **B. Soft-end pada `user_assignments`** |
|---|---|---|
| Isi | `user_assignment_history(user_id, org_node_id, position_id, started_at, ended_at, changed_by)`, ditulis trigger saat penugasan ditambah atau dihapus | Kolom `valid_from`, `ended_at`; penugasan "dihapus" dengan mengisi `ended_at` |
| Dampak ke fondasi | Tabel penugasan dan fungsi scope tidak berubah | `my_org_scope`, `assignments_text`, `admin_set_user_assignments`, guard, kebijakan RLS, dan indeks unik harus diubah; unik menjadi parsial |
| Risiko | Satu tabel dan trigger baru; riwayat awal harus diisi dari penugasan saat ini | Perubahan luas pada fungsi keamanan yang sudah teruji |
| Kesetaraan demo | Mirip `assignmentHistory` demo (mulai, berakhir, pelaku) | — |

Keputusan: PD-2. Apa pun pilihannya, penugasan lama harus tetap dapat dikueri dan peserta memakai snapshot (bagian 2) agar interpretasi histori rapat tidak berubah.

## 6. Audit (PRD §15.3)

`audit_logs` saat ini: `actor_id`, `actor_name`, `action`, `object_type`, `object_label`, `summary`, `changes`. Perlu ditambah:

| Kolom | Alasan |
|---|---|
| `entity_id uuid` | PRD §15.3 mewajibkan `entity_id`. Juga memungkinkan label netral untuk rapat Rahasia |
| `reason text` | PRD §15.3 "alasan perubahan bila diwajibkan" |
| `source jsonb` | PRD §15.3 "request/source metadata yang aman" (tanpa token atau sandi) |
| `changes` (ada) | Nilai lama dan baru |

Audit rapat Rahasia memakai `entity_id` dan label netral, bukan judul atau nama peserta (N9).

## 7. Transaksi dan konkurensi

| Operasi | Batas transaksi | Perlindungan |
|---|---|---|
| Buat rapat | Satu transaksi: nomor, rapat, agenda, peserta, log perubahan, audit, notifikasi | `created_request_id` unik (idempoten); pencacah dengan kunci baris |
| Ubah rapat | Satu transaksi dengan `row_version` | Versi lama ditolak |
| Roster dan kehadiran | Satu transaksi; kunci rapat | Pimpinan dan notulis tidak dapat dikeluarkan |
| Ajukan dan tinjau notulen | Satu transaksi; kunci notulen lalu keputusan lalu tugas (urutan tetap) | Status asal diperiksa setelah terkunci |
| Aksi tindak lanjut | Satu transaksi per aksi; kunci baris tugas | `row_version`; transisi satu arah |
| Ubah penugasan pengguna | Satu transaksi: penugasan, riwayat, audit | — |
| Unggah lampiran | Dua fase (rekaman tertunda → dikonfirmasi) | Unggahan tak terkonfirmasi dibersihkan |

Konkurensi tidak dapat dibuktikan dengan PGlite (satu koneksi); uji paralel butuh PostgreSQL atau Supabase staging.

## 8. Penyimpanan berkas (PRD §9, §15.2)

Bucket privat; unduhan lewat URL bertanda tangan masa berlaku terbatas setelah pemeriksaan `can_view_meeting` atau `can_view_action`; jalur berbasis id rapat. Jenis, ukuran, dan retensi: keputusan N6. Pendekatan penandatanganan (kebijakan `storage.objects` atau service role setelah otorisasi) **belum terverifikasi** dan diputuskan saat N6 dijawab. Bucket tidak dibuat.

## 9. Keterlacakan fitur database ke PRD dan demo

| Fitur database | PRD | Padanan alur demo | Catatan |
|---|---|---|---|
| `meeting_number_counters` | §10 r1 | `nextMeetingNumber` (pencacah di state) | Mekanisme berbeda: atomik di database |
| `moderator_id` | §8.1 | `MeetingRec.moderatorId` | — |
| Kolom tamu pada peserta | §20.1 (asumsi akun) | 10 profil non-login | Arahan pemilik proyek; PRD diam (N1) |
| `meeting_participant_notes` | FR-006 "catatan ketidakhadiran" | `absenceNote` | Pemisahan untuk perlindungan kolom; tidak ada di demo |
| Snapshot organisasi pada peserta | §19 | `positionLabel` (salinan) | Alasan produksi: histori tidak berubah |
| `minute_versions`, `approvals` | §10 r5, §8.1, FR-011 | `minuteVersions`, `minuteEvents` | Struktur berbeda |
| `meeting_decisions` + kategori + penanggung jawab | FR-008, §8.1 | `DecisionRec.category/ownerId` | Baris relasional, bukan JSON |
| `action_items.deadline_at timestamptz` | §8.2, §14.3 | `deadline` + `deadlineTime` | — |
| `action_assignees` | §12 | `picId` + `supporterIds` | Satu PIC ditegakkan indeks unik parsial |
| `action_notes` | §10 r7 | `ActionNoteRec` | — |
| `user_assignment_history` | §19 | `assignmentHistory` (simulasi) | Opsi A/B (PD-2) |
| `audit_logs.entity_id/reason/source` | §15.3 | `AuditRec.objectId` (sebagian) | Kolom baru khusus produksi |
| `row_version`, `created_request_id` | §9, §15.2 (konkurensi, integritas) | **Tidak ada** | Konkurensi hanya relevan di sistem berbasis server |
| `attachments` + bucket privat | §4.1, §9, §15.2 | Tautan atau catatan bukti | Demo tidak menyimpan berkas |
| `notifications` | §16.1 | `notifications` + turunan | Pengingat produksi dari job terjadwal |
| `meetings.started_at/ended_at` | §14.3 (rapat terlaksana) | `advanceMeeting` | Status transisi bukan persyaratan PRD (N5) |

## 10. Pertimbangan migrasi

- **Keadaan saat ini (terverifikasi):** migrasi 1–7 sudah diterapkan manual di database live dan riwayat migrasi Supabase kosong; migrasi 7 belum di Git; migrasi 8 (Meeting Core) belum diterapkan.
- **Migrasi 8 belum cukup** untuk model ini. Perubahan yang dibutuhkan pada tabelnya sendiri: peserta tamu (N1), catatan ketidakhadiran terpisah, moderator, `row_version`, `created_request_id`, waktu aktual, penyamaran judul di trigger audit akses, dan keputusan `ends_at` (derived #18).
- **Rekomendasi:** ubah migrasi 8 sebelum pernah diterapkan di lingkungan bersama (opsi A pada spesifikasi Revisi 3), dengan titik beku saat diterapkan; tabel modul berikutnya di migrasi 9 dan seterusnya, per modul.
- **Jangan menerapkan migrasi 8 ke live** sebelum N1, N10, dan #18 dijawab.
- **Urutan usulan** (ketergantungan teknis, bukan kewajiban sebelum pilot): P0 fondasi dan staging, P2 rapat dan notulen draf, P3 keputusan dan tindak lanjut, P4 persetujuan, versi, notifikasi, audit lengkap, P5 dasbor dan laporan, P6 pelengkap.
- Penerapan apa pun memerlukan persetujuan eksplisit dan lingkungan staging; demo tidak terpengaruh karena tidak bergantung pada Supabase.

## 11. Pemantauan keamanan dan bukti insiden (usulan, ditambahkan 2 Desember 2026)

Menjawab hasil simulasi keamanan Mode Demo. **Usulan, belum diputuskan**; tidak ada perubahan skema yang dibuat.

### 11.1 Empat lapisan yang harus dibedakan
| Lapisan | Contoh kemampuan | Keadaan saat ini (terverifikasi) |
|---|---|---|
| Aplikasi | Pencatatan penolakan otorisasi, penghitung percobaan login, ambang | Hanya penghitung login; kegagalan hanya `console.error` |
| PostgreSQL/Supabase | pgaudit, `log_statement`, `log_connections`, trigger audit, linter | pgaudit tersedia tetapi **belum dipasang**; `log_statement=ddl`; koneksi tidak dicatat; trigger audit ada (dapat dimatikan pemilik) |
| Pemantauan independen | Log drain/SIEM, salinan audit berantai hash, detak jantung pipeline | **Belum ada** |
| Peringatan eksternal dan respons insiden | Saluran peringatan, runbook, eskalasi DBA/IT-Security | **Belum ada** |

Batas yang harus diakui: peran dengan hak tinggi pada basis data yang sama dapat mengubah tabel, trigger, dan fungsi audit. Hanya salinan di luar basis data itu yang dapat membuktikan manipulasi.

### 11.2 Struktur data peristiwa keamanan (usulan)
Tabel/saluran terpisah dari `audit_logs` dengan kolom setara model demo: `event_id, incident_id, timestamp, severity, category, source_layer, detection_source, actor_reference, affected_user, affected_role, target_resource, operation_type, outcome, detection_confidence, evidence_status, normal_audit_status, independent_log_status, investigation_status, correlation_id, technical_context, recommended_response, created_at, acknowledged_at, resolved_at`. Tidak menyimpan kata sandi, token mentah, atau isi rapat. Mekanisme penulisan (tabel append-only, log drain, atau keduanya) adalah keputusan terbuka.

### 11.3 Kemampuan Supabase yang perlu diverifikasi sebelum diandalkan
Log API/Auth/edge dan retensinya; log drain (paket); pemasangan pgaudit dan volume log; perlindungan kata sandi bocor; batas laju Auth; cadangan dan pemulihan teruji. Semua berstatus "Tidak diketahui / perlu verifikasi" sampai diperiksa pada proyek nyata. Tidak ada janji deteksi lengkap.

Rujukan: `docs/demo-mode/SECURITY_ATTACK_SIMULATION_REPORT.md`.
