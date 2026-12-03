# YP-MMS Demo Mode — feature inventory and assumptions

Source of truth: `PRD_YP-MMS_Yuk_Peduli_Grup_v1.0.docx` (sections 5, 5.1, 7, 8, 8.1, 8.2, 10, 13, 14, 15, 18).
Scope: Demo Mode only (browser, Zustand + LocalStorage, no Supabase, no database).
The **Status** column is updated at the end of each milestone; see the final report for the verified state.

## 1. Requirement → page → role → workflow → demo data → acceptance

| PRD | Page(s) (demo route) | Roles | Workflow | Demo data | Acceptance |
|---|---|---|---|---|---|
| FR-001 login/logout, active status | `/demo/login`, Controller | all 8 | Local demo login, switch account, logout | 8 accounts, `canLogin` | Valid/invalid login; session persists on refresh; no Supabase call |
| FR-002 org master | `/demo/organization` | super_admin | View tree; add/rename/deactivate unit/dept/division; positions | org nodes (group, 5 units, 5 depts), positions | Changes visible in meeting forms and user assignments; audited |
| FR-003 users | `/demo/users`, `/demo/users/invite` | super_admin | List, edit, change role, (de)activate, assignments; invite = local pending user | accounts + directory profiles | Role change audited; invite sends nothing |
| FR-004 calendar | `/demo/calendar` | all (scoped) | Month/week/agenda, filters | meetings | New/cancelled meetings appear immediately; scoped by visibility |
| FR-005 create meeting | `/demo/meetings/new`, `/[id]/edit` | direktur_unit, manager, kepala_divisi | Create/edit/cancel with leader, notetaker, participants, agenda, classification | meetings | Rules of PRD §10; meeting number; audit; invite notifications |
| FR-006 participants | `/demo/participants`, meeting detail | managers; staff for own RSVP | Add/remove, confirm, attendance, absence note | participants | Attendance reflected in detail, minutes |
| FR-007 minutes | `/demo/minutes`, `/demo/minutes/[id]` | notulis (draft), leader (review) | Draft per agenda, conclusion, obstacles, recommendations; submit | minutes | Draft editable only by notetaker; approved is read-only |
| FR-008 decisions | `/demo/decisions` | per meeting access | Decisions recorded in minutes; needs-action flag | decisions in minutes | Decisions list reflects minutes; links to actions |
| FR-009/010 action items | `/demo/action-items`, `/new`, `/[id]` | PIC, verifier, managers in scope | Create from decision/meeting/instruction; progress; evidence; verify/return; reassign/cancel with reason | actions + updates | PRD §10 rules; linked to meeting + decision |
| FR-011 approval | minutes page, `/demo/approvals` | pimpinan_rapat/leader | Approve, return for revision, reject with comment | minute events/versions | New version on resubmit; approved read-only |
| FR-012 archive/search | `/demo/archive`, header search | scoped | Filter + full text; Rahasia hidden from non-authorized | meetings+minutes | Hidden meetings never listed or counted |
| FR-013/§14 dashboard | `/demo/dashboard` | all (scoped) | KPI, upcoming, open actions, completion/on-time per §14.3 | derived | Numbers recompute after each workflow |
| FR-014 notifications | `/demo/notifications` | own | Event records: invitation, schedule change, new task, near-deadline, overdue, revision, approval; read/unread | events | Created by commands; read state persists |
| FR-015 export | reports, minutes print | managers | CSV export; print layout | derived | CSV matches filters |
| FR-016 audit | Controller + `/demo/audit-log` | super_admin | Append-only log of meaningful events | audit | One event per business action; no secrets |
| FR-017 classification/access | meeting form + detail | managers | Umum/Internal/Rahasia; explicit access grants | access grants | Matches `can_view_meeting()` documented rules |
| FR-018 reports | `/demo/reports` | scoped | Per period/unit/dept/type/PIC/status/timeliness | derived | Same dataset as dashboard |
| FR-019 templates | minute editor | notulis | Template per agenda (single blank template exists today) | — | **Gap**: per-type templates not built |
| FR-020 AI assistant | — | — | Out of scope (Could) | — | Not implemented |
| §13 account | `/demo/account` | all | Read-only profile; display-name edit | profiles | No password change in demo |
| §13 admin: meeting types, settings | — | super_admin | — | — | **Gap**: no page exists today |

## 2. Assumptions (documented, not approved business rules — flagged for your decision)

| # | Assumption | Why |
|---|---|---|
| A1 | Demo clock fixed at **2026-11-10 09:00 WIB** (simulated). Event timestamps = clock + 1 minute per recorded event | Seed data was authored around that week |
| A2 | Eight synthetic accounts; assignments: super_admin none; ceo → group; direktur_unit → LAZ; manager → dept Program; kepala_divisi → dept Fundraising; notulis → LAZ; staff → dept Program; pimpinan_rapat → LAZ (leader of `[DEMO]` meetings) | PRD §5/§6; no real people used |
| A3 | The 10 existing people are **non-login directory profiles with role `staff`** and a unit from existing data. Titles are display labels only | Do not infer roles from names/titles |
| A4 | Visibility = documented `can_view_meeting()` (leader, notetaker, participant, explicit grant; Umum by unit; Internal by managerial role + scope; no automatic super_admin/ceo access to Rahasia) | Decision D1 interim; your instruction |
| A5 | Create/manage meetings: `direktur_unit`, `manager`, `kepala_divisi` for nodes inside their scope. Others denied | PRD §5 "mengelola rapat"; §7 "pengguna berwenang" is not defined further |
| A6 | Minutes: only the meeting's notetaker edits/submits drafts; only the meeting leader approves/returns/rejects (single step) | PRD §5, §7; approval chain D2 unresolved |
| A7 | Action items from a meeting may be created by leader, notetaker or a manager with authority; direct instructions by `ceo`/`direktur_unit` | PRD silent; same as the existing prototype rule |
| A8 | PIC (and managers in scope) update progress; the verifier (never the PIC) verifies or returns; deadline/PIC change or cancel needs a reason | PRD §10 |
| A9 | A person involved in an action item (PIC, supporter, verifier) can see that item | Otherwise an assignee loses their own task |
| A10 | Meeting number: `YP/{unit}/{dept or UMUM}/{seq:3}/{roman month}/{year}`, sequence per unit-and-year | `app_settings.meeting_number_format` assumption (D4) |
| A11 | Notifications are stored events; deadline/overdue reminders are computed from the demo clock | PRD FR-014 |
| A12 | Attachments: links and notes only (LocalStorage cannot hold files) | Browser limit |
| A13 | `auditor` (PRD §13) does not exist in the role enum; Audit Log is `super_admin` only | No invented role |
| A14 | Demo credentials are public by design, on the reserved `@demo.invalid` domain | Local simulation only |

## 3. Status akhir sesi implementasi (diverifikasi oleh tes otomatis dan build; BELUM diuji manual di browser)

| Area | Status |
|---|---|
| FR-001 login/akun demo, ganti akun, siklus hidup, audit | Selesai (logika diuji otomatis) |
| FR-002 organisasi (tambah, ubah, aktif/nonaktif + cascade) | Selesai (struktur tersimpan; belum ada urutan/pindah node) |
| FR-003 pengguna (role, status, profil, penugasan, undangan lokal) | Selesai |
| FR-004 kalender | Layar bersama; membaca data demo |
| FR-005/006 rapat, peserta, kehadiran, agenda, izin akses | Selesai (buat, ubah, batalkan, mulai/selesai, roster, izin) |
| FR-007/011 notulen, versi, tinjau, setujui/revisi/tolak, amandemen | Selesai |
| FR-008 keputusan | Tersimpan di notulen; daftar Keputusan membaca data demo. Kolom kategori/penanggung jawab/status keputusan belum ada |
| FR-009/010 action item (buat, progres, bukti tautan/catatan, verifikasi, ubah, batalkan) | Selesai. Tampilan kanban/daftar memakai data demo |
| FR-012 arsip dan pencarian | Layar bersama membaca data demo (pencarian header ke Notulen) |
| FR-013 dasbor | Layar bersama membaca data demo + jam simulasi. Dasbor khusus CEO vs unit dan grafik tren BELUM |
| FR-014 notifikasi | Selesai (peristiwa tersimpan + turunan + status baca) |
| FR-015 ekspor | CSV (laporan, audit demo); cetak notulen dari layar yang ada. Tata letak PDF khusus belum |
| FR-016 audit | Selesai (log bersama, filter, CSV) |
| FR-017 klasifikasi dan izin per rapat | Selesai |
| FR-018 laporan | Layar bersama membaca data demo |
| FR-019 template per jenis rapat | BELUM (satu template per agenda) |
| FR-020 asisten AI | Di luar lingkup |
| §13 jenis rapat dan pengaturan sistem (admin) | BELUM ada halaman |
| Lampiran berkas, moderator, struktur atasan | BELUM |

## 4. Penyelarasan dengan PRD asli (2 Desember 2026)

Setelah PRD asli dibaca, beberapa asumsi dan aturan di atas dikoreksi. Rincian dan alasannya ada di
[PRD_ALIGNMENT_REPORT.md](PRD_ALIGNMENT_REPORT.md); batas kemampuan demo di
[DEMO_CAPABILITY_LIMITATION_MATRIX.md](DEMO_CAPABILITY_LIMITATION_MATRIX.md).

| Bagian di atas | Koreksi |
|---|---|
| FR-005/006, FR-007/011, "Persetujuan" | Persetujuan notulen **tidak ditahan** oleh keputusan tanpa tindak lanjut; keputusan ditandai saja (PRD §10 r6, §7, §17; keputusan PD-1) |
| FR-009/010, A8, A11 | Tenggat tugas = tanggal **dan jam**; terlambat dan tepat waktu dihitung sampai jam (PRD §8.2, §14.3). Data lama tanpa jam berakhir 23:59 |
| FR-005/006, A5 | Pimpinan, notulis, peserta **tidak dibatasi unit rapat** (PRD §7); hanya pengguna aktif |
| FR-005 | Moderator opsional (PRD §8.1); notulis dapat ditetapkan kapan pun sebelum rapat batal (PRD §10 r3) |
| FR-006 | Notulis melengkapi daftar hadir tanpa menambah atau menghapus peserta (PRD §7) |
| FR-008 | Keputusan memuat kategori (teks bebas) dan penanggung jawab (PRD FR-008, §8.1) |
| FR-009 | Catatan tanpa penugasan tersedia dan tidak dihitung sebagai tindak lanjut (PRD §10 r7) |
| FR-003 | Riwayat penugasan disimulasikan (PRD §19) |
| FR-014 | Perubahan jadwal terkirim sebagai jenis "pengingat" dengan pesan perubahan jadwal |

Lima status tindak lanjut tidak berubah; perbaikan tetap mengembalikan tugas ke Berjalan.
