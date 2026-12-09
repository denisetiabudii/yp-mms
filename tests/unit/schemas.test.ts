import { describe, expect, it } from "vitest";

import { attachmentLimitsInput, handoffSubmitInput, minuteTemplateInput, registerAttachmentInput, tempAccessDecisionInput, tempAccessRequestInput, uuid } from "@/lib/schemas";

const ID = "00000000-0000-4000-8000-000000000001";

describe("server-boundary schemas (Zod, PRD §11)", () => {
  it("accepts only real UUIDs", () => {
    expect(uuid.safeParse(ID).success).toBe(true);
    for (const bad of ["", "abc", "00000000-0000-4000-8000-00000000000", `${ID}x`, "'; drop table x; --", 7, null]) expect(uuid.safeParse(bad).success, String(bad)).toBe(false);
  });

  it("validates attachment registration input shape and size", () => {
    expect(registerAttachmentInput.safeParse({ path: `m/${ID}/u-a.pdf`, name: "a.pdf", mime: "application/pdf", size: 10 }).success).toBe(true);
    expect(registerAttachmentInput.safeParse({ path: "short", name: "a.pdf", mime: "x", size: 10 }).success).toBe(false);
    expect(registerAttachmentInput.safeParse({ path: `m/${ID}/u-a.pdf`, name: "", mime: "x", size: 10 }).success).toBe(false);
    expect(registerAttachmentInput.safeParse({ path: `m/${ID}/u-a.pdf`, name: "a", mime: "x", size: -1 }).success).toBe(false);
    expect(registerAttachmentInput.safeParse({ path: `m/${ID}/u-a.pdf`, name: "a", mime: "x", size: 1.5 }).success).toBe(false);
    expect(registerAttachmentInput.safeParse({ path: `m/${ID}/u-a.pdf`, name: "a", mime: "x", size: 1e12 }).success).toBe(false);
  });

  it("validates hand-off, access request and decision inputs against the documented limits", () => {
    expect(handoffSubmitInput.safeParse({ draftId: ID, note: "x".repeat(300) }).success).toBe(true);
    expect(handoffSubmitInput.safeParse({ draftId: ID, note: "x".repeat(301) }).success).toBe(false);
    expect(tempAccessRequestInput.safeParse({ meetingId: ID, reason: "  abc  " }).success, "reason trimmed below 5").toBe(false);
    expect(tempAccessRequestInput.safeParse({ meetingId: ID, reason: "alasan jelas" }).success).toBe(true);
    for (const hours of [0, 73, 1.5, NaN]) expect(tempAccessDecisionInput.safeParse({ id: ID, approve: true, hours }).success, String(hours)).toBe(false);
    for (const hours of [1, 24, 72]) expect(tempAccessDecisionInput.safeParse({ id: ID, approve: true, hours }).success, String(hours)).toBe(true);
    expect(tempAccessDecisionInput.safeParse({ id: ID, approve: "yes", hours: 4 }).success).toBe(false);
  });

  it("validates attachment limits and template text before they reach the database", () => {
    expect(attachmentLimitsInput.safeParse({ maxMb: 10, types: ["pdf", ".PNG"] }).success).toBe(true);
    expect(attachmentLimitsInput.safeParse({ maxMb: 0, types: ["pdf"] }).success).toBe(false);
    expect(attachmentLimitsInput.safeParse({ maxMb: 51, types: ["pdf"] }).success).toBe(false);
    expect(attachmentLimitsInput.safeParse({ maxMb: 10, types: [] }).success).toBe(false);
    expect(attachmentLimitsInput.safeParse({ maxMb: 10, types: ["p d f"] }).success).toBe(false);
    expect(minuteTemplateInput.safeParse({ typeId: ID, hint: "x".repeat(400), outline: "y".repeat(600) }).success).toBe(true);
    expect(minuteTemplateInput.safeParse({ typeId: ID, hint: "x".repeat(401), outline: "" }).success).toBe(false);
  });
});

describe("legacy server actions now validate through Zod (A3)", () => {
  it("action items: create, progress, verify, reassign, cancel, note", async () => {
    const { actionCreateInput, actionProgressInput, actionVerifyInput, actionReassignInput, actionCancelInput, actionNoteInput } = await import("@/lib/schemas");
    const create = { requestId: ID, title: "Susun laporan", meetingId: null, decisionId: "kep-1", picId: ID, supporterIds: [], expectedResult: "", verifierId: ID, priority: "Normal" };

    expect(actionCreateInput.safeParse(create).success).toBe(true);
    expect(actionCreateInput.safeParse({ ...create, priority: "Sedang" }).success).toBe(false);
    expect(actionCreateInput.safeParse({ ...create, decisionId: "kep 1; drop" }).success).toBe(false);
    expect(actionCreateInput.safeParse({ ...create, supporterIds: Array.from({ length: 51 }, () => ID) }).success).toBe(false);
    expect(actionProgressInput.safeParse({ actionId: ID, version: 1, done: false, progress: 50, note: "", obstacle: "", evidence: "" }).success).toBe(true);
    expect(actionProgressInput.safeParse({ actionId: ID, version: 0, done: false, progress: 50, note: "", obstacle: "", evidence: "" }).success).toBe(false);
    expect(actionProgressInput.safeParse({ actionId: ID, version: 1, done: false, progress: Number.NaN, note: "", obstacle: "", evidence: "" }).success).toBe(false);
    expect(actionVerifyInput.safeParse({ actionId: ID, version: 2, decision: "approve", note: "" }).success).toBe(false);
    expect(actionReassignInput.safeParse({ actionId: ID, version: 2, picId: "x", reason: "Ganti" }).success).toBe(false);
    expect(actionCancelInput.safeParse({ actionId: ID, version: 2, reason: "x".repeat(4001) }).success).toBe(false);
    expect(actionNoteInput.safeParse({ meetingId: ID, decisionId: null, text: "Catatan" }).success).toBe(true);
  });

  it("meetings: one Zod schema, the same Indonesian messages as before", async () => {
    const { validateMeetingWrite, meetingWriteSchema } = await import("@/lib/meeting-data/write");
    const ok = { title: "Rapat", typeCode: "rutin", orgNodeId: ID, classification: "internal", mode: "luring", startsAt: "2026-12-10T09:00:00+07:00", endsAt: null, leaderId: ID, participantIds: [], agenda: [{ topic: "Pembukaan" }] } as const;

    expect(meetingWriteSchema.safeParse(ok).success).toBe(true);
    expect(validateMeetingWrite({ ...ok, participantIds: [], agenda: [] })).toBe("Minimal satu agenda harus diisi.");
    expect(validateMeetingWrite({ ...ok, participantIds: [], agenda: [...ok.agenda], endsAt: "2026-12-10T08:00:00+07:00" })).toBe("Waktu selesai harus setelah waktu mulai.");
  });
});
