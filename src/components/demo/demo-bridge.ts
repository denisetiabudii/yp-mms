import type { MeetingInput } from "@/domain/commands/meetings";
import type { Classification, MeetingMode } from "@/domain/types";
import type { Person } from "@/components/auth/data-source";
import type { MeetingFormPayload } from "@/app/(dashboard)/meetings/new/new-meeting-form";

/**
 * Jembatan antara isian formulir (yang menampilkan nama) dan perintah domain (yang memakai ID).
 * Nama hanya dicari di direktori demo pada batas UI ini; nama pengguna demo dijaga unik oleh seed dan
 * perintah admin, jadi pencocokan tidak ambigu. Perintah domain sendiri tidak pernah menerima nama.
 */
export function idByName(people: readonly Person[], name: string): string | null {
  if (!name) return null;

  const matches = people.filter((p) => p.name === name);

  return matches.length === 1 ? matches[0].id : null;
}

export function meetingPayloadToInput(people: readonly Person[], payload: MeetingFormPayload): MeetingInput {
  return {
    title: payload.title,
    purpose: payload.purpose,
    meetingTypeId: payload.typeId,
    orgNodeId: payload.departmentId || payload.unitId,
    classification: payload.classification.toLowerCase() as Classification,
    mode: payload.mode.toLowerCase() as MeetingMode,
    location: payload.location,
    meetingUrl: payload.link,
    date: payload.date,
    startTime: payload.startTime,
    endTime: payload.endMode === "open" ? "" : payload.endTime,
    endMode: payload.endMode,
    leaderId: idByName(people, payload.leader) ?? "",
    notetakerId: idByName(people, payload.notetaker),
    moderatorId: idByName(people, payload.moderator),
    participantIds: payload.participantIds,
    agenda: payload.agenda
      .filter((a) => a.topic.trim())
      .map((a) => ({ topic: a.topic, ownerId: idByName(people, a.owner), durationMinutes: a.duration.trim() ? Number(a.duration) : null })),
    reason: payload.reason,
  };
}
