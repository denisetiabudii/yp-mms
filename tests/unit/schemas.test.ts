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
