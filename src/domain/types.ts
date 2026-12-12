/**
 * Model domain YP-MMS (adapter-netral). Bentuknya mengikuti konsep database Meeting Core
 * (org_node_id, leader_id, notetaker_id, starts_at, ends_at, created_by, updated_at, deleted_at)
 * supaya integrasi database nanti tinggal memetakan, bukan merancang ulang.
 *
 * Aturan:
 *  - ID selalu string buram (opaque). Jangan pernah mengurai atau mengasumsikan formatnya.
 *  - Relasi memakai ID, bukan nama tampilan. Nama hanya muncul di model tampilan (selectors).
 *  - Waktu = string ISO 8601 (dengan offset +07:00 pada seed). Tanggal murni = "YYYY-MM-DD" (Asia/Jakarta).
 *  - Nilai enum memakai bentuk database (huruf kecil); label Indonesia ada di labels.ts.
 *  - File ini tidak mengimpor apa pun dari data demo, Supabase, ataupun React.
 */

import type { AppRole } from "@/lib/auth/roles";
import type { SecurityEventRec, SecurityIncidentRec } from "@/domain/security/types";

export type { AppRole };
export type Iso = string;
export type DateOnly = string;

export type OrgKind = "grup" | "unit" | "departemen" | "divisi";
export type Classification = "umum" | "internal" | "rahasia";
export type MeetingStatus = "dijadwalkan" | "berlangsung" | "selesai" | "dibatalkan";
/** Mode jam selesai rapat: jam ditentukan, atau "Sampai Selesai". */
export type EndMode = "fixed" | "open";

export type MeetingMode = "luring" | "daring" | "hibrida";
export type MinuteStatus = "belum_dibuat" | "draft" | "menunggu_review" | "revisi" | "disetujui" | "ditolak";
export type ActionStatus = "belum_dimulai" | "berjalan" | "menunggu_verifikasi" | "selesai" | "dibatalkan";
export type Priority = "rendah" | "normal" | "tinggi" | "mendesak";

/** Nilai status kehadiran = daftar app_settings.attendance_statuses (keputusan terbuka PRD 20.2 no. 5). */
export type AttendanceStatus = string;

export type Profile = {
  id: string;
  fullName: string;
  employeeNo: string | null;
  role: AppRole;
  isActive: boolean;
  /** Status akun di demo: "aktif" atau "diundang" (undangan lokal, belum membuat kata sandi). */
  accountStatus: "aktif" | "diundang";
  createdAt: Iso;
  updatedAt: Iso;
};

/** Akun masuk demo. Kredensial sengaja publik dan hanya berlaku lokal (tidak pernah dikirim ke Supabase). */
export type DemoAccount = {
  userId: string;
  email: string;
  password: string;
  /** Penjelasan singkat peran untuk ditampilkan di layar login. */
  description: string;
};

export type OrgNode = {
  id: string;
  parentId: string | null;
  kind: OrgKind;
  name: string;
  code: string | null;
  isActive: boolean;
  sortOrder: number;
  /** Hanya untuk unit: kedalaman Super Admin ("unit" atau "divisi"); kosong = "unit". */
  adminDepth?: "unit" | "divisi";
};

export type Position = { id: string; name: string; isActive: boolean };

/** Cakupan Super Admin Unit/turunan (padanan admin_scopes); akun super_admin tanpa baris di sini adalah Super Admin Grup. */
export type AdminScopeRec = { userId: string; orgNodeId: string; appointedBy: string | null };

/** Persetujuan tindakan terhadap Super Admin (padanan admin_approvals). */
export type AdminApprovalRec = {
  id: string;
  action: "cabut_super_admin" | "nonaktifkan_akun" | "aktifkan_akun" | "hapus_akun" | "ubah_cakupan_admin" | "tunjuk_admin" | "ubah_penugasan" | "ubah_role_akun" | "ubah_jabatan_node" | "selaraskan_role" | "ubah_kedalaman_admin" | "atur_auditor" | "akses_rapat_admin" | "penanggung_jawab_rapat" | "mutasi_butuh" | "mutasi_lepas" | "mutasi_eksekusi_induk" | "mutasi_eksekusi_tujuan" | "tambah_node" | "ubah_node" | "aktif_node" | "tambah_jabatan_master" | "ubah_jabatan_master" | "hapus_jabatan_master" | "ubah_pengaturan" | "simpan_jenis_rapat" | "simpan_tim" | "anggota_tim" | "ubah_profil_akun";
  targetUserId: string | null;
  requestedBy: string;
  approverId: string | null;
  reason: string;
  status: "menunggu" | "disetujui" | "ditolak" | "dipakai";
  createdAt: string;
  decidedAt: string | null;
  expiresAt: string | null;
  /** Isi perubahan yang disetujui (bentuk baku), node terdampak, apakah khusus CEO/wakil, dan ringkasan untuk penyetuju (M62). */
  args: Record<string, unknown>;
  scopeNodes: string[];
  ceoOnly: boolean;
  summary: string;
};

/** Perpindahan personel antar unit (padanan staff_transfers, migrasi 20270112000000). */
export type StaffTransferRec = {
  id: string;
  status: "dicari" | "menunggu_sumber" | "disetujui_sumber" | "selesai" | "ditolak_sumber" | "dibatalkan";
  destNodeId: string;
  positionId: string;
  needNote: string;
  requestedBy: string;
  userId: string | null;
  sourceNodeId: string | null;
  nominateNote: string | null;
  sourceNote: string | null;
  sourceDecidedBy: string | null;
  createdAt: string;
  executedAt: string | null;
};

/** Jabatan yang tersedia di sebuah node organisasi dan role aplikasi yang diberikannya (Tahap A; padanan tabel node_positions). */
export type NodePositionRec = { orgNodeId: string; positionId: string; role: "ceo" | "direktur_unit" | "manager" | "kepala_divisi" | "staff" };

export type Assignment = {
  id: string;
  userId: string;
  orgNodeId: string;
  positionId: string;
  /** Label jabatan khusus tampilan (data awal lama); bila ada, menggantikan nama jabatan. Bukan dasar hak akses. */
  positionLabel?: string;
};

export type MeetingType = { id: string; name: string; isActive?: boolean; sortOrder?: number };

export type MeetingRec = {
  id: string;
  /** Nomor rapat yang dapat dibaca manusia; dibuat saat penjadwalan. */
  number: string | null;
  title: string;
  purpose: string | null;
  meetingTypeId: string;
  orgNodeId: string;
  /** Node turunan dari node pemilik yang disertakan rapat (padanan meetings.scope_nodes); kosong = hanya node pemilik. */
  scopeNodes?: string[];
  classification: Classification;
  status: MeetingStatus;
  mode: MeetingMode;
  location: string | null;
  meetingUrl: string | null;
  startsAt: Iso;
  /** null = "Sampai Selesai" (tanpa jam selesai terjadwal). Tidak pernah diisi dengan perkiraan. */
  endsAt: Iso | null;
  /** Mode jadwal eksplisit: "fixed" = jam selesai ditentukan; "open" = sampai selesai. */
  endMode: EndMode;
  leaderId: string;
  notetakerId: string | null;
  /** Moderator opsional per rapat (PRD 8.1 "moderator bila ada"). Tidak ada = tanpa moderator. */
  moderatorId?: string | null;
  createdBy: string;
  cancelledAt: Iso | null;
  cancelReason: string | null;
  deletedAt: Iso | null;
  createdAt: Iso;
  updatedAt: Iso;
};

export type ParticipantRec = {
  id: string;
  meetingId: string;
  userId: string;
  attendanceStatus: AttendanceStatus;
  absenceNote: string | null;
  respondedAt: Iso | null;
  /** Label jabatan yang ditampilkan di daftar peserta (salinan saat diundang). */
  positionLabel: string;
};

export type AgendaRec = {
  id: string;
  meetingId: string;
  position: number;
  topic: string;
  ownerId: string | null;
  durationMinutes: number | null;
};

export type AccessRec = {
  id: string;
  meetingId: string;
  userId: string;
  grantedBy: string;
  note: string | null;
  createdAt: Iso;
  /** Boleh mengubah rapat (bukan hanya melihat). Tidak pernah memberi wewenang atas akses. */
  canEdit?: boolean;
};

/** Riwayat perubahan jadwal/klasifikasi rapat (FR-014: pemberitahuan perubahan jadwal). */
export type MeetingChangeRec = {
  id: string;
  meetingId: string;
  at: Iso;
  byId: string;
  summary: string;
  reason: string | null;
};

export type DecisionRec = {
  /** Unik hanya di dalam satu notulen (mis. "d1"); kunci global = meetingId + id. */
  id: string;
  text: string;
  basis: string;
  needsAction: boolean;
  /** Kategori keputusan (PRD FR-008). Teks bebas: PRD belum menetapkan kosakata (keputusan terbuka PD-5). */
  category?: string | null;
  /** Penanggung jawab keputusan (PRD 8.1), pengguna aktif. Berbeda dari PIC tindak lanjut. */
  ownerId?: string | null;
};

export type MinuteContentRec = {
  agendaNotes: { agendaOrder: number; discussion: string; keyPoints?: string; facts?: string; inputs?: string; issues?: string }[];
  conclusion: string;
  obstacles: string;
  recommendations: string;
  decisions: DecisionRec[];
};

export type MinuteRec = {
  meetingId: string;
  status: MinuteStatus;
  content: MinuteContentRec;
  approvedById: string | null;
  approvedAt: Iso | null;
  updatedAt: Iso;
  updatedBy: string | null;
};

export type MinuteVersionRec = {
  meetingId: string;
  version: number;
  savedAt: Iso;
  savedById: string;
  reason: string;
  content: MinuteContentRec;
};

export type MinuteEventRec = {
  id: string;
  meetingId: string;
  at: Iso;
  actorId: string;
  action: string;
  note: string | null;
};

export type ActionRec = {
  id: string;
  number: string;
  title: string;
  meetingId: string | null;
  decisionId: string | null;
  picId: string;
  supporterIds: string[];
  /** Tanggal batas (WIB). Bersama `deadlineTime` membentuk "tanggal dan waktu" (PRD 8.2). */
  deadline: DateOnly;
  /** Jam batas "HH:mm" (WIB). Data lama tanpa jam dianggap berakhir 23:59 (perilaku tanggal-saja sebelumnya). */
  deadlineTime?: string;
  priority: Priority;
  status: ActionStatus;
  progress: number;
  expectedResult: string;
  verifierId: string;
  /** Waktu status Selesai tercapai: ISO (data baru) atau tanggal saja (data lama; dianggap akhir hari). */
  completedAt: Iso | DateOnly | null;
  createdBy: string;
  createdAt: Iso;
  updatedAt: Iso;
};

export type ActionUpdateRec = {
  id: string;
  actionId: string;
  at: Iso;
  actorId: string;
  action: string;
  status: ActionStatus;
  progress: number;
  note: string | null;
  obstacle: string | null;
  evidence: string | null;
};

/** Jenis notifikasi tersimpan: sama dengan yang dipakai UI, tanpa "keamanan" (diturunkan oleh simulator insiden). */
export type NotificationKind = Exclude<import("@/lib/notifications").NotificationKind, "keamanan">;

export type NotificationRec = {
  id: string;
  recipientId: string;
  kind: NotificationKind;
  /** Rapat atau tugas terkait, untuk tautan dari pusat notifikasi. */
  entityType: "meeting" | "minute" | "action";
  entityId: string;
  message: string;
  createdAt: Iso;
  readAt: Iso | null;
};

/**
 * Riwayat penugasan organisasi pengguna (PRD 19: "simpan histori assignment"). Setiap baris adalah satu
 * penugasan yang pernah berlaku; `endedAt` kosong = masih berlaku. Di demo ini hanya simulasi: produksi
 * membutuhkan riwayat yang tahan lama dan dapat dikueri (keputusan terbuka PD-2).
 */
export type AssignmentHistoryRec = {
  id: string;
  userId: string;
  orgNodeId: string;
  positionId: string;
  startedAt: Iso;
  endedAt: Iso | null;
  /** Pelaku perubahan; null = data awal sebelum riwayat dicatat. */
  changedBy: string | null;
};

/**
 * Catatan tanpa penugasan (PRD 10: action item wajib punya PIC dan deadline "kecuali tugas dinyatakan sebagai
 * catatan tanpa penugasan"). Sengaja BUKAN ActionRec: tidak punya PIC, tenggat, status, atau verifikator, sehingga
 * tidak masuk metrik tindak lanjut. Apakah catatan memenuhi aturan "keputusan wajib punya action item" belum
 * ditetapkan (keputusan terbuka PD-3), karena itu tidak dihitung sebagai tindak lanjut.
 */
export type ActionNoteRec = {
  id: string;
  meetingId: string;
  decisionId: string | null;
  text: string;
  createdBy: string;
  createdAt: Iso;
};

export type AuditChange = { field: string; before?: string | null; after?: string | null };

/** Bentuk mengikuti tabel public.audit_logs (actor, action, object, summary, changes). */
export type AuditRec = {
  id: string;
  at: Iso;
  actorId: string;
  actorName: string;
  actorRole: AppRole | null;
  action: string;
  objectType: string;
  objectId: string | null;
  objectLabel: string;
  summary: string;
  changes: AuditChange[] | null;
  outcome: "berhasil";
  /** Node organisasi yang disentuh kejadian, dicatat saat kejadian (padanan audit_logs.scope_nodes). Kosong = hanya Super Admin Grup dan Auditor. */
  scopeNodes?: string[];
};

/** Tim/komite lintas unit (PRD §6). Tidak memberi hak akses; padanan public.teams + public.team_members. */
export type TeamRec = { id: string; name: string; description: string | null; isActive: boolean; createdBy: string; createdAt: Iso; memberIds: string[] };

/** Penugasan Auditor (PRD §13). Padanan public.audit_viewers. */
export type AuditViewerRec = { userId: string; grantedBy: string; at: Iso };

export type ResponsibleRec = { meetingId: string; userId: string; assignedBy: string | null; createdAt: Iso; /** Penanggung jawab utama (awalnya pembuat). */ isPrimary?: boolean };

export type DemoDb = {
  profiles: Profile[];
  accounts: DemoAccount[];
  orgNodes: OrgNode[];
  positions: Position[];
  /** Daftar jabatan per node; bila kosong diturunkan dari struktur dan penugasan (lihat domain/node-positions.ts). */
  nodePositions?: NodePositionRec[];
  adminScopes?: AdminScopeRec[];
  adminApprovals?: AdminApprovalRec[];
  /** Wakil penyetuju yang ditunjuk CEO (padanan approval_delegates). */
  approvalDelegates?: string[];
  /** Wakil penyetuju per unit (keputusan #12): padanan public.approval_unit_delegates. */
  unitApprovers?: { userId: string; orgNodeId: string; designatedBy: string }[];
  staffTransfers?: StaffTransferRec[];
  /** Hanya uji: mematikan penegakan persetujuan (padanan harness DB `approvals: false`). */
  approvalsOff?: boolean;
  assignments: Assignment[];
  meetingTypes: MeetingType[];
  meetings: MeetingRec[];
  participants: ParticipantRec[];
  agendas: AgendaRec[];
  accessGrants: AccessRec[];
  /** Penanggung jawab rapat (satu-satunya sumber wewenang atas izin akses). Padanan public.meeting_managers. */
  meetingManagers: ResponsibleRec[];
  meetingChanges: MeetingChangeRec[];
  minutes: MinuteRec[];
  minuteVersions: MinuteVersionRec[];
  minuteEvents: MinuteEventRec[];
  actions: ActionRec[];
  actionUpdates: ActionUpdateRec[];
  notifications: NotificationRec[];
  /** Status baca untuk notifikasi turunan (pengingat dan item tertunda) yang tidak punya rekaman sendiri. */
  notificationReads: { userId: string; key: string; at: Iso }[];
  /** Undangan lokal (Mode Demo): pengguna berstatus Diundang. Tidak ada email dan tidak ada pengguna Supabase. */
  pendingInvites?: { userId: string; email: string; at: Iso }[];
  /** Riwayat penugasan simulasi (opsional agar data demo lama tetap valid). */
  assignmentHistory?: AssignmentHistoryRec[];
  /** Catatan tanpa penugasan (opsional agar data demo lama tetap valid). */
  actionNotes?: ActionNoteRec[];
  /** Simulasi keamanan (Mode Demo): TERPISAH dari audit bisnis. Opsional agar data demo lama tetap valid. */
  securityEvents?: SecurityEventRec[];
  securityIncidents?: SecurityIncidentRec[];
  /** Penugasan Auditor (opsional agar data demo lama tetap valid). */
  auditViewers?: AuditViewerRec[];
  /** Tim dan komite (opsional agar data demo lama tetap valid). */
  teams?: TeamRec[];
  /** Saluran notifikasi milik tiap pengguna (PRD §16). Mode Demo hanya menyimpan; tidak ada e-mail/WhatsApp yang dikirim. */
  notificationChannels?: Record<string, { email: boolean; whatsapp: string | null; consentAt: Iso | null }>;
  audit: AuditRec[];
  /** Pencacah deterministik untuk ID baru, nomor rapat, dan jam simulasi. */
  counters: Record<string, number>;
  /** Pengaturan yang dipakai aturan bisnis. */
  settings: { attendanceStatuses: string[]; referenceDate: DateOnly; reviewSlaDays?: number; completionRules?: Record<string, "note_or_evidence" | "evidence_required"> };
};

/** Pelaku sebuah perintah. Identitas = id pengguna, bukan nama. */
export type Actor = { id: string; role: AppRole };

export type CommandError = {
  code: string;
  message: string;
  field?: string;
  /** Perubahan hak akses butuh persetujuan: tindakan dan argumen agar permintaan dapat diajukan otomatis (padanan YP403 di database). */
  approval?: { action: string; args: Record<string, unknown> };
};

/** Hasil seragam perintah bisnis; bentuknya sama dengan pola ActionResult yang sudah dipakai halaman admin. */
export type CommandResult<T = void> =
  | { ok: true; db: DemoDb; data: T }
  | { ok: false; error: CommandError };
