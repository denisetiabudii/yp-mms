import { describe, expect, it } from "vitest";

import { inviteFieldErrors, inviteFormSchema, type InviteFormValues } from "@/lib/invite-form-schema";
import { meetingFieldErrors, meetingFormSchema, needsChangeReason, type MeetingFormValues } from "@/lib/meeting-data/form-schema";

/** React Hook Form + Zod (PRD §11): the schemas reuse the existing business rules, so messages and keys stay the same. */
const ID = "00000000-0000-4000-8000-000000000001";
const meeting: MeetingFormValues = {
  title: "Rapat Evaluasi", purpose: "", typeCode: "rutin", unitId: ID, subId: "", classification: "internal", mode: "luring", location: "Ruang A", link: "",
  date: "2026-12-10", start: "09:00", end: "10:00", endMode: "fixed", leaderId: ID, notetakerId: "", moderatorId: "", participantIds: [],
  agenda: [{ key: 1, topic: "Pembukaan", ownerId: "", duration: "" }], reason: "",
};
const init = { date: "2026-12-10", start: "09:00", end: "10:00", mode: "luring" as const, location: "Ruang A", link: "", classification: "internal" as const };

describe("meeting form schema", () => {
  it("accepts a valid meeting and reports the same logical keys as the Demo rules", () => {
    expect(meetingFormSchema(null).safeParse(meeting).success).toBe(true);

    const errors = meetingFieldErrors({ ...meeting, title: "", leaderId: "", agenda: [{ key: 1, topic: "", ownerId: "", duration: "" }] }, null);

    expect(Object.keys(errors).sort()).toEqual(["agenda", "leader", "title"]);
  });

  it("a change reason is required only when an EXISTING meeting's schedule, place or classification changes", () => {
    const moved = { ...meeting, date: "2026-12-11" };

    expect(needsChangeReason(moved, init)).toBe(true);
    expect(meetingFieldErrors(moved, init).reason).toMatch(/Alasan perubahan/);
    expect(meetingFieldErrors({ ...moved, reason: "Narasumber berhalangan" }, init).reason).toBeUndefined();
    // New meeting (also a restored new-meeting draft): never asks for a reason.
    expect(needsChangeReason(moved, null)).toBe(false);
    expect(meetingFieldErrors(moved, null).reason).toBeUndefined();
  });

  it("issues carry the field key, which React Hook Form uses as the error path", () => {
    const result = meetingFormSchema(null).safeParse({ ...meeting, title: "" });

    expect(result.success).toBe(false);
    expect(result.success ? [] : result.error.issues.map((i) => i.path.join("."))).toContain("title");
  });
});

describe("invite form schema", () => {
  const valid: InviteFormValues = { name: "Budi Santoso", email: "budi@contoh.org", employeeNo: "", role: "staff", rows: [{ key: 1, orgNodeId: ID, positionId: ID }] };

  it("accepts a complete invitation", () => {
    expect(inviteFormSchema.safeParse(valid).success).toBe(true);
  });

  it("reports an incomplete assignment row separately, and keeps the server rule messages", () => {
    expect(inviteFieldErrors({ ...valid, rows: [...valid.rows, { key: 2, orgNodeId: ID, positionId: "" }] }).items).toMatch(/Lengkapi unit dan jabatan/);
    expect(inviteFieldErrors({ ...valid, email: "bukan-email" }).email).toMatch(/Format email/);
    expect(inviteFieldErrors({ ...valid, rows: [] }).items).toMatch(/Minimal satu penugasan/);
  });
});
