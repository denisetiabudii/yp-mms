import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { actionNumber, deadlineToDb, mapActionDbError, toActionItem, uniqueLabels, type ActionRow } from "@/lib/action-data/model";
import { toRosterArgs } from "@/lib/meeting-data/write";
import type { Meeting } from "@/lib/meeting-data/model";
import { toMinute } from "@/lib/minute-data/model";
import { buildNotificationFeed, type PendingState } from "@/lib/notification-data/model";

/** Production workflow wiring: pure mapping plus source checks. The database rules are in tests/db/workflow.test.ts. */
const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const row: ActionRow = {
  id: "a1", seq: 7, title: "Laporan", meeting_id: null, decision_id: null, pic_id: ME, deadline_at: "2026-12-31T17:30:00Z", priority: "tinggi",
  status: "menunggu_verifikasi", progress: 100, expected_result: "Dokumen", verifier_id: OTHER, completed_at: null, created_by: OTHER, row_version: 3,
  action_supporters: [{ user_id: OTHER }],
  action_updates: [
    { id: 1, at: "2026-12-01T00:00:00Z", actor_id: OTHER, action: "Tindak lanjut dibuat", status: "belum_dimulai", progress: 0, note: null, obstacle: null, evidence: null },
    { id: 2, at: "2026-12-02T00:00:00Z", actor_id: ME, action: "Diajukan untuk verifikasi", status: "menunggu_verifikasi", progress: 100, note: "Selesai", obstacle: null, evidence: "https://x.test" },
  ],
};

describe("task mapping", () => {
  it("maps a stored task to the shared model with Jakarta deadline and newest history first", () => {
    const item = toActionItem(row, (id) => (id === ME ? "Saya" : "Lain"));

    expect(item).toMatchObject({ number: "AI-007", pic: "Saya", verifier: "Lain", supporters: ["Lain"], deadline: "2027-01-01", deadlineTime: "00:30", status: "Menunggu verifikasi", priority: "Tinggi", version: 3, meetingId: undefined });
    expect(item.updates.map((u) => u.id)).toEqual(["2", "1"]);
    expect(actionNumber(1234)).toBe("AI-1234");
  });

  it("accepts only a complete date and time", () => {
    expect(deadlineToDb("2026-12-31", "16:00")).toBe("2026-12-31T16:00:00+07:00");
    expect(deadlineToDb("2026-12-31", "")).toBeNull();
    expect(deadlineToDb("31-12-2026", "16:00")).toBeNull();
    expect(deadlineToDb("2026-12-31", "25:00")).toBeNull();
  });

  it("gives people with the same name different labels, so a choice by name cannot hit the wrong person", () => {
    const labels = uniqueLabels([
      { id: ME, full_name: "Budi", position_label: "Staff" },
      { id: OTHER, full_name: "Budi", position_label: "Staff" },
      { id: "x", full_name: "Ani", position_label: null },
    ]);

    expect(new Set(labels.values()).size).toBe(3);
    expect(labels.get("x")).toBe("Ani");
  });

  it("does not leak database details", () => {
    expect(mapActionDbError({ code: "XX000", message: "relation secret" })).toBe("Perubahan belum tersimpan. Coba lagi.");
    expect(mapActionDbError({ code: "42501", message: "relation secret" })).toBe("Anda tidak berwenang melakukan ini.");
    expect(mapActionDbError({ code: "PGRST202" })).toMatch(/belum diaktifkan/);
  });
});

describe("minute versions", () => {
  it("shows versions oldest first with names, and the approver", () => {
    const meeting = { id: "m", agenda: [{ order: 1, topic: "Satu", owner: "" }] } as unknown as Meeting;
    const content = { agendaNotes: [{ agendaOrder: 1, discussion: "A" }], conclusion: "K" };
    const minute = toMinute(meeting, { status: "disetujui", row_version: 4, content, approved_by: ME, approved_at: "2026-12-02T00:00:00Z" }, [], new Map([[ME, "Pimpinan"]]), [
      { version: 2, saved_at: "2026-12-02T00:00:00Z", saved_by: ME, reason: "Perbaikan setelah tinjauan", content },
      { version: 1, saved_at: "2026-12-01T00:00:00Z", saved_by: ME, reason: "Diajukan untuk tinjauan", content },
    ]);

    expect(minute.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(minute).toMatchObject({ status: "Disetujui", approvedBy: "Pimpinan" });
  });
});

describe("task and approval reminders", () => {
  const pending: PendingState = {
    now: "2026-12-05T10:00:00+07:00",
    minutes: [{ meeting_id: "m1", status: "menunggu_review", updated_at: "2026-12-04T00:00:00Z", meetings: { title: "Rapat A", leader_id: ME, notetaker_id: OTHER } }],
    actions: [
      { id: "late", number: "AI-001", title: "Terlambat", status: "berjalan", pic_id: ME, verifier_id: OTHER, picName: "Anda", date: "2026-12-05", time: "09:00", updated_at: "2026-12-01T00:00:00Z" },
      { id: "soon", number: "AI-002", title: "Dekat", status: "belum_dimulai", pic_id: ME, verifier_id: OTHER, picName: "Anda", date: "2026-12-07", time: "09:00", updated_at: "2026-12-01T00:00:00Z" },
      { id: "far", number: "AI-003", title: "Jauh", status: "berjalan", pic_id: ME, verifier_id: OTHER, picName: "Anda", date: "2026-12-30", time: "09:00", updated_at: "2026-12-01T00:00:00Z" },
      { id: "check", number: "AI-004", title: "Periksa", status: "menunggu_verifikasi", pic_id: OTHER, verifier_id: ME, picName: "Rekan", date: "2026-12-30", time: "09:00", updated_at: "2026-12-01T00:00:00Z" },
    ],
  };

  it("derives the same reminders as Demo, with read state and targets", () => {
    const feed = buildNotificationFeed(ME, [], [], ["deadline:soon"], "2026-12-05", pending);

    expect(feed.items.map((n) => n.id).sort()).toEqual(["deadline:soon", "notulen-review:m1", "terlambat:late", "verifikasi:check"]);
    expect(feed.readIds).toEqual(["deadline:soon"]);
    expect(feed.targets["/action-items/late"]).toMatchObject({ ok: true, typeLabel: "Tindak Lanjut" });
  });

  it("a stored notification of the same kind and object suppresses the derived one", () => {
    const stored = { id: "s", kind: "verifikasi" as const, entity_type: "action" as const, meeting_id: null, action_id: "check", message: "x", created_at: "2026-12-04T00:00:00Z", read_at: null };
    const feed = buildNotificationFeed(ME, [stored], [], [], "2026-12-05", pending);

    expect(feed.items.filter((n) => n.kind === "verifikasi").map((n) => n.id)).toEqual(["s"]);
  });
});

describe("absence notes", () => {
  it("are sent only when supplied, so an unsupported database keeps what it has", () => {
    expect(toRosterArgs("m", 1, [{ userId: "u", attendanceStatus: "Izin", absenceNote: "Sakit" }]).p_rows).toEqual([{ user_id: "u", attendance_status: "Izin", absence_note: "Sakit" }]);
    expect(Object.keys(toRosterArgs("m", 1, [{ userId: "u", attendanceStatus: "Hadir" }]).p_rows[0]!)).not.toContain("absence_note");
  });
});

describe("Production wiring", () => {
  it("every workflow screen reads the database source, never Demo state", () => {
    for (const route of ["dashboard", "minutes", "decisions", "approvals", "action-items"]) {
      const page = read(`src/app/(dashboard)/${route}/page.tsx`);

      expect(page, route).toContain("<WorkflowSource need={NEED}");
    }
    // Daftar rapat dan kalender hanya memakai daftar rapat dari database (sebagai props), tanpa sumber data alur kerja.
    for (const route of ["meetings", "calendar"]) {
      const page = read(`src/app/(dashboard)/${route}/page.tsx`);

      expect(page, route).toContain("queries.listVisible()");
      expect(page, route).not.toMatch(/@\/data\/demo|@\/components\/demo/);
    }
    // Layar yang tidak memuat sumber data alur kerja tidak boleh memakai pembacanya (hasilnya akan jatuh ke data contoh).
    for (const view of ["meetings/meetings-view", "calendar/calendar-view"]) {
      expect(read(`src/app/(dashboard)/${view}.tsx`), view).not.toMatch(/use(MeetingLookup|MinutesList|MinuteLookup|People|OrgNodes|VisibleActions|DataSource)\b/);
    }

    // The Production archive searches and pages in the database (indexed, RLS of the caller), not over a client-side list.
    const archive = read("src/app/(dashboard)/archive/page.tsx");

    expect(archive).toContain("searchArchive(");
    expect(archive).toContain("listByIds");
    expect(archive).not.toMatch(/@\/data\/demo|zustand|localStorage/);

    expect(read("src/app/(dashboard)/reports/page.tsx")).toContain("loadWorkflowData()");

    for (const file of ["src/lib/workflow-data/server.ts", "src/lib/action-data/server.ts", "src/lib/action-data/model.ts", "src/app/(dashboard)/action-items/actions.ts", "src/app/(dashboard)/action-items/database-action-views.tsx"]) {
      expect(existsSync(join(process.cwd(), file))).toBe(true);
      expect(read(file), file).not.toMatch(/@\/domain\/(commands|policy)|@\/data\/demo|@\/components\/demo|localStorage|zustand/);
    }
  });

  it("task screens never fall back to the role simulator for database items", () => {
    expect(read("src/components/actions/action-detail.tsx")).toContain("const demo = demoBinding ?? database;");
    expect(read("src/app/(dashboard)/action-items/[id]/page.tsx").indexOf("if (data) {")).toBeLessThan(read("src/app/(dashboard)/action-items/[id]/page.tsx").indexOf("getAction(id)"));
  });

  it("calendar filters by department and archive by participant (FR-004, FR-012)", () => {
    expect(read("src/app/(dashboard)/calendar/calendar-view.tsx")).toContain('aria-label="Saring departemen"');
    expect(read("src/app/(dashboard)/archive/archive-view.tsx")).toContain('aria-label="Peserta"'); // Demo
    expect(read("src/app/(dashboard)/archive/archive-server.tsx")).toContain('name="participant"'); // Production
  });
});
