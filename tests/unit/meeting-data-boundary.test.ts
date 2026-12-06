import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Batas untuk src/lib/meeting-data. Hanya pembacaan teks, melengkapi
 * tests/unit/authorization-boundary.test.ts (yang tidak diubah).
 */

const ROOT = process.cwd();
const SRC = join(ROOT, "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);

    return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

const files = walk(SRC).map((path) => ({
  rel: relative(ROOT, path).replaceAll("\\", "/"),
  text: readFileSync(path, "utf8"),
}));

const read = (rel: string) => files.find((f) => f.rel === rel)!.text;

/** Semua specifier yang diimpor atau diteruskan sebuah file. */
const specifiers = (text: string) => [...text.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);

const PROTOTYPE_AND_DATA_MODULES = [
  "@/lib/prototype-access",
  "@/lib/prototype",
  "@/lib/meetings",
  "@/lib/minutes",
  "@/lib/actions",
  "@/lib/notifications",
  "@/lib/reports",
  "@/components/auth/viewer-provider",
  "@/lib/meeting-data/dummy",
];

const isAuthority = (f: { rel: string; text: string }) =>
  /^\s*["']use server["']/m.test(f.text) ||
  /\/route\.ts$/.test(f.rel) ||
  f.rel.startsWith("src/lib/auth/") ||
  f.rel.startsWith("src/lib/supabase/") ||
  f.rel.startsWith("src/lib/search/") ||
  f.rel === "src/lib/audit.ts" ||
  f.rel === "src/proxy.ts";

describe("meeting-data boundary", () => {
  it("the shared model and the interface import no data, no prototype code and no Supabase", () => {
    for (const rel of ["src/lib/meeting-data/model.ts", "src/lib/meeting-data/types.ts"]) {
      const bad = specifiers(read(rel)).filter(
        (s) => PROTOTYPE_AND_DATA_MODULES.includes(s) || s.startsWith("@supabase") || s.startsWith("@/lib/supabase"),
      );

      expect(bad, rel).toEqual([]);
    }
  });

  it("server actions, route handlers and auth code never import the dummy meeting source", () => {
    const offenders = files
      .filter(isAuthority)
      .filter((f) => specifiers(f.text).includes("@/lib/meeting-data/dummy"))
      .map((f) => f.rel);

    expect(offenders).toEqual([]);
  });

  it("only the dummy source depends on prototype modules (server.ts may import the dummy source and nothing else)", () => {
    const offenders = files
      .filter((f) => f.rel.startsWith("src/lib/meeting-data/") && f.rel !== "src/lib/meeting-data/dummy.ts")
      .flatMap((f) =>
        specifiers(f.text)
          .filter((s) => PROTOTYPE_AND_DATA_MODULES.includes(s))
          .filter((s) => !(f.rel === "src/lib/meeting-data/server.ts" && s === "@/lib/meeting-data/dummy"))
          .map((s) => `${f.rel} -> ${s}`),
      );

    expect(offenders).toEqual([]);
  });

  it("server.ts is server-only, takes identity from the session, and NO production file imports the dummy source (no silent prototype fallback)", () => {
    const server = read("src/lib/meeting-data/server.ts");

    expect(server).toMatch(/^import "server-only";/m);
    expect(server).toContain("getSessionState()");
    expect(server).toContain('redirect("/login")');

    const importers = files
      .filter((f) => !f.rel.startsWith("src/lib/meeting-data/dummy"))
      .filter((f) => specifiers(f.text).includes("@/lib/meeting-data/dummy"))
      .map((f) => f.rel);

    expect(importers).toEqual([]);
    expect(server).toContain("MODULE_UNAVAILABLE_PATH"); // a missing module is stated openly, never served with sample data
  });

  it("useVisibleMeetings has no remaining consumers (every meeting list comes from the server now)", () => {
    const consumers = files
      .filter((f) => f.rel !== "src/components/auth/viewer-provider.tsx")
      // Pemakaian nyata (impor atau pemanggilan), bukan sekadar menyebut namanya di komentar.
      .filter((f) => /\buseVisibleMeetings\s*\(|import\s*\{[^}]*\buseVisibleMeetings\b/.test(f.text))
      .map((f) => f.rel);

    // Dihapus dalam langkah pembersihan tersendiri setelah semua konsumen diverifikasi.
    expect(consumers).toEqual([]);
  });

  it("migrated pages load data through getMeetingQueries and no longer read the dummy arrays or the visibility hook", () => {
    const migrated = [
      "src/app/(dashboard)/meetings/page.tsx",
      "src/app/(dashboard)/meetings/[id]/page.tsx",
      "src/app/(dashboard)/meetings/[id]/edit/page.tsx",
      "src/app/(dashboard)/minutes/page.tsx",
      "src/app/(dashboard)/minutes/[id]/page.tsx",
      "src/app/(dashboard)/calendar/page.tsx",
      "src/app/(dashboard)/participants/page.tsx",
      "src/app/(dashboard)/approvals/page.tsx",
      "src/app/(dashboard)/archive/page.tsx",
      "src/app/(dashboard)/dashboard/page.tsx",
      "src/app/(dashboard)/decisions/page.tsx",
      "src/app/(dashboard)/action-items/new/page.tsx",
    ];

    for (const rel of migrated) {
      const text = read(rel);

      expect(text, rel).toContain("getMeetingQueries");
      expect(text, rel).not.toMatch(/^\s*["']use client["']/m);
      expect(text, rel).not.toMatch(/\b(MEETINGS|useVisibleMeetings|prototypeCan\w+)\b/);
    }
  });

  it("MeetingQueries takes no viewer, role or unit parameter (identity never comes from the caller)", () => {
    const text = read("src/lib/meeting-data/types.ts");

    expect(text).toMatch(/listVisible\(\): Promise<Meeting\[\]>;/);
    expect(text).toMatch(/getById\(id: string\): Promise<MeetingDetail \| null>;/);
  });
});
