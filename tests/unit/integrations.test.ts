import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { googleCalendarUrl, meetingIcs, type CalendarMeeting } from "@/lib/integrations/calendar";
import { meetingShareText, whatsappShareUrl } from "@/lib/integrations/whatsapp-link";

const base: CalendarMeeting = { id: "00000000-0000-4000-8000-000000000001", title: "Rapat Evaluasi, Program; Q4", classification: "Internal", startsAt: "2026-12-10T09:00:00+07:00", endsAt: "2026-12-10T11:00:00+07:00", location: "Ruang A", appUrl: "https://contoh.test/meetings/1" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("calendar without credentials (.ics and Google Calendar template)", () => {
  it("writes a valid VEVENT in UTC with escaped text and CRLF line ends", () => {
    const ics = meetingIcs(base, new Date("2026-12-07T00:00:00Z"));

    expect(ics).toContain("BEGIN:VEVENT\r\n");
    expect(ics).toContain("DTSTART:20261210T020000Z");
    expect(ics).toContain("DTEND:20261210T040000Z");
    expect(ics).toContain("SUMMARY:Rapat Evaluasi\\, Program\\; Q4");
    expect(ics).toContain("UID:00000000-0000-4000-8000-000000000001@yp-mms");
    expect(ics.split("\r\n").every((l) => Buffer.byteLength(l, "utf8") <= 75)).toBe(true);
  });

  it("open-ended meetings get one hour; confidential meetings carry no title or location", () => {
    const secret = meetingIcs({ ...base, classification: "Rahasia", endsAt: null });

    expect(secret).toContain("DTEND:20261210T030000Z");
    expect(secret).toContain("SUMMARY:Rapat Rahasia");
    expect(secret).not.toMatch(/Evaluasi|Ruang A/);
    expect(googleCalendarUrl({ ...base, classification: "Rahasia" })).not.toMatch(/Evaluasi|Ruang/);
    expect(googleCalendarUrl(base)).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=Rapat\+Evaluasi/);
  });

  it("WhatsApp click-to-chat link encodes the text", () => {
    expect(whatsappShareUrl("Rapat & agenda")).toBe("https://wa.me/?text=Rapat%20%26%20agenda");
  });

  it("the shared message carries the title and place only for Umum meetings; the link itself never carries access", () => {
    const m = { title: "Evaluasi Anggaran", date: "2026-12-21", startTime: "09:00", location: "Ruang Rapat 2" };
    const url = "https://yp-mms.vercel.app/meetings/abc";

    expect(meetingShareText({ ...m, classification: "Umum" }, url)).toMatch(/Evaluasi Anggaran.*Ruang Rapat 2/);
    for (const classification of ["Internal", "Rahasia"]) {
      const text = meetingShareText({ ...m, classification }, url);

      expect(text).not.toMatch(/Evaluasi|Anggaran|Ruang/);
      expect(text).toContain(url);
      expect(text).toMatch(/perlu masuk dan memiliki akses/);
    }
  });
});

describe("env-gated adapters do nothing without configuration", () => {
  it("e-mail, WhatsApp and AI are off by default and never call the network", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { sendEmail, emailConfigured } = await import("@/lib/integrations/email");
    const { sendWhatsAppText, whatsappConfigured } = await import("@/lib/integrations/whatsapp");
    const { draftConclusion, aiConfigured } = await import("@/lib/integrations/ai");

    vi.stubEnv("EMAIL_PROVIDER", ""); vi.stubEnv("RESEND_API_KEY", ""); vi.stubEnv("WHATSAPP_TOKEN", ""); vi.stubEnv("AI_ASSISTANT_ENABLED", ""); vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect([emailConfigured(), whatsappConfigured(), aiConfigured()]).toEqual([false, false, false]);
    expect(await sendEmail({ to: ["a@b.co"], subject: "x", text: "y" })).toEqual({ sent: 0, reason: "not_configured" });
    expect(await sendWhatsAppText("6281234567890", "x")).toEqual({ sent: false, reason: "not_configured" });
    expect(await draftConclusion({ classification: "Umum", title: "R", agenda: [{ topic: "A", discussion: "B" }], decisions: [], obstacles: "", recommendations: "" })).toEqual({ ok: false, reason: "not_configured" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("AI never sends a confidential meeting, even when configured", async () => {
    const { draftConclusion, minuteToPrompt } = await import("@/lib/integrations/ai");

    vi.stubEnv("AI_ASSISTANT_ENABLED", "true"); vi.stubEnv("ANTHROPIC_API_KEY", "uji-bukan-kunci");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    expect(await draftConclusion({ classification: "Rahasia", title: "R", agenda: [{ topic: "A", discussion: "B" }], decisions: [], obstacles: "", recommendations: "" })).toEqual({ ok: false, reason: "confidential" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(minuteToPrompt({ classification: "Umum", title: "R", agenda: [{ topic: "Anggaran", discussion: "Dibahas" }], decisions: [{ text: "Setuju", basis: "" }], obstacles: "", recommendations: "" })).toContain("Agenda 1 — Anggaran");
  });

  it("e-mail validates recipients and sends one request per address when configured", async () => {
    const { sendEmail } = await import("@/lib/integrations/email");

    vi.stubEnv("EMAIL_PROVIDER", "resend"); vi.stubEnv("RESEND_API_KEY", "uji-bukan-kunci"); vi.stubEnv("EMAIL_FROM", "YP-MMS <noreply@contoh.test>");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));

    expect(await sendEmail({ to: ["A@contoh.test", "a@contoh.test", "bukan-email"], subject: "Undangan", text: "Isi" })).toEqual({ sent: 1 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)).to).toEqual(["a@contoh.test"]);
  });
});

describe("AI assistant through Groq", () => {
  const minute = { classification: "Internal" as const, title: "Rapat", agenda: [{ topic: "A", discussion: "Dibahas anggaran." }], decisions: [], obstacles: "", recommendations: "" };

  it("is configured by the Groq key, sends no reasoning back, and never sends confidential minutes", async () => {
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true"); vi.stubEnv("AI_PROVIDER", "groq"); vi.stubEnv("GROQ_API_KEY", "uji-bukan-kunci"); vi.stubEnv("ANTHROPIC_API_KEY", "");
    const calls: { url: string; body: Record<string, unknown> }[] = [];

    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown> });

      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "<think>rahasia</think> Anggaran dibahas." } }] }) };
    });

    const { draftConclusion, aiConfigured } = await import("@/lib/integrations/ai");

    expect(aiConfigured()).toBe(true);
    expect(await draftConclusion(minute)).toEqual({ ok: true, text: "Anggaran dibahas." });
    expect(calls[0].url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(calls[0].body).toMatchObject({ model: "openai/gpt-oss-120b", include_reasoning: false });

    expect(await draftConclusion({ ...minute, classification: "Rahasia" })).toEqual({ ok: false, reason: "confidential" });
    expect(calls).toHaveLength(1);

    vi.stubGlobal("fetch", async () => ({ ok: false, status: 429, json: async () => ({}) }));
    expect(await draftConclusion(minute)).toEqual({ ok: false, reason: "failed" });

    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});
