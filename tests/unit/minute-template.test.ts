import { describe, expect, it } from "vitest";

import { applyOutline, parseTemplate } from "@/lib/minute-template";
import type { Minute } from "@/lib/minutes";

const blank = (status: Minute["status"], discussion = ""): Minute => ({ meetingId: "m", status, content: { agendaNotes: [{ agendaOrder: 1, discussion }, { agendaOrder: 2, discussion: "sudah ada" }], conclusion: "", obstacles: "", recommendations: "", decisions: [] }, versions: [], events: [] });

describe("minute templates per meeting type (FR-019)", () => {
  it("rebuilds the database template field by field and ignores anything else", () => {
    const t = parseTemplate({ hint: "Petunjuk", outline: { discussion: "Kerangka", script: "<x>" }, placeholders: { conclusion: "Isi kesimpulan", password: "x", issues: 5 }, extra: true });

    expect(t).toEqual({ hint: "Petunjuk", outline: { discussion: "Kerangka" }, placeholders: { conclusion: "Isi kesimpulan" } });
    for (const bad of [null, undefined, "x", 3, [], [1]]) expect(parseTemplate(bad)).toEqual({});
    expect(parseTemplate({ hint: "x".repeat(900) }).hint).toHaveLength(400);
  });

  it("fills the outline only into a minute that was never saved and only into empty discussions", () => {
    const t = parseTemplate({ outline: { discussion: "Kerangka" } });
    const fresh = applyOutline(blank("Belum dibuat"), t);

    expect(fresh.content.agendaNotes.map((n) => n.discussion)).toEqual(["Kerangka", "sudah ada"]);
    expect(applyOutline(blank("Draf"), t).content.agendaNotes[0].discussion, "an existing draft is never touched").toBe("");
    expect(applyOutline(blank("Disetujui"), t).content.agendaNotes[0].discussion).toBe("");
    expect(applyOutline(blank("Belum dibuat"), {}).content.agendaNotes[0].discussion, "no template, no change").toBe("");
  });
});

import { isMinuteComplete } from "@/lib/minutes";

describe("PRD 14.3 complete minutes are separate from approved ones", () => {
  const minute = (status: Minute["status"], over: Partial<Minute["content"]> = {}): Pick<Minute, "status" | "content"> => ({
    status, content: { agendaNotes: [{ agendaOrder: 1, discussion: "Dibahas" }], conclusion: "Selesai", obstacles: "", recommendations: "", decisions: [{ id: "d1", text: "Putusan", basis: "", needsAction: true, category: "", ownerId: "" } as never], ...over },
  });

  it("requires a saved minute with every agenda discussed, a conclusion and worded decisions", () => {
    expect(isMinuteComplete(minute("Draf"))).toBe(true);
    expect(isMinuteComplete(minute("Disetujui"))).toBe(true);
    expect(isMinuteComplete(undefined)).toBe(false);
    expect(isMinuteComplete(minute("Belum dibuat"))).toBe(false);
    expect(isMinuteComplete(minute("Draf", { conclusion: "  " }))).toBe(false);
    expect(isMinuteComplete(minute("Draf", { agendaNotes: [{ agendaOrder: 1, discussion: "x" }, { agendaOrder: 2, discussion: "" }] }))).toBe(false);
    expect(isMinuteComplete(minute("Draf", { agendaNotes: [] }))).toBe(false);
    expect(isMinuteComplete(minute("Draf", { decisions: [{ id: "d", text: "", basis: "", needsAction: false, category: "", ownerId: "" } as never] }))).toBe(false);
  });
});
