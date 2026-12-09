import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { setMyNotificationChannels } from "@/domain/commands/admin";
import { buildSeed } from "@/data/demo/seed";
import { composeOutboxMessage, type OutboxRow } from "@/lib/integrations/dispatch";
import { normalizeWhatsApp, notificationChannelsSchema } from "@/lib/notification-channels";

const row: OutboxRow = { id: "n1", kind: "undangan", message: 'Anda diundang ke rapat "Evaluasi Q4" pada 2026-12-10.', meeting_id: "m1", action_id: null, confidential: false, email: "a@b.co", email_enabled: true, whatsapp_number: null };

describe("notification channels (PRD §16, M47)", () => {
  it("normalises Indonesian WhatsApp numbers the same way as the database", () => {
    expect(normalizeWhatsApp("0812-3456-7890")).toBe("6281234567890");
    expect(normalizeWhatsApp("+62 812 3456 7890")).toBe("6281234567890");
    expect(normalizeWhatsApp("81234567890")).toBe("6281234567890");
    expect(notificationChannelsSchema.safeParse({ email: true, whatsapp: "12345", consent: false }).success).toBe(false);
    expect(notificationChannelsSchema.safeParse({ email: true, whatsapp: "", consent: true }).success).toBe(false);
    expect(notificationChannelsSchema.safeParse({ email: false, whatsapp: "", consent: false }).success).toBe(true);
  });

  it("messages outside the app link to the right page and never carry a confidential title", () => {
    expect(composeOutboxMessage(row, "https://app.test")).toEqual({ subject: "[YP-MMS] Undangan rapat", text: `${row.message}\n\nBuka: https://app.test/meetings/m1`, link: "https://app.test/meetings/m1" });
    expect(composeOutboxMessage({ ...row, kind: "notulen-review" }, "https://app.test").link).toBe("https://app.test/minutes/m1");
    expect(composeOutboxMessage({ ...row, kind: "tugas-baru", meeting_id: null, action_id: "a1" }, "https://app.test").link).toBe("https://app.test/action-items/a1");

    const secret = composeOutboxMessage({ ...row, confidential: true }, "https://app.test");

    expect(secret.text).not.toContain("Evaluasi");
    expect(secret.text).toContain("rapat Rahasia");
  });

  it("Demo stores the choice per user with the same validation, and audits it without the number", () => {
    const db = buildSeed();
    const actor = { id: "demo-staff", role: "staff" as const };

    expect(setMyNotificationChannels(db, actor, { email: true, whatsapp: "", consent: true }).ok).toBe(false);

    const result = setMyNotificationChannels(db, actor, { email: false, whatsapp: "0812 3456 7890", consent: true });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.db.notificationChannels?.["demo-staff"]).toMatchObject({ email: false, whatsapp: "6281234567890" });
    expect(result.db.audit.at(-1)!.summary).not.toContain("6281234567890");
  });
});

describe("scheduled dispatch route is protected by CRON_SECRET", () => {
  it("refuses without the secret, with a wrong one, and when no secret is configured", async () => {
    const { GET } = await import("@/app/api/notifications/dispatch/route");
    const call = (auth?: string) => GET(new Request("https://app.test/api/notifications/dispatch", { headers: auth ? { authorization: auth } : {} }));

    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer ")).status).toBe(401);

    vi.stubEnv("CRON_SECRET", "rahasia-uji-panjang");
    expect((await call()).status).toBe(401);
    expect((await call("Bearer salah")).status).toBe(401);
    vi.unstubAllEnvs();
  });
});
