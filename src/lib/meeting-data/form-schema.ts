import { z } from "zod";

import { MIN_REASON, validateMeetingFields, type MeetingFieldErrors } from "@/domain/validation";
import type { DbClassification, DbMode } from "@/lib/meeting-data/write";

/**
 * Isian formulir rapat Produksi (React Hook Form) dan skema Zod-nya (PRD §11).
 *
 * Aturan bisnis TIDAK ditulis ulang: skema memanggil validateMeetingFields (aturan yang sama dengan Mode Demo) dan memetakan
 * setiap galat ke kunci logisnya (title, unitId, startTime, leader, agenda, reason, …), sehingga pesan, urutan fokus, dan
 * perilaku tetap sama. Bentuk data yang dikirim ke server divalidasi lagi oleh meetingWriteSchema (write.ts).
 */

export type MeetingFormAgenda = { key: number; topic: string; ownerId: string; duration: string };

export type MeetingFormValues = {
  title: string;
  purpose: string;
  typeCode: string;
  unitId: string;
  subId: string;
  classification: DbClassification;
  mode: DbMode;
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
  agenda: MeetingFormAgenda[];
  reason: string;
};

/** Nilai awal rapat yang diubah (null = rapat baru). Perubahan jadwal, tempat, atau klasifikasi wajib beralasan. */
export type MeetingFormInitial = { date: string; start: string; end: string; mode: DbMode; location: string; link: string; classification: DbClassification } | null;

export function needsChangeReason(v: MeetingFormValues, init: MeetingFormInitial): boolean {
  if (!init) return false;

  const end = v.endMode === "open" ? "" : v.end;

  return v.date !== init.date || v.start !== init.start || end !== init.end || v.mode !== init.mode || v.location.trim() !== init.location || v.link.trim() !== init.link || v.classification !== init.classification;
}

export function meetingFieldErrors(v: MeetingFormValues, init: MeetingFormInitial): MeetingFieldErrors {
  const errors: MeetingFieldErrors = validateMeetingFields({
    title: v.title,
    orgNodeId: v.unitId,
    date: v.date,
    startTime: v.start,
    endTime: v.endMode === "open" ? "" : v.end,
    endMode: v.endMode,
    mode: v.mode,
    location: v.location,
    link: v.link,
    leaderId: v.leaderId,
    agendaTopics: v.agenda.map((a) => a.topic),
  });

  if (needsChangeReason(v, init) && v.reason.trim().length < MIN_REASON) errors.reason = "Alasan perubahan wajib diisi (minimal 5 karakter).";

  return errors;
}

export function meetingFormSchema(init: MeetingFormInitial) {
  return z.custom<MeetingFormValues>((value) => typeof value === "object" && value !== null).superRefine((v, ctx) => {
    for (const [key, message] of Object.entries(meetingFieldErrors(v, init))) {
      if (message) ctx.addIssue({ code: "custom", path: [key], message });
    }
  });
}
