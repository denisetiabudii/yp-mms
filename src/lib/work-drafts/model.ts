/**
 * Pekerjaan belum selesai yang disimpan di server (work_drafts, migrasi 20261213000000). Bagian murni: bentuk data, pembersihan
 * isi yang dipulihkan, dan pesan. Isi draf hanya dapat dibaca pemiliknya; judul daftar bersifat generik (tidak memuat isi).
 */
export const DRAFT_RETENTION_DAYS = 30;
export const DRAFT_AUTOSAVE_MS = 1500;

export type DraftKind = "meeting_new" | "meeting_edit";

export type DraftSummary = {
  id: string;
  kind: DraftKind;
  subjectId: string | null;
  label: string;
  version: number;
  updatedAt: string;
  expiresAt: string;
  /** false: materi pokoknya tidak lagi dapat dibuka pemilik (mis. perannya berubah); lanjutkan perlu akses. */
  accessible: boolean;
};

export const DRAFT_LABEL: Record<DraftKind, string> = { meeting_new: "Rapat baru (draf)", meeting_edit: "Perubahan rapat (draf)" };

/** Kolom formulir rapat yang disimpan. Hanya string, boolean, dan daftar sederhana; selain itu dibuang saat dipulihkan. */
export type MeetingDraftPayload = {
  title: string;
  purpose: string;
  typeCode: string;
  unitId: string;
  subId: string;
  classification: string;
  mode: string;
  location: string;
  link: string;
  date: string;
  start: string;
  end: string;
  endMode: "fixed" | "open";
  leaderId: string;
  notetakerId: string;
  moderatorId: string;
  participantIds: string[];
  agenda: { topic: string; ownerId: string; duration: string }[];
  reason: string;
};

const STRING_KEYS = ["title", "purpose", "typeCode", "unitId", "subId", "classification", "mode", "location", "link", "date", "start", "end", "leaderId", "notetakerId", "moderatorId", "reason"] as const;
const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** Isi dari server dianggap tidak tepercaya: dibentuk ulang field demi field. null bila bukan objek. */
export function parseMeetingDraft(raw: unknown): MeetingDraftPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  const source = raw as Record<string, unknown>;
  const out = {} as Record<string, unknown>;

  for (const key of STRING_KEYS) out[key] = str(source[key], key === "purpose" || key === "reason" ? 2000 : 300);
  out.endMode = source.endMode === "open" ? "open" : "fixed";
  out.participantIds = Array.isArray(source.participantIds) ? source.participantIds.filter((v): v is string => typeof v === "string").slice(0, 500).map((v) => v.slice(0, 40)) : [];
  out.agenda = Array.isArray(source.agenda)
    ? source.agenda.slice(0, 50).map((a) => {
        const row = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;

        return { topic: str(row.topic, 300), ownerId: str(row.ownerId, 40), duration: str(row.duration, 10) };
      })
    : [];

  return out as MeetingDraftPayload;
}

/** Draf yang masih kosong (tidak ada yang diisi) tidak perlu disimpan. */
export function isBlankDraft(payload: MeetingDraftPayload): boolean {
  return !payload.title.trim() && !payload.purpose.trim() && !payload.location.trim() && !payload.link.trim() && payload.participantIds.length === 0
    && !payload.agenda.some((a) => a.topic.trim()) && !payload.leaderId && !payload.notetakerId && !payload.moderatorId;
}

export type AccessRequestRow = {
  id: string;
  requesterId: string;
  requesterName: string;
  requesterRole: string;
  meetingRef: string;
  reason: string;
  status: "requested" | "approved" | "rejected" | "revoked" | "expired";
  requestedAt: string;
  expiresAt: string | null;
};

export const ACCESS_STATUS_LABEL: Record<AccessRequestRow["status"], string> = {
  requested: "Menunggu keputusan",
  approved: "Disetujui",
  rejected: "Ditolak",
  revoked: "Dicabut",
  expired: "Berakhir",
};

export const ACCESS_HOUR_CHOICES = [1, 4, 24, 72] as const;

export type HandoffInboxRow = { id: string; meetingId: string; meetingTitle: string; fromName: string; note: string | null; createdAt: string };
export type HandoffStatus = "submitted" | "accepted" | "rejected" | "withdrawn" | "expired";
export type MyHandoff = { id: string; meetingId: string; status: HandoffStatus; createdAt: string; decidedAt: string | null; decisionNote: string | null };

export const HANDOFF_STATUS_LABEL: Record<HandoffStatus, string> = {
  submitted: "Diserahkan, menunggu pengelola rapat",
  accepted: "Diterima pengelola rapat",
  rejected: "Ditolak pengelola rapat",
  withdrawn: "Ditarik",
  expired: "Berakhir tanpa keputusan",
};

export type AccountNotice = { id: string; kind: string; message: string; createdAt: string };
