import { describe, expect, it } from "vitest";

import { buildSeed } from "@/data/demo/seed";
import { selectNotifications } from "@/domain/notification-selectors";
import { actionLabel, NOTIFICATION_ACTION_MATRIX } from "@/lib/notification-actions";
import { buildNotificationFeed } from "@/lib/notification-data/model";
import { NOTIFICATION_TITLE, type NotificationKind } from "@/lib/notifications";

const KINDS = Object.keys(NOTIFICATION_TITLE) as NotificationKind[];

describe("notification action matrix", () => {
  it("covers every notification kind exactly once", () => {
    expect(NOTIFICATION_ACTION_MATRIX.map((r) => r.kind).sort()).toEqual([...KINDS].sort());
  });

  it("informational kinds never offer an action, whatever the flags say", () => {
    for (const row of NOTIFICATION_ACTION_MATRIX.filter((r) => !r.label)) {
      expect(actionLabel(row.kind, { reviewNow: true, reviseNow: true, verifyNow: true, updateTaskNow: true, confirmNow: true }), row.kind).toBeNull();
    }
  });

  it("actionable kinds use a specific label and only when the recipient can act now", () => {
    for (const row of NOTIFICATION_ACTION_MATRIX.filter((r) => r.label)) {
      expect(row.label).not.toMatch(/tindakan/i); // never the generic "Lakukan Tindakan"
      expect(actionLabel(row.kind, {}), `${row.kind} without permission`).toBeNull();
      expect(actionLabel(row.kind, { [row.flag as string]: true }), row.kind).toBe(row.label);
    }
  });

  it("uses the labels from the specification", () => {
    expect(actionLabel("notulen-review", { reviewNow: true })).toBe("Tinjau Notulen");
    expect(actionLabel("deadline", { updateTaskNow: true })).toBe("Perbarui Tugas");
    expect(actionLabel("verifikasi", { verifyNow: true })).toBe("Verifikasi Tugas");
  });
});

describe("notification actions follow the recipient's real role (Demo, every account)", () => {
  const db = buildSeed();
  const today = "2026-11-10";

  it("every notification of every account carries either a specific label or none; informational kinds never have a label", () => {
    const labels = new Set(NOTIFICATION_ACTION_MATRIX.map((r) => r.label).filter(Boolean));

    for (const profile of db.profiles) {
      for (const n of selectNotifications(db, { id: profile.id, role: profile.role }, today)) {
        if (n.action) expect(labels.has(n.action), `${profile.id} ${n.kind}`).toBe(true);

        const row = NOTIFICATION_ACTION_MATRIX.find((r) => r.kind === n.kind)!;

        if (!row.label) expect(n.action ?? null, `${profile.id} ${n.kind}`).toBeNull();
      }
    }
  });

  it("a verification request offers 'Verifikasi Tugas' to the verifier and nothing to anyone else", () => {
    const waiting = db.actions.find((a) => a.status === "menunggu_verifikasi") ?? db.actions[0];
    const asWaiting = { ...db, actions: db.actions.map((a) => (a.id === waiting.id ? { ...a, status: "menunggu_verifikasi" as const } : a)) };
    const forVerifier = selectNotifications(asWaiting, { id: waiting.verifierId, role: asWaiting.profiles.find((p) => p.id === waiting.verifierId)!.role }, today).find((n) => n.kind === "verifikasi" && n.href.endsWith(waiting.id));

    expect(forVerifier?.action).toBe("Verifikasi Tugas");

    for (const other of asWaiting.profiles.filter((p) => p.id !== waiting.verifierId)) {
      const mine = selectNotifications(asWaiting, { id: other.id, role: other.role }, today).filter((n) => n.kind === "verifikasi" && n.href.endsWith(waiting.id));

      expect(mine.every((n) => !n.action), other.id).toBe(true);
    }
  });
});

describe("notification actions in the Production feed", () => {
  const me = "u-me";
  const meeting = { id: "m1", title: "Rapat", starts_at: "2026-11-10T09:00:00+07:00", location: null, status: "dijadwalkan", meeting_participants: [{ user_id: me }] };
  const pending = (over: object = {}) => ({
    now: "2026-11-10T08:00:00+07:00",
    minutes: [{ meeting_id: "m1", status: "menunggu_review", updated_at: "2026-11-09T10:00:00+07:00", meetings: { title: "Rapat", leader_id: me, notetaker_id: "u-other" } }],
    actions: [{ id: "a1", number: "AI-001", title: "Tugas", status: "menunggu_verifikasi", pic_id: "u-other", verifier_id: me, picName: "Lain", date: "2026-11-12", time: "16:00", updated_at: "2026-11-09T10:00:00+07:00", ...over }],
  });

  it("offers review and verification to the right person, and 'Konfirmasi Kehadiran' to an invited participant", () => {
    const stored = [{ id: "n1", kind: "undangan" as const, entity_type: "meeting" as const, meeting_id: "m1", message: "Anda diundang", created_at: "2026-11-09T10:00:00+07:00", read_at: null }];
    const feed = buildNotificationFeed(me, stored, [meeting], [], "2026-11-10", pending());
    const by = (kind: string) => feed.items.find((i) => i.kind === kind);

    expect(by("undangan")?.action).toBe("Konfirmasi Kehadiran");
    expect(by("notulen-review")?.action).toBe("Tinjau Notulen");
    expect(by("verifikasi")?.action).toBe("Verifikasi Tugas");
  });

  it("offers nothing when the state has moved on or the recipient is someone else", () => {
    const moved = pending({ status: "selesai" });
    const feed = buildNotificationFeed("u-other", [], [meeting], [], "2026-11-10", { ...moved, minutes: [] });

    expect(feed.items.filter((i) => i.action)).toEqual([]);
    expect(buildNotificationFeed(me, [], [{ ...meeting, status: "dibatalkan" }], [], "2026-11-10", { ...moved, minutes: [] }).items.every((i) => !i.action)).toBe(true);
  });
});
