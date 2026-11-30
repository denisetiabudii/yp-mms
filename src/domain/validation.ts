/**
 * Validasi domain yang dipakai bersama oleh formulir UI dan perintah bisnis (satu aturan, satu tempat).
 * Pesan dalam Bahasa Indonesia. Aturan bersumber dari PRD bagian 10 dan formulir rapat yang sudah ada.
 */

export type MeetingFieldKey =
  | "title"
  | "unitId"
  | "date"
  | "startTime"
  | "endTime"
  | "location"
  | "leader"
  | "agenda"
  | "link"
  | "reason";

export type MeetingFieldErrors = Partial<Record<MeetingFieldKey, string>>;

export const MIN_REASON = 5;

export type MeetingFields = {
  title: string;
  orgNodeId: string;
  date: string;
  startTime: string;
  endTime: string;
  /** Default "fixed". "open" = Sampai Selesai: jam selesai tidak diminta dan diabaikan. */
  endMode?: "fixed" | "open";
  mode: "luring" | "daring" | "hibrida";
  location: string;
  link: string;
  leaderId: string;
  agendaTopics: string[];
};

/** PRD 10: judul, unit, tanggal, pimpinan, dan minimal satu agenda wajib; luring perlu lokasi, daring perlu tautan. */
export function validateMeetingFields(f: MeetingFields): MeetingFieldErrors {
  const errors: MeetingFieldErrors = {};

  if (!f.title.trim()) errors.title = "Judul rapat wajib diisi.";
  else if (f.title.trim().length < 3) errors.title = "Judul rapat minimal 3 karakter.";
  else if (f.title.trim().length > 200) errors.title = "Judul rapat maksimal 200 karakter.";

  if (!f.orgNodeId) errors.unitId = "Pilih unit penyelenggara.";
  if (!f.date) errors.date = "Tanggal rapat wajib diisi.";
  if (!f.startTime) errors.startTime = "Waktu mulai wajib diisi.";
  if ((f.endMode ?? "fixed") === "fixed") {
    if (!f.endTime) errors.endTime = "Waktu selesai wajib diisi, atau pilih \"Sampai Selesai\".";
    else if (f.startTime && f.endTime <= f.startTime) errors.endTime = "Waktu selesai harus setelah waktu mulai.";
  }

  if (f.mode !== "daring" && !f.location.trim()) errors.location = "Lokasi wajib diisi untuk rapat luring/hibrida.";
  else if (f.location.trim().length > 200) errors.location = "Lokasi maksimal 200 karakter.";

  if (f.mode !== "luring" && !f.link.trim()) errors.link = "Tautan rapat wajib diisi untuk rapat daring/hibrida.";
  else if (f.link.trim() && !/^https?:\/\/\S+$/i.test(f.link.trim())) errors.link = "Tautan harus diawali http:// atau https://.";
  else if (f.link.trim().length > 500) errors.link = "Tautan maksimal 500 karakter.";

  if (!f.leaderId) errors.leader = "Pimpinan rapat wajib dipilih.";
  if (!f.agendaTopics.some((topic) => topic.trim())) errors.agenda = "Minimal satu agenda harus diisi.";
  else if (f.agendaTopics.some((topic) => topic.trim() && (topic.trim().length < 2 || topic.trim().length > 200))) {
    errors.agenda = "Topik agenda harus 2-200 karakter.";
  }

  return errors;
}

/** Alasan wajib (minimal 5 karakter) untuk perubahan jadwal/klasifikasi dan pembatalan. */
export function validateReason(reason: string | undefined | null, label = "Alasan"): string | null {
  return (reason ?? "").trim().length >= MIN_REASON ? null : `${label} wajib diisi (minimal ${MIN_REASON} karakter).`;
}

/** Urutan pertama menurut urutan kolom formulir: dipakai agar pesan yang dikembalikan konsisten. */
export const MEETING_FIELD_ORDER: MeetingFieldKey[] = ["title", "unitId", "date", "startTime", "endTime", "location", "link", "leader", "agenda", "reason"];

export function firstMeetingError(errors: MeetingFieldErrors): { field: MeetingFieldKey; message: string } | null {
  for (const field of MEETING_FIELD_ORDER) {
    const message = errors[field];

    if (message) return { field, message };
  }

  return null;
}
