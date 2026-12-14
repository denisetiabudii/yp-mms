import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { managementItems, workspaceItems } from "@/components/layout/app-sidebar";
import { ADMIN_ROLES, REPORT_ROLES } from "@/lib/auth/capabilities";
import { APP_ROLES } from "@/lib/auth/roles";
import { ADMIN_ROUTE_PREFIXES, APPROVAL_ROUTE_PREFIX, AUDIT_ROUTE_PREFIX, routeAccess, WORKFLOW_ROUTE_PREFIXES } from "@/lib/auth/route-access";

/**
 * Satu model akses untuk tampilan dan penegakan: setiap halaman terlindungi memeriksa aksesnya sendiri di server sebelum
 * membaca data apa pun, dan pemeriksaan itu sesuai dengan menu yang dilihat tiap role (sumber yang sama: capabilities).
 */
const ROOT = join(process.cwd(), "src", "app", "(dashboard)");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const pages = (dir = ""): string[] =>
  readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = dir ? `${dir}/${name}` : name;

    return statSync(join(ROOT, rel)).isDirectory() ? pages(rel) : name === "page.tsx" ? [rel] : [];
  });

/** Halaman yang sah bagi semua akun yang masuk (tanpa pemeriksaan role). */
const OPEN_TO_SIGNED_IN = new Set(["account/page.tsx", "bantuan/page.tsx", "notifications/page.tsx", "akses-ditolak/page.tsx"]);

describe("every protected page enforces access on the server before reading data", () => {
  const all = pages();

  it("covers the whole route tree (no page is silently left out)", () => {
    expect(all.length).toBeGreaterThanOrEqual(20);
  });

  it.each(all.filter((p) => !OPEN_TO_SIGNED_IN.has(p)))("%s", (rel) => {
    const text = read(rel);
    const guard = text.search(/await (requireRole|requireWorkflow|requireAuditReader|requireApprover)\(/);

    expect(guard, `${rel} has no requireRole/requireWorkflow/requireAuditReader/requireApprover`).toBeGreaterThan(-1);
    // The check comes before any database access in the page.
    const firstData = text.search(/createClient\(|loadWorkflowData\(|getMeetingQueries\(|loadSearch|\.rpc\(|\.from\(/);

    if (firstData >= 0) expect(guard, `${rel}: guard must precede data access`).toBeLessThan(firstData);
  });

  it("the administrator role list is exactly Super Admin (the constant behind every admin gate)", () => {
    expect(ADMIN_ROLES).toEqual(["super_admin"]);
  });

  it("admin pages use the shared administrator roles; the menu uses the same constant", () => {
    for (const rel of ["users/page.tsx", "users/invite/page.tsx", "organization/page.tsx", "shared-meetings/page.tsx", "shared-meetings/[id]/page.tsx", "mutasi-personel/page.tsx"]) expect(read(rel), rel).toContain("requireRole(ADMIN_ROLES)");
    // PRD §13: Audit Log = Super Admin OR the Auditor designation, decided on the server (layout, page and export route).
    for (const rel of ["audit-log/page.tsx", "audit-log/layout.tsx"]) expect(read(rel), rel).toContain("await requireAuditReader()");
    expect(readFileSync(join(process.cwd(), "src", "lib", "auth", "guards.ts"), "utf8")).toMatch(/requireAuditReader[\s\S]*role !== "super_admin" && !\(await getFeatureAccess\(\)\)\.auditor\) forbidden\(\)/);

    for (const item of [...workspaceItems, ...managementItems].filter((i) => ["/users", "/organization", "/audit-log"].includes(i.url))) expect(item.roles, item.url).toEqual(ADMIN_ROLES);
  });

  it("reports are limited to the report roles in the menu and on the page", () => {
    expect(managementItems.find((i) => i.url === "/reports")?.roles).toEqual(REPORT_ROLES);
    expect(read("reports/page.tsx")).toContain("canViewReports(");
  });

  it("every workflow menu item is a page that requires workflow access", () => {
    for (const item of [...workspaceItems, ...managementItems].filter((i) => i.workflow)) {
      const rel = `${item.url.slice(1)}/page.tsx`;

      expect(read(rel), item.url).toMatch(/requireWorkflow\(/);
    }
  });

  it("denied pages answer HTTP 403 through forbidden(), with no page content", () => {
    expect(readFileSync(join(process.cwd(), "next.config.ts"), "utf8")).toContain("authInterrupts: true");
    expect(read("forbidden.tsx")).toContain("Akses ditolak");
    expect(readFileSync(join(process.cwd(), "src", "lib", "auth", "guards.ts"), "utf8")).toContain("forbidden()");
    expect(readFileSync(join(process.cwd(), "src", "components", "auth", "role-gate.tsx"), "utf8")).toContain("forbidden()");
  });

  it("the audit export route and every server action authorise on the server", () => {
    expect(read("audit-log/export/route.ts")).toMatch(/role !== "super_admin" && !\(await getFeatureAccess\(\)\)\.auditor\) return text\([^)]*403\)/);

    for (const rel of ["organization/actions.ts", "organization/settings-actions.ts", "users/actions.ts", "users/invite/actions.ts"]) expect(read(rel), rel).toMatch(/super_admin/);
  });
});

describe("the proxy answers HTTP 403 from one route map, before any page code runs", () => {
  it("administration routes are allowed only to Super Admin; workflow routes to everyone else", () => {
    for (const role of APP_ROLES) {
      for (const prefix of ADMIN_ROUTE_PREFIXES) {
        expect(routeAccess(prefix, role), `${role} ${prefix}`).toBe(role === "super_admin" ? "allow" : "forbidden");
        expect(routeAccess(`${prefix}/anything/deeper`, role), `${role} ${prefix}/..`).toBe(role === "super_admin" ? "allow" : "forbidden");
      }

      for (const prefix of WORKFLOW_ROUTE_PREFIXES) expect(routeAccess(`${prefix}/x`, role), `${role} ${prefix}`).toBe(role === "super_admin" ? "forbidden" : "allow");
    }
  });

  it("the approval page is for Super Admin, the CEO, unit Directors, and Managers/Heads of Division (the page checks the unit-approver designation)", () => {
    for (const role of APP_ROLES) expect(routeAccess(APPROVAL_ROUTE_PREFIX, role), role).toBe(["super_admin", "ceo", "direktur_unit", "manager", "kepala_divisi"].includes(role) ? "allow" : "forbidden");
  });

  it("look-alike paths are not caught, and routes shared by every role stay open", () => {
    expect(routeAccess("/usersx", "staff")).toBe("allow");
    expect(routeAccess("/account", "super_admin")).toBe("allow");
    expect(routeAccess("/notifications", "super_admin")).toBe("allow");
    expect(routeAccess("/dashboard", "super_admin")).toBe("allow"); // Super Admin is redirected to Administration by the layout
    // Audit Log: the Auditor designation is not a role, so the page (requireAuditReader) and RLS decide; the proxy lets it through.
    for (const role of APP_ROLES) expect(routeAccess(AUDIT_ROUTE_PREFIX, role), role).toBe("allow");
  });

  it("every admin and workflow page sits under a prefix of the map (no page is outside it by accident)", () => {
    const inMap = (rel: string) => [...ADMIN_ROUTE_PREFIXES, ...WORKFLOW_ROUTE_PREFIXES, AUDIT_ROUTE_PREFIX, APPROVAL_ROUTE_PREFIX, "/dashboard", "/account", "/bantuan", "/notifications", "/akses-ditolak", "/modul-belum-tersedia"].some((p) => `/${rel}`.startsWith(p));

    for (const rel of pages().map((p) => p.replace(/\/?page\.tsx$/, ""))) expect(inMap(rel), rel).toBe(true);
  });

  it("the proxy rewrites to the denial page with status 403 and never caches it", () => {
    const proxy = readFileSync(join(process.cwd(), "src", "lib", "supabase", "proxy.ts"), "utf8");

    expect(proxy).toContain('routeAccess(pathname, forbiddenRole) === "forbidden"');
    expect(proxy).toContain('NextResponse.rewrite(new URL("/akses-ditolak", request.url), { status: 403 })');
    expect(proxy).toContain("private, no-store");
  });
});
