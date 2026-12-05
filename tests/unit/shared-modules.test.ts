import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const sources = (dir: string): string[] => readdirSync(join(process.cwd(), dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));
const definedIn = (pattern: RegExp) => sources("src").filter((f) => pattern.test(readFileSync(join(process.cwd(), f), "utf8")));

/** Penjaga: logika yang sudah disatukan tidak disalin lagi. */
describe("shared modules have one definition", () => {
  it.each([
    ["email input cleaning", /function sanitizeEmail\b/, "src/lib/auth/email.ts"],
    ["notification titles", /NOTIFICATION_TITLE: Record</, "src/lib/notifications.ts"],
    ["confirmation flow", /function createConfirmFlow\b/, "src/components/feedback/confirm-flow.ts"],
    ["lookup by id", /const byId = </, "src/domain/core.ts"],
    ["meeting manager roles", /const MEETING_MANAGER_ROLES\b/, "src/lib/auth/capabilities.ts"],
    ["form field", /function Field\(\{\s*id,\s*label,\s*required,\s*error,\s*hint,/, "src/components/ui/form-field.tsx"],
  ])("%s", (_name, pattern, home) => {
    expect(definedIn(pattern)).toEqual([home]);
  });
});
