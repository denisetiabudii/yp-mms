import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { AUDIT_SINCE_OPTIONS, auditQueryString, auditRange, parseAuditFilters } from "@/lib/audit";
import { groupByActorRole, hoursOfRange, withinLastHours } from "@/lib/audit-groups";
import { canAdminister, canCreateMeeting } from "@/lib/auth/capabilities";
import { APP_ROLES } from "@/lib/auth/roles";
import { CAPABILITIES, grantedCount, verifiableCells } from "@/lib/role-permissions";
import { ALL_ROLES_COVERED, ROLE_DISPLAY_ORDER, roleKey, roleLabel } from "@/lib/role-identity";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const css = read("src/app/globals.css");

describe("role colour identity", () => {
  const defs = [...css.matchAll(/\[data-role="(\w+)"\]\s*\{([^}]*)\}/g)].map((m) => {
    const body = m[2];
    const num = (name: string, fallback: number) => Number(body.match(new RegExp(`--${name}:\\s*([\\d.]+)`))?.[1] ?? fallback);

    return { role: m[1], h: num("rh", NaN), k: num("rk", 1) };
  });

  it("every application role has its own token and the display order covers all roles", () => {
    expect(ALL_ROLES_COVERED).toBe(true);
    for (const role of APP_ROLES) expect(defs.some((d) => d.role === role), role).toBe(true);
    expect([...ROLE_DISPLAY_ORDER].sort()).toEqual([...APP_ROLES].sort());
  });

  it("role colours are distinct (hue, or chroma for the grey role) and a fallback exists", () => {
    const keys = APP_ROLES.map((r) => {
      const d = defs.find((x) => x.role === r)!;

      return `${d.h}/${d.k}`;
    });

    expect(new Set(keys).size).toBe(APP_ROLES.length);
    expect(defs.some((d) => d.role === "unknown")).toBe(true);
  });

  it("unknown roles fall back safely and never borrow another role colour", () => {
    expect(roleKey("hacker")).toBe("unknown");
    expect(roleKey(undefined)).toBe("unknown");
    expect(roleLabel("hacker")).toBe("hacker");
    expect(roleLabel(null)).toBe("Tidak diketahui");
    expect(roleKey("manager")).toBe("manager");
  });

  it("the same role mapping is used by badges, accordion headers and dropdown options", () => {
    expect(read("src/components/ui/role-badge.tsx")).toContain("roleKey(role)");
    expect(read("src/components/ui/role-section.tsx")).toContain("roleKey(role)");
    expect(read("src/app/(dashboard)/users/users-view.tsx")).toContain("data-role={r}");
    expect(read("src/app/demo/(app)/audit-log/page.tsx")).toContain("data-role={r}");
  });
});

describe("organization level colours", () => {
  it("group, unit and department/division have distinct hues", () => {
    const hue = (level: string) => Number(css.match(new RegExp(`\\[data-org-level="${level}"\\][^{]*\\{\\s*--h:\\s*(\\d+)`))?.[1]);

    expect(new Set([hue("grup"), hue("unit"), hue("departemen")]).size).toBe(3);
    expect(read("src/app/(dashboard)/organization/organization-view.tsx")).toContain("data-org-level={node.kind.toLowerCase()}");
    expect(read("src/app/demo/(app)/organization/page.tsx")).toContain("data-org-level={node.kind}");
  });
});

describe("permission matrix (read-only reference)", () => {
  it("agrees with the code that actually enforces the verifiable cells", () => {
    for (const role of APP_ROLES) {
      const cells = verifiableCells(role);

      expect(CAPABILITIES.find((c) => c.id === "admin")!.grants[role].grant === "ya", `admin ${role}`).toBe(cells.admin);
      expect(CAPABILITIES.find((c) => c.id === "meeting-manage")!.grants[role].grant === "ya", `manage ${role}`).toBe(cells["meeting-manage"]);
      expect(canAdminister(role)).toBe(role === "super_admin");
      expect(canCreateMeeting(role)).toBe(["direktur_unit", "manager", "kepala_divisi"].includes(role));
    }
  });

  it("never grants Rahasia content automatically and counts grants per role", () => {
    for (const role of APP_ROLES) expect(CAPABILITIES.find((c) => c.id === "meeting-secret")!.grants[role].grant).toBe("tidak");
    expect(grantedCount("staff")).toBeGreaterThan(0);
    expect(grantedCount("super_admin")).toBeGreaterThan(0);
  });

  it("has no editing controls (read-only)", () => {
    const view = read("src/components/users/permission-matrix.tsx");

    expect(view).not.toMatch(/onChange=|<input|<select|useTransition|fetch\(/);
  });
});

describe("organizational scope: administrative entry points stay Super Admin only (server-side)", () => {
  it("every admin Server Action / route verifies the super_admin role on the server", () => {
    for (const file of ["src/app/(dashboard)/users/actions.ts", "src/app/(dashboard)/organization/actions.ts", "src/app/(dashboard)/users/invite/actions.ts", "src/app/(dashboard)/audit-log/export/route.ts"]) {
      expect(read(file), file).toMatch(/role !== "super_admin"|role === "super_admin"/);
    }

    for (const dir of ["users", "organization", "shared-meetings"]) expect(read(`src/app/(dashboard)/${dir}/layout.tsx`)).toContain('<RoleGate roles={ADMIN_ROLES}>');
    expect(read("src/app/(dashboard)/audit-log/layout.tsx")).toContain("await requireAuditReader()");
  });
});

describe("activity log time filters", () => {
  const NOW = Date.parse("2026-11-10T09:00:00Z");
  const at = (hoursAgo: number) => new Date(NOW - hoursAgo * 3_600_000).toISOString();

  it("offers the required options with hour-accurate windows", () => {
    expect(AUDIT_SINCE_OPTIONS.map((o) => [o.label, o.hours])).toEqual([
      ["24 Jam Terakhir", 24], ["3 Hari Terakhir", 72], ["7 Hari Terakhir", 168], ["30 Hari Terakhir", 720], ["90 Hari Terakhir", 2160],
    ]);
  });

  it("server query bound = now minus N hours (not calendar days), parsed from the URL and kept in links", () => {
    const filters = parseAuditFilters({ rentang: "24" });

    expect(filters.since).toBe("24");
    expect(auditRange(filters, NOW).from).toBe(new Date(NOW - 24 * 3_600_000).toISOString());
    expect(auditRange(parseAuditFilters({ rentang: "2160" }), NOW).from).toBe(new Date(NOW - 2160 * 3_600_000).toISOString());
    expect(auditRange(parseAuditFilters({}), NOW).from).toBeUndefined(); // Semua Waktu
    expect(parseAuditFilters({ rentang: "999" }).since).toBe(""); // unknown values are ignored, not trusted
    expect(auditQueryString({ ...filters, page: 2 })).toContain("rentang=24");
  });

  it("combines with a custom start date by taking the later (narrower) bound", () => {
    expect(auditRange({ from: "2026-11-10", to: "", since: "720" }, NOW).from).toBe("2026-11-10T00:00:00+07:00");
    expect(auditRange({ from: "2026-01-01", to: "", since: "24" }, NOW).from).toBe(new Date(NOW - 24 * 3_600_000).toISOString());
  });

  it("client filter keeps exactly the entries inside the window and excludes older ones", () => {
    const entries = [{ at: at(1), actorRole: "manager" }, { at: at(23.9), actorRole: "staff" }, { at: at(24.1), actorRole: "staff" }, { at: at(100), actorRole: "ceo" }, { at: at(2000), actorRole: "ceo" }, { at: at(3000), actorRole: null }];

    expect(withinLastHours(entries, NOW, hoursOfRange("24")).length).toBe(2);
    expect(withinLastHours(entries, NOW, hoursOfRange("72")).length).toBe(3);
    expect(withinLastHours(entries, NOW, hoursOfRange("168")).length).toBe(4);
    expect(withinLastHours(entries, NOW, hoursOfRange("2160")).length).toBe(5);
    expect(withinLastHours(entries, NOW, null).length).toBe(6);
  });

  it("groups by the actor role at the time, orders by PRD, drops empty groups and counts after filtering", () => {
    const entries = [{ at: at(1), actorRole: "staff" }, { at: at(2), actorRole: "super_admin" }, { at: at(3), actorRole: "staff" }, { at: at(500), actorRole: "manager" }, { at: at(4), actorRole: null }];

    expect(groupByActorRole(entries).map((g) => [g.role, g.entries.length])).toEqual([["super_admin", 1], ["manager", 1], ["staff", 2], ["unknown", 1]]);

    const filtered = groupByActorRole(withinLastHours(entries, NOW, 24));

    expect(filtered.map((g) => [g.role, g.entries.length])).toEqual([["super_admin", 1], ["staff", 2], ["unknown", 1]]);
    expect(filtered.reduce((n, g) => n + g.entries.length, 0)).toBe(4);
  });

  it("entries without a role snapshot are never attributed to a current role", () => {
    expect(groupByActorRole([{ at: at(1), actorRole: null }])[0].role).toBe("unknown");
  });
});
