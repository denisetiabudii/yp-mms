import { describe, expect, it } from "vitest";

import { routeAccess } from "@/lib/auth/route-access";
import { isBlankDraft, parseMeetingDraft } from "@/lib/work-drafts/model";

describe("work drafts: restored content is never trusted", () => {
  it("rebuilds the payload field by field, drops unknown keys and wrong types, and caps sizes", () => {
    const parsed = parseMeetingDraft({
      title: "Rapat", purpose: 5, unknown: "<script>", endMode: "open", participantIds: ["a", 7, "b"],
      agenda: [{ topic: "T", ownerId: 1, duration: "30", extra: true }, null], location: "x".repeat(1000),
    })!;

    expect(parsed.title).toBe("Rapat");
    expect(parsed.purpose).toBe("");
    expect(parsed).not.toHaveProperty("unknown");
    expect(parsed.endMode).toBe("open");
    expect(parsed.participantIds).toEqual(["a", "b"]);
    expect(parsed.agenda).toEqual([{ topic: "T", ownerId: "", duration: "30" }, { topic: "", ownerId: "", duration: "" }]);
    expect(parsed.location).toHaveLength(300);
  });

  it("rejects non-objects", () => {
    for (const bad of [null, undefined, "x", 3, [], [1]]) expect(parseMeetingDraft(bad)).toBeNull();
  });

  it("an untouched form is blank and is not saved; any real input is not blank", () => {
    const blank = parseMeetingDraft({})!;

    expect(isBlankDraft(blank)).toBe(true);
    expect(isBlankDraft({ ...blank, title: "  " })).toBe(true);
    expect(isBlankDraft({ ...blank, title: "Rapat" })).toBe(false);
    expect(isBlankDraft({ ...blank, agenda: [{ topic: "Agenda", ownerId: "", duration: "" }] })).toBe(false);
  });
});

describe("temporary access request page stays inside the administrative area", () => {
  it("only the Super Admin may open it; every other role gets 403 before any page code", () => {
    expect(routeAccess("/users/access-requests", "super_admin")).toBe("allow");

    for (const role of ["ceo", "direktur_unit", "manager", "kepala_divisi", "notulis", "staff", "pimpinan_rapat"] as const) expect(routeAccess("/users/access-requests", role), role).toBe("forbidden");
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { HANDOFF_STATUS_LABEL } from "@/lib/work-drafts/model";

describe("manager hand-off keeps authority with the manager", () => {
  const actions = readFileSync(join(process.cwd(), "src/app/(dashboard)/work-drafts/actions.ts"), "utf8");
  const handoffPart = actions.slice(actions.indexOf("HANDOFF_ERRORS"));

  it("labels every status the database can hold", () => {
    expect(Object.keys(HANDOFF_STATUS_LABEL).sort()).toEqual(["accepted", "expired", "rejected", "submitted", "withdrawn"]);
  });

  it("the actions send only an id and a short note; the draft content never travels through the client or is applied by the app", () => {
    expect(handoffPart).not.toMatch(/payload/);
    expect(handoffPart).toContain('rpc("handoff_accept"');
    expect(handoffPart).toContain('rpc("handoff_submit"');
    expect(handoffPart).not.toMatch(/meeting_save|meeting_create|\.from\("meetings"\)/); // saving stays in the normal edit form, with the manager's own authority
  });

  it("accepting opens the normal edit form on the manager's own copy", () => {
    const row = readFileSync(join(process.cwd(), "src/components/work/pending-work-actions.tsx"), "utf8");

    expect(row).toContain("router.push(`/meetings/${meetingId}/edit?draft=${r.draftId}`)");
  });
});
