import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { mapMinuteDbError, toMinute } from "@/lib/minute-data/model";
import type { Meeting } from "@/lib/meeting-data/model";
import { buildNotificationFeed, reminderWindow, unreadCount, type NotificationMeetingRow, type StoredNotificationRow } from "@/lib/notification-data/model";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

const ME = "11111111-1111-4111-8111-111111111111";
const meeting = (id: string, startsAt: string, over: Partial<NotificationMeetingRow> = {}): NotificationMeetingRow => ({ id, title: `Rapat ${id}`, starts_at: startsAt, location: "Ruang A", status: "dijadwalkan", meeting_participants: [{ user_id: ME }], ...over });
const row = (over: Partial<StoredNotificationRow> = {}): StoredNotificationRow => ({ id: "n1", kind: "undangan", entity_type: "meeting", meeting_id: "a", message: "Anda diundang.", created_at: "2026-12-04T01:00:00+00:00", read_at: null, ...over });

describe("production notification feed", () => {
  it("shows stored notifications with a title, target and read state", () => {
    const feed = buildNotificationFeed(ME, [row(), row({ id: "n2", kind: "dibatalkan", read_at: "2026-12-04T02:00:00Z" })], [meeting("a", "2026-12-20T02:00:00Z")], [], "2026-12-05");

    expect(feed.items.map((n) => [n.id, n.title, n.category, n.urgent])).toEqual([["n1", "Undangan rapat", "Rapat", false], ["n2", "Rapat dibatalkan", "Rapat", true]]);
    expect(feed.readIds).toEqual(["n2"]);
    expect(feed.targets["/meetings/a"]).toMatchObject({ ok: true, label: "Rapat a", context: "2026-12-20 09:00 · Ruang A" });
    expect(unreadCount(feed)).toBe(1);
  });

  it("a meeting the user can no longer see has no target details", () => {
    const feed = buildNotificationFeed(ME, [row({ meeting_id: "hilang" })], [], [], "2026-12-05");

    expect(feed.targets["/meetings/hilang"]).toMatchObject({ ok: false, reason: "missing" });
  });

  it("derives today/tomorrow reminders for participants of scheduled meetings, using Jakarta dates", () => {
    const meetings = [
      meeting("hari-ini", "2026-12-04T17:30:00Z"), // 5 Des 00:30 WIB
      meeting("besok", "2026-12-06T02:00:00Z"),
      meeting("lusa", "2026-12-07T02:00:00Z"),
      meeting("batal", "2026-12-05T02:00:00Z", { status: "dibatalkan" }),
      meeting("bukan-peserta", "2026-12-05T02:00:00Z", { meeting_participants: [{ user_id: "x" }] }),
    ];
    const feed = buildNotificationFeed(ME, [], meetings, ["pengingat:besok"], "2026-12-05");

    expect(feed.items.map((n) => n.id).sort()).toEqual(["pengingat:besok", "pengingat:hari-ini"]);
    expect(feed.items.find((n) => n.id === "pengingat:hari-ini")!.title).toBe("Rapat hari ini: Rapat hari-ini");
    expect(feed.readIds).toEqual(["pengingat:besok"]);
    expect(reminderWindow("2026-12-05")).toEqual({ from: "2026-12-05T00:00:00+07:00", before: "2026-12-07T00:00:00+07:00" });
  });

  it("a stored schedule notification suppresses the derived reminder of the same meeting", () => {
    const feed = buildNotificationFeed(ME, [row({ kind: "pengingat", meeting_id: "a" })], [meeting("a", "2026-12-05T02:00:00Z")], [], "2026-12-05");

    expect(feed.items.map((n) => n.id)).toEqual(["n1"]);
  });
});

describe("production minute draft mapping", () => {
  const base = { id: "m", agenda: [{ order: 1, topic: "Satu", owner: "" }, { order: 2, topic: "Dua", owner: "" }] } as unknown as Meeting;

  it("no row means not created, with an empty note per current agenda", () => {
    const minute = toMinute(base, null, [], new Map());

    expect(minute.status).toBe("Belum dibuat");
    expect(minute.content.agendaNotes).toEqual([{ agendaOrder: 1, discussion: "" }, { agendaOrder: 2, discussion: "" }]);
    expect(minute.versions).toEqual([]);
  });

  it("stored notes follow the current agenda; events are newest first with names", () => {
    const minute = toMinute(
      base,
      { status: "draft", row_version: 3, content: { agendaNotes: [{ agendaOrder: 2, discussion: "B" }, { agendaOrder: 9, discussion: "agenda yang sudah dihapus" }], conclusion: "K" } },
      [{ id: 1, at: "2026-12-01T00:00:00Z", actor_id: "x", action: "Notulen dibuat", note: null }],
      new Map([["x", "Notulis"]]),
    );

    expect(minute.status).toBe("Draf");
    expect(minute.content).toMatchObject({ agendaNotes: [{ agendaOrder: 1, discussion: "" }, { agendaOrder: 2, discussion: "B" }], conclusion: "K", decisions: [] });
    expect(minute.events).toEqual([{ id: "1", at: "2026-12-01T00:00:00Z", actor: "Notulis", action: "Notulen dibuat", note: undefined }]);
  });

  it("explains conflicts and refusals without leaking database details", () => {
    expect(mapMinuteDbError({ code: "YP001" })).toBe("Notulen sudah berubah. Muat ulang lalu coba lagi.");
    expect(mapMinuteDbError({ code: "42501", message: "relation x" })).toMatch(/notulis rapat/);
    expect(mapMinuteDbError({ code: "XX000", message: "relation x" })).toBe("Draf belum tersimpan. Coba lagi.");
  });
});

describe("S2 wiring", () => {
  const editor = read("src/components/minutes/minute-editor.tsx");
  const page = read("src/app/(dashboard)/minutes/[id]/page.tsx");

  it("database meetings never use the prototype editor path, and success only follows a database confirmation", () => {
    expect(page).toContain('if (meeting.source === "database") {');
    expect(page.indexOf("<DatabaseMinute")).toBeLessThan(page.indexOf("getMinute(id)"));
    const save = editor.slice(editor.indexOf("async function saveToDatabase"), editor.indexOf("function saveDraft()"));

    expect(save.indexOf("if (!outcome.ok)")).toBeLessThan(save.indexOf('toast.success("Draf notulen tersimpan.")'));
    expect(editor).toContain("{!demo && !database && (");
    // Database: tinjau hanya bila sumber database menyatakannya (alur persetujuan tersedia dan pengguna pimpinan).
    expect(editor).toContain("const canReview = (database ? !!workflow?.canReview :");
  });

  it("the layout no longer shows a made-up unread number", () => {
    expect(read("src/app/(dashboard)/layout.tsx")).not.toMatch(/unreadNotifications = \d/);
  });

  it("production notification and minute modules stay independent of Mode Demo and security incidents, and Demo of them", () => {
    const walk = (dir: string): string[] => readdirSync(join(process.cwd(), dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

    for (const file of [...walk("src/lib/notification-data"), ...walk("src/lib/minute-data"), "src/app/(dashboard)/notifications/actions.ts", "src/app/(dashboard)/minutes/actions.ts"]) {
      expect(read(file), file).not.toMatch(/@\/domain|@\/components\/demo|@\/data\/demo|security|zustand|localStorage/i);
    }
    for (const file of [...walk("src/domain"), ...walk("src/components/demo"), ...walk("src/app/demo")]) {
      expect(read(file), file).not.toMatch(/notification-data|minute-data|database-notifications|database-minute|supabase\/server/);
    }
  });
});
