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
};

export type Position = { id: string; name: string; isActive: boolean };

export type Assignment = {
  id: string;
  userId: string;
  orgNodeId: string;
  positionId: string;
  /** Label jabatan khusus tampilan (data awal lama); bila ada, menggantikan nama jabatan. Bukan dasar hak akses. */
  positionLabel?: string;
};

export type MeetingType = { id: string; name: string };

export type MeetingRec = {
  id: string;
  /** Nomor rapat yang dapat dibaca manusia; dibuat saat penjadwalan. */
  number: string | null;
  title: string;
  purpose: string | null;
  meetingTypeId: string;
  orgNodeId: string;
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
};

export type MinuteContentRec = {
  agendaNotes: { agendaOrder: number; discussion: string }[];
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
  deadline: DateOnly;
  priority: Priority;
  status: ActionStatus;
  progress: number;
  expectedResult: string;
  verifierId: string;
  completedAt: DateOnly | null;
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

/** Jenis notifikasi; sama dengan yang sudah dipakai UI (src/lib/notifications.ts). */
export type NotificationKind =
  | "undangan"
  | "pengingat"
  | "dibatalkan"
  | "notulen-review"
  | "notulen-revisi"
  | "notulen-disetujui"
  | "tugas-baru"
  | "deadline"
  | "terlambat"
  | "verifikasi"
  | "tugas-selesai";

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
};

export type DemoDb = {
  profiles: Profile[];
  accounts: DemoAccount[];
  orgNodes: OrgNode[];
  positions: Position[];
  assignments: Assignment[];
  meetingTypes: MeetingType[];
  meetings: MeetingRec[];
  participants: ParticipantRec[];
  agendas: AgendaRec[];
  accessGrants: AccessRec[];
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
  audit: AuditRec[];
  /** Pencacah deterministik untuk ID baru, nomor rapat, dan jam simulasi. */
  counters: Record<string, number>;
  /** Pengaturan yang dipakai aturan bisnis. */
  settings: { attendanceStatuses: string[]; referenceDate: DateOnly };
};

/** Pelaku sebuah perintah. Identitas = id pengguna, bukan nama. */
export type Actor = { id: string; role: AppRole };

export type CommandError = { code: string; message: string; field?: string };

/** Hasil seragam perintah bisnis; bentuknya sama dengan pola ActionResult yang sudah dipakai halaman admin. */
export type CommandResult<T = void> =
  | { ok: true; db: DemoDb; data: T }
  | { ok: false; error: CommandError };
