import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { prefixPath } from "@/components/app-path";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

describe("route prefixing (shared screens work in both trees)", () => {
  it("adds the demo prefix only to internal absolute paths", () => {
    expect(prefixPath("/demo", "/meetings/mtg-001?tab=x")).toBe("/demo/meetings/mtg-001?tab=x");
    expect(prefixPath("/demo", "/")).toBe("/demo/");
    expect(prefixPath("/demo", "https://contoh.test/x")).toBe("https://contoh.test/x");
    expect(prefixPath("/demo", "//contoh.test/x")).toBe("//contoh.test/x");
    expect(prefixPath("/demo", "#bagian")).toBe("#bagian");
    expect(prefixPath("/demo", "mailto:a@b.test")).toBe("mailto:a@b.test");
  });

  it("is the identity in production (empty prefix)", () => {
    for (const path of ["/meetings", "/dashboard?x=1", "https://x.test", ""]) expect(prefixPath("", path)).toBe(path);
  });
});

describe("demo availability is gated at build time", () => {
  it("the root layout loads the Controller only through a literal env check with a dynamic import", () => {
    const layout = read("src/app/layout.tsx");

    expect(layout).toContain('process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED === "true"');
    expect(layout).toContain('await import("@/components/demo/demo-controller")');
    expect(layout).not.toMatch(/^import .*demo-controller/m);
  });

  it("next.config swaps the Controller for an empty stub unless the flag is exactly \"true\"", () => {
    const config = read("next.config.ts");

    expect(config).toContain('process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED === "true"');
    expect(config).toContain("resolveAlias");
    expect(config).toContain("demo-controller-off");
    expect(read("src/components/demo/demo-controller-off.tsx")).toContain("return null");
  });

  it("the /demo layout answers 404 when the flag is off and does no session or data access", () => {
    const layout = read("src/app/demo/layout.tsx");

    expect(layout).toContain("if (!DEMO_MODE_ENABLED) notFound();");
    expect(layout).not.toMatch(/getSessionState|supabase|cookies\(|headers\(/);
  });

  it("the flag is documented in the env example and defaults to off there", () => {
    const example = read("env.local.example");

    expect(example).toContain("NEXT_PUBLIC_DEMO_MODE_ENABLED");
    expect(example).not.toMatch(/^NEXT_PUBLIC_DEMO_MODE_ENABLED=true/m);
  });
});

describe("demo coverage of the application navigation", () => {
  const sidebar = read("src/components/layout/app-sidebar.tsx");
  const urls = [...sidebar.matchAll(/url: "(\/[a-z-]+)"/g)].map((m) => m[1]);

  it("finds the real navigation list", () => {
    expect(urls).toEqual(expect.arrayContaining(["/dashboard", "/calendar", "/meetings", "/minutes", "/decisions", "/action-items", "/approvals", "/archive", "/reports", "/organization", "/users", "/audit-log"]));
  });

  it("every sidebar destination, the header destinations, and every detail/form route has a demo page", () => {
    // "/shared-meetings" is production-only: it lists meetings a manager shared with Super Admin from the database (PRD §5).
    const needed = [...urls.filter((u) => u !== "/shared-meetings"), "/notifications", "/account", "/meetings/new", "/meetings/[id]", "/meetings/[id]/edit", "/minutes/[id]", "/action-items/new", "/action-items/[id]", "/users/invite"];
    const missing = needed.filter((route) => !existsSync(join(root, "src/app/demo/(app)", route, "page.tsx")));

    expect(missing).toEqual([]);
    expect(existsSync(join(root, "src/app/demo/login/page.tsx"))).toBe(true);
  });

  it("no demo page falls back to the old dummy arrays directly", () => {
    const offenders = urls.flatMap((route) => {
      const file = join(root, "src/app/demo/(app)", route, "page.tsx");
      const text = existsSync(file) ? readFileSync(file, "utf8") : "";

      return /\b(MEETINGS|MINUTES|ACTION_ITEMS|PEOPLE)\b/.test(text) ? [route] : [];
    });

    expect(offenders).toEqual([]);
  });
});
