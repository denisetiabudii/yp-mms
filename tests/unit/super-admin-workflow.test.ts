import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { isNavItemAllowed, managementItems, workspaceItems } from "@/components/layout/app-sidebar";
import { ADMIN_HOME_ROUTE, WORKFLOW_ROUTES, hasWorkflowAccess, isWorkflowRoute } from "@/domain/capabilities";
import { createAction } from "@/domain/commands/actions";
import { createMeeting, grantMeetingAccess } from "@/domain/commands/meetings";
import { searchDemo } from "@/domain/global-search";
import { buildSeed } from "@/data/demo/seed";
import { selectVisibleActions, selectVisibleMeetings, selectVisibleMinutes } from "@/domain/selectors";
import type { Actor, AppRole, DemoDb } from "@/domain/types";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const actorOf = (db: DemoDb, id: string): Actor => ({ id, role: db.profiles.find((p) => p.id === id)!.role });
const allItems = [...workspaceItems, ...managementItems];
const visibleFor = (role: AppRole, workflowHidden: boolean) => allItems.filter((item) => isNavItemAllowed(item, role, { workflowHidden })).map((item) => item.url);
const SLUGS: [AppRole, string][] = [["ceo", "demo-ceo"], ["direktur_unit", "demo-direktur"], ["manager", "demo-manager"], ["kepala_divisi", "demo-kepala-divisi"], ["notulis", "demo-notulis"], ["staff", "demo-staff"], ["pimpinan_rapat", "demo-pimpinan"]];

describe("Super Admin: administration only unless involved (PRD 5 / interim D1)", () => {
  const db = buildSeed();
  const admin = actorOf(db, "demo-super-admin");

  it("the documented basis: Super Admin has no assignment and sees no meeting content, so workflow pages would only be empty", () => {
    expect(db.assignments.some((a) => a.userId === admin.id)).toBe(false);
    expect(selectVisibleMeetings(db, admin)).toHaveLength(0);
    expect(selectVisibleMinutes(db, admin)).toHaveLength(0);
    expect(selectVisibleActions(db, admin)).toHaveLength(0);
    expect(hasWorkflowAccess(db, admin)).toBe(false);
  });

  it("every other demo role keeps its workflow access", () => {
    for (const [role, id] of SLUGS) expect(hasWorkflowAccess(db, actorOf(db, id)), role).toBe(true);
  });

  it("an explicit, documented involvement (access grant) gives the Super Admin that record without inventing any other permission", () => {
    // find any confidential meeting plus someone who legitimately manages it (the existing rule decides who may grant)
    const options = db.meetings.filter((m) => m.classification === "rahasia").flatMap((m) => db.profiles.filter((p) => p.id !== admin.id).map((p) => ({ m, a: actorOf(db, p.id) })));
    const found = options.find(({ m, a }) => grantMeetingAccess(db, a, m.id, admin.id, "uji").ok);

    expect(found).toBeDefined();

    const secret = found!.m;
    const granted = grantMeetingAccess(db, found!.a, secret.id, admin.id, "uji");

    if (!granted.ok) throw new Error("grant expected");

    expect(selectVisibleMeetings(granted.db, admin).map((m) => m.id)).toEqual([secret.id]);
    expect(hasWorkflowAccess(granted.db, admin)).toBe(true); // only that one record is visible; nothing else opens up
  });

  it("direct commands stay rejected for Super Admin (no business write permission was added)", () => {
    const meeting = createMeeting(db, admin, {} as never);
    const action = createAction(db, admin, { title: "x", meetingId: null, decisionId: null, picId: "demo-staff", supporterIds: [], deadline: "2026-12-01", priority: "Sedang", expectedResult: "", verifierId: "demo-pimpinan" } as never);

    expect(meeting.ok).toBe(false);
    expect(action.ok).toBe(false);
  });
});

describe("navigation follows the same decision", () => {
  it("workflow menus are exactly the workflow routes; administration/account menus are not workflow", () => {
    const flagged = allItems.filter((item) => item.workflow).map((item) => item.url).sort();

    expect(flagged).toEqual([...WORKFLOW_ROUTES].sort());
    expect(allItems.filter((item) => !item.workflow && !item.demoOnly).map((item) => item.url)).toEqual(["/organization", "/users", "/audit-log"]);
  });

  it("Super Admin without workflow sees only administration; production default is unchanged (13 items)", () => {
    expect(visibleFor("super_admin", true)).toEqual(["/organization", "/users", "/audit-log"]);
    expect(visibleFor("super_admin", false)).toHaveLength(13);
  });

  it("other roles are unaffected: 10 items with or without the flag", () => {
    for (const [role] of SLUGS) {
      expect(visibleFor(role, false), role).toHaveLength(10);
      expect(visibleFor(role, false), role).not.toContain("/organization");
    }
  });

  it("classifies routes correctly (detail/new pages included, admin and account excluded, look-alikes excluded)", () => {
    for (const path of ["/dashboard", "/meetings", "/meetings/new", "/meetings/mtg-1/edit", "/minutes/mtg-1", "/action-items/act-1", "/reports"]) expect(isWorkflowRoute(path), path).toBe(true);
    for (const path of ["/organization", "/users", "/users/invite", "/audit-log", "/account", "/notifications", "/meetingsx", "/"]) expect(isWorkflowRoute(path), path).toBe(false);
    expect(ADMIN_HOME_ROUTE).toBe("/organization");
  });
});

describe("global search for a Super Admin without workflow", () => {
  it("returns administration results only (users), never meetings, minutes, decisions or tasks", () => {
    const db = buildSeed();
    const admin = actorOf(db, "demo-super-admin");

    for (const query of ["rapat", "anggaran", "hendra", "demo", "beasiswa", "notulen"]) {
      const kinds = new Set(searchDemo(db, admin, query, "2026-11-10").map((s) => s.kind));

      for (const kind of kinds) expect(["pengguna", "notifikasi"], `${query}: ${kind}`).toContain(kind);
    }

    expect(searchDemo(db, admin, "hendra", "2026-11-10").some((s) => s.kind === "pengguna")).toBe(true);
  });
});

describe("wiring (demo only; production untouched)", () => {
  const layout = read("src/app/demo/(app)/layout.tsx");

  it("demo shell hides menus, search focus, landing and workflow pages for the account", () => {
    expect(layout).toContain("hasWorkflowAccess(db, session.actor)");
    expect(layout).toContain("<AppSidebar role={profile.role} workflowHidden={workflowHidden} demo />");
    expect(layout).toContain("workflowHidden={workflowHidden}"); // header
    expect(layout).toContain("<WorkflowUnavailable />");
    expect(layout).toContain("isWorkflowRoute(appPath)");
    expect(layout).toContain("ADMIN_HOME_ROUTE"); // landing redirect away from the empty dashboard
  });

  it("the production layout does not pass the flag, so real navigation is unchanged", () => {
    const production = read("src/app/(dashboard)/layout.tsx");

    expect(production).not.toContain("workflowHidden");
    expect(production).toContain("<AppSidebar role={user.role} />");
  });

  it("the unavailable page is generic (no record details) and links to administration", () => {
    const guard = read("src/components/demo/feature-guard.tsx");

    expect(guard).toContain("Halaman tidak tersedia");
    expect(guard).toContain("Ke Administrasi");
  });
});
