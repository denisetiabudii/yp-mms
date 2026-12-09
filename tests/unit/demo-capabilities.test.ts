import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { canCreateAnyAction, canCreateAnyMeeting, demoPermissions } from "@/domain/capabilities";
import { createAction } from "@/domain/commands/actions";
import { createMeeting, type MeetingInput } from "@/domain/commands/meetings";
import type { Actor, DemoDb } from "@/domain/types";
import { buildSeed, DEMO_ACCOUNTS } from "@/data/demo/seed";
import { canCreateMeeting } from "@/lib/auth/capabilities";

const db: DemoDb = buildSeed();
const actorOf = (id: string): Actor => ({ id, role: db.profiles.find((p) => p.id === id)!.role });
const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

describe("feature-level permissions are derived from the existing policy (no new permissions)", () => {
  it("meeting creation is visible exactly for roles that can create somewhere; consistent with the role helper", () => {
    for (const a of DEMO_ACCOUNTS) {
      const actor = actorOf(a.userId);

      expect(canCreateAnyMeeting(db, actor), a.userId).toBe(canCreateMeeting(actor.role));
    }

    expect(canCreateAnyMeeting(db, actorOf("demo-staff"))).toBe(false);
    expect(canCreateAnyMeeting(db, actorOf("demo-manager"))).toBe(true);
  });

  it("whoever cannot see the feature is also refused by the domain command (UI hiding is not the boundary)", () => {
    const input: MeetingInput = { title: "Rapat Uji Akses", purpose: "", meetingTypeId: "koordinasi", orgNodeId: "laz-program", classification: "internal", mode: "luring", location: "Ruang A", meetingUrl: "", date: "2026-11-20", startTime: "09:00", endTime: "10:00", endMode: "fixed", leaderId: "demo-pimpinan", notetakerId: "demo-notulis", participantIds: [], agenda: [{ topic: "Pembukaan", ownerId: null, durationMinutes: null }] };

    for (const a of DEMO_ACCOUNTS) {
      const actor = actorOf(a.userId);
      const result = createMeeting(db, actor, input);

      if (!demoPermissions(db, actor).createMeeting) expect(result.ok, a.userId).toBe(false);
    }

    expect(createMeeting(db, actorOf("demo-staff"), input).ok).toBe(false);
  });

  it("action item creation is hidden for roles without any authority and refused by the command for them", () => {
    expect(canCreateAnyAction(db, actorOf("demo-staff"))).toBe(false);
    expect(canCreateAnyAction(db, actorOf("demo-super-admin"))).toBe(false);

    for (const id of ["demo-ceo", "demo-direktur", "demo-manager", "demo-kepala-divisi", "demo-notulis", "demo-pimpinan"]) expect(canCreateAnyAction(db, actorOf(id)), id).toBe(true);

    const attempt = createAction(db, actorOf("demo-staff"), { title: "Tugas uji", meetingId: "mtg-102", decisionId: "d1", picId: "demo-staff", supporterIds: [], deadline: "2026-11-30", deadlineTime: "17:00", priority: "normal", expectedResult: "Selesai", verifierId: "demo-pimpinan" });

    expect(attempt.ok).toBe(false);
  });

  it("the unauthorized routes and buttons are guarded in the demo tree and production behaviour is unchanged", () => {
    expect(read("src/app/demo/(app)/meetings/new/page.tsx")).toContain("<DemoFeatureGuard allow={canCreateAnyMeeting}>");
    expect(read("src/app/demo/(app)/action-items/new/page.tsx")).toContain("<DemoFeatureGuard allow={canCreateAnyAction}>");
    expect(read("src/app/demo/(app)/meetings/[id]/edit/page.tsx")).toContain("detail.canManage");
    expect(read("src/app/demo/(app)/users/page.tsx")).toContain("DemoAdminOnly");
    expect(read("src/app/demo/(app)/organization/page.tsx")).toContain("DemoAdminOnly");
    expect(read("src/app/demo/(app)/audit-log/page.tsx")).toContain("DemoAuditReaderOnly"); // Super Admin or Auditor (PRD §13)
    expect(read("src/components/demo/admin-guard.tsx")).toContain("canReadAuditLog(db, session.actor)");
    expect(read("src/app/demo/(app)/shared-meetings/page.tsx")).toContain("DemoAdminOnly");

    // production: no provider => permissions null => the buttons keep their previous behaviour
    for (const f of ["src/app/(dashboard)/meetings/meetings-view.tsx", "src/app/(dashboard)/calendar/calendar-view.tsx"]) expect(read(f)).toContain("permissions ? permissions.createMeeting : true");

    expect(read("src/app/(dashboard)/action-items/action-items-view.tsx")).toContain("permissions ? permissions.createAction : true");
    expect(read("src/app/(dashboard)/decisions/decisions-view.tsx")).toContain("permissions ? permissions.createAction : true");
    expect(read("src/app/(dashboard)/meetings/new/page.tsx")).not.toContain("DemoFeatureGuard");
  });
});
