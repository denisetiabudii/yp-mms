import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ADMIN_ROLES, MEETING_MANAGER_ROLES, canCreateMeeting } from "@/lib/auth/capabilities";
import { APP_ROLES } from "@/lib/auth/roles";
import { WORKFLOW_ROUTES } from "@/domain/capabilities";
import { MEETING_MANAGER_ROLES as DEMO_MANAGERS } from "@/domain/policy";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

/** Regresi untuk dua perbedaan Demo vs Produksi yang diperbaiki, dan tombol izin akses. */
describe("production role gaps", () => {
  it("exactly the Demo manager roles may create meetings, checked for all eight roles", () => {
    expect([...MEETING_MANAGER_ROLES]).toEqual([...DEMO_MANAGERS]);
    expect(Object.fromEntries(APP_ROLES.map((r) => [r, canCreateMeeting(r)]))).toEqual({
      super_admin: false, ceo: false, direktur_unit: true, manager: true, kepala_divisi: true, notulis: false, staff: false, pimpinan_rapat: false,
    });
    expect([...ADMIN_ROLES]).toEqual(["super_admin"]);
  });

  it("every Demo workflow route is gated on the server in production, and administration routes are not", () => {
    for (const route of WORKFLOW_ROUTES) {
      const file = `src/app/(dashboard)${route}/layout.tsx`;

      expect(existsSync(join(process.cwd(), file)), file).toBe(true);
      expect(read(file), file).toContain("<WorkflowGate");
    }
    for (const route of ["users", "organization", "audit-log"]) expect(read(`src/app/(dashboard)/${route}/layout.tsx`)).not.toContain("WorkflowGate");
    expect(readdirSync(join(process.cwd(), "src/app/(dashboard)/notifications"))).not.toContain("layout.tsx");
    expect(read("src/app/(dashboard)/dashboard/layout.tsx")).toContain("<WorkflowGate landing>");
  });

  it("Super Admin never has workflow access, whatever it is involved in; menus follow it", () => {
    const access = read("src/lib/auth/workflow-access.ts");

    expect(access).toContain('const workflow = role !== "super_admin";');
    expect(access).not.toContain('from("meetings")');
    const layout = read("src/app/(dashboard)/layout.tsx");

    expect(layout.match(/workflowHidden=\{!access\.workflow\}/g)).toHaveLength(4); // fallback header, header with the unread count, sidebar, mobile bottom navigation
    expect(layout).toContain("<ProductionPermissionsProvider createMeeting={access.createMeeting}>");
  });

  it("the new-meeting page redirects roles that cannot create, before loading anything", () => {
    const page = read("src/app/(dashboard)/meetings/new/page.tsx");

    expect(page.indexOf('redirect("/meetings?info=tanpa-buat-rapat")')).toBeGreaterThan(-1);
    expect(page.indexOf('redirect("/meetings?info=tanpa-buat-rapat")')).toBeLessThan(page.indexOf("loadMeetingDirectory(supabase"));
  });

  it("deactivating blocks new sessions through the official Admin API, only after the database authorised the change", () => {
    const users = read("src/app/(dashboard)/users/actions.ts");
    const action = users.slice(users.indexOf("export async function setUserActiveAction"), users.indexOf("export async function updateUserProfileAction"));

    expect(action.indexOf('rpc("admin_set_user_active"')).toBeLessThan(action.indexOf("setSignInBlock("));
    expect(action.indexOf("if (error) return fail(mapUserDbError(error));")).toBeLessThan(action.indexOf("setSignInBlock(userId, active)"));
    expect(action).toContain('ban_duration: active ? "none" : "876000h"');
    const recovery = users.slice(users.indexOf("export async function deactivateWithReplacementAction"));

    expect(recovery.indexOf('rpc("admin_deactivate_with_replacement"')).toBeLessThan(recovery.indexOf("setSignInBlock(userId, false)"));
    expect(users.split("updateUserById(")).toHaveLength(2);
    expect(read("src/app/login/actions.ts")).toContain('error?.code === "user_banned"');
  });

  it("revoking access asks for confirmation first, with the same wording as Demo", () => {
    const production = read("src/app/(dashboard)/meetings/[id]/database-meeting-controls.tsx");
    const demo = read("src/components/demo/demo-meeting-extras.tsx");

    for (const text of ["Cabut izin akses rapat?", "Ya, cabut akses", "Pengguna ini tidak lagi dapat melihat rapat ini (kecuali ia terlibat langsung)."]) {
      expect(demo).toContain(text);
      expect(production).toContain(text);
    }
    expect(production).toContain("execute: () => run(() => revokeAccessAction(");
    expect(production.split("revokeAccessAction(")).toHaveLength(2); // tidak ada jalur cabut lain tanpa konfirmasi
    expect(production).toContain("{confirm.dialog}");
  });

  it("sign-out and password changes cut already issued tokens in the database, not only at the sign-in service", () => {
    for (const file of ["src/app/(dashboard)/account/actions.ts", "src/app/reset-password/actions.ts"]) expect(read(file), file).toContain("revokeOtherSessions(supabase)");
    expect(read("src/app/(dashboard)/account/actions.ts")).not.toContain("auth.signOut(");
    expect(read("src/lib/auth/actions.ts")).toContain("endCurrentSession(supabase)");
    const sessions = read("src/lib/auth/sessions.ts");

    expect(sessions).toContain('rpc("session_revoke_others")');
    expect(sessions).toContain('rpc("session_end_current")');
  });

  it("access grants go through the database functions and report success only after confirmation", () => {
    const actions = read("src/app/(dashboard)/meetings/actions.ts");

    expect(actions).toContain('rpc("meeting_grant_access"');
    expect(actions).toContain('rpc("meeting_revoke_access"');
    // Izin akses dan penanggung jawab hanya tampil bagi penanggung jawab, bukan bagi setiap pengelola.
    const controls = read("src/app/(dashboard)/meetings/[id]/database-meeting-controls.tsx");

    expect(controls.split("{canManageAccess && (")).toHaveLength(3); // penanggung jawab dan izin akses
    expect(read("src/app/(dashboard)/meetings/[id]/page.tsx")).toContain("supabase && canManageAccess ?");
  });
});
