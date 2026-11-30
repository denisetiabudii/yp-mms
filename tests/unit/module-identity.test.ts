import { describe, expect, it } from "vitest";

import { managementItems, workspaceItems } from "@/components/layout/app-sidebar";
import { moduleOf } from "@/lib/module-identity";

describe("module identity mapping", () => {
  it("maps each module to the agreed identity", () => {
    const expected: Record<string, string> = {
      "/meetings": "meetings", "/calendar": "calendar", "/minutes": "minutes", "/decisions": "minutes", "/action-items": "actions", "/approvals": "approvals",
      "/archive": "archive", "/reports": "reports", "/notifications": "notifications", "/organization": "organization", "/users": "users", "/audit-log": "audit", "/account": "account", "/participants": "meetings", "/dashboard": "dashboard",
    };

    for (const [path, id] of Object.entries(expected)) expect(moduleOf(path), path).toBe(id);
  });

  it("detail, create and edit pages inherit the parent module, in production and demo trees", () => {
    for (const [path, id] of [["/meetings/new", "meetings"], ["/meetings/mtg-001/edit", "meetings"], ["/minutes/mtg-102", "minutes"], ["/action-items/new", "actions"], ["/users/invite", "users"]] as const) {
      expect(moduleOf(path), path).toBe(id);
      expect(moduleOf(`/demo${path}`), `/demo${path}`).toBe(id);
    }
  });

  it("every navigation item has an identity, and unrelated paths have none", () => {
    for (const item of [...workspaceItems, ...managementItems]) expect(moduleOf(item.url), item.url).not.toBeNull();

    expect(moduleOf("/login")).toBeNull();
    expect(moduleOf("/meetingsx")).toBeNull();
  });
});
