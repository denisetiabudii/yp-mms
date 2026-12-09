import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { isNavItemAllowed, managementItems, workspaceItems } from "@/components/layout/app-sidebar";
import { canAdminister, canCreateMeeting } from "@/lib/auth/capabilities";
import { APP_ROLES } from "@/lib/auth/roles";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const visible = (role: (typeof APP_ROLES)[number]) => [...workspaceItems, ...managementItems].filter((i) => isNavItemAllowed(i, role)).map((i) => i.url);

describe("role-based visibility", () => {
  it("only super_admin sees organization, users and audit log in navigation", () => {
    for (const role of APP_ROLES) {
      const urls = visible(role);

      for (const admin of ["/organization", "/users", "/audit-log"]) {
        expect(urls.includes(admin), `${role} ${admin}`).toBe(role === "super_admin");
      }
    }
  });

  it("every role keeps the workspace navigation", () => {
    for (const role of APP_ROLES) expect(visible(role)).toEqual(expect.arrayContaining(["/dashboard", "/meetings", "/minutes"]));
  });

  it("create-meeting capability matches PRD section 5 and fails closed", () => {
    const allowed = APP_ROLES.filter((r) => canCreateMeeting(r));

    expect(allowed).toEqual(["direktur_unit", "manager", "kepala_divisi"]);
    expect(canCreateMeeting(null)).toBe(false);
    expect(canCreateMeeting(undefined)).toBe(false);
    expect(APP_ROLES.filter((r) => canAdminister(r))).toEqual(["super_admin"]);
  });

  it("hidden UI is backed by server route protection (direct URL stays protected)", () => {
    for (const dir of ["users", "organization", "shared-meetings"]) {
      expect(read(`src/app/(dashboard)/${dir}/layout.tsx`)).toContain('<RoleGate roles={ADMIN_ROLES}>');
    }
    // Audit Log: Super Admin or the Auditor designation (PRD §13), checked on the server.
    expect(read("src/app/(dashboard)/audit-log/layout.tsx")).toContain("await requireAuditReader()");
  });

  it("create-meeting buttons are conditional on the capability", () => {
    for (const file of ["meetings/meetings-view.tsx", "calendar/calendar-view.tsx"]) {
      expect(read(`src/app/(dashboard)/${file}`)).toMatch(/\{canCreate && \(/);
    }
  });
});
