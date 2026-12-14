import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isDemoPath, parseDemoFlag } from "@/lib/demo/config";

/**
 * Pengecualian proxy untuk /demo harus sempit, hanya aktif bila flag benar, dan tidak boleh melemahkan
 * perlindungan satu pun rute produksi.
 */

const created = { count: 0 };

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => {
    created.count += 1;

    return {
      auth: { getClaims: async () => ({ data: null }), signOut: async () => ({ error: null }) },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    };
  },
}));

const req = (path: string) => new NextRequest(new URL(path, "http://localhost:3000"));

async function loadProxy(flag: string | undefined) {
  vi.resetModules();

  if (flag === undefined) delete process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED;
  else process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED = flag;

  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";

  return (await import("@/proxy")).proxy;
}

const original = process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED;

beforeEach(() => {
  created.count = 0;
});

afterEach(() => {
  if (original === undefined) delete process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED;
  else process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED = original;
});

describe("demo flag", () => {
  it("is on only for the exact string \"true\"", () => {
    expect(parseDemoFlag("true")).toBe(true);

    for (const value of [undefined, "", "TRUE", "True", "1", "yes", "true ", " true", "false", "0"]) {
      expect(parseDemoFlag(value), String(value)).toBe(false);
    }
  });
});

describe("isDemoPath", () => {
  it("accepts only /demo and /demo/...", () => {
    for (const ok of ["/demo", "/demo/", "/demo/login", "/demo/meetings/mtg-001"]) {
      expect(isDemoPath(ok), ok).toBe(true);
    }
  });

  it("rejects look-alikes and every production path", () => {
    const bad = [
      "/demonstration",
      "/demo-x",
      "/demox/login",
      "/DEMO",
      "/Demo/login",
      "//demo",
      "/demo%2Flogin",
      "/dashboard",
      "/meetings",
      "/users",
      "/login",
      "/",
      "",
    ];

    for (const path of bad) expect(isDemoPath(path), path).toBe(false);
  });
});

describe("proxy with demo enabled", () => {
  it("lets /demo pages through WITHOUT creating a Supabase client", async () => {
    const proxy = await loadProxy("true");

    for (const path of ["/demo", "/demo/login", "/demo/meetings/mtg-001?tab=x"]) {
      const res = await proxy(req(path));

      expect(res.status, path).toBe(200);
      expect(res.headers.get("location"), path).toBeNull();
    }

    expect(created.count).toBe(0);
  });

  it("still sends anonymous visitors of look-alike paths to /login", async () => {
    const proxy = await loadProxy("true");

    for (const path of ["/demonstration", "/demo-x", "/DEMO", "/Demo/login", "/demo%2Flogin"]) {
      const res = await proxy(req(path));

      expect(res.status, path).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname, path).toBe("/login");
    }
  });
});

describe("proxy with demo disabled or unset", () => {
  it("treats /demo like any other protected path", async () => {
    for (const flag of [undefined, "", "false", "TRUE", "1"]) {
      const proxy = await loadProxy(flag);
      const res = await proxy(req("/demo/login"));

      expect(res.status, String(flag)).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname, String(flag)).toBe("/login");
    }
  });
});

/** Semua rute nyata di src/app (selain publik dan demo), diturunkan dari sistem berkas. */
function discoverRoutes(): { route: string; physical: string }[] {
  const root = join(process.cwd(), "src", "app");
  const routes: { route: string; physical: string }[] = [];

  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);

      if (statSync(full).isDirectory()) walk(full);
      else if (name === "page.tsx" || name === "route.ts") {
        const segments = relative(root, dir)
          .split(sep)
          .filter(Boolean)
          .filter((s) => !/^\(.*\)$/.test(s))
          .map((s) => (/^\[.*\]$/.test(s) ? "abc" : s));

        routes.push({ route: `/${segments.join("/")}`, physical: relative(root, dir).split(sep).join("/") });
      }
    }
  };

  walk(root);

  return routes;
}

describe("every existing production route stays protected (demo enabled)", () => {
  // /api/notifications/dispatch: open at the proxy but protected by CRON_SECRET in the route itself (tested in proxy.test.ts).
  const PUBLIC = ["/login", "/forgot-password", "/auth/confirm", "/auth/google", "/auth/callback", "/login/verifikasi", "/reset-password", "/api/notifications/dispatch"];
  const routes = discoverRoutes()
    .map((r) => r.route)
    .filter((r) => !isDemoPath(r));

  it("discovers the real route list", () => {
    expect(routes).toContain("/meetings/abc");
    expect(routes).toContain("/dashboard");
    expect(routes.length).toBeGreaterThan(15);
  });

  it("sends anonymous visitors of every non-public route to /login", async () => {
    const proxy = await loadProxy("true");
    const protectedRoutes = routes.filter((r) => r !== "/" && !PUBLIC.includes(r));

    expect(protectedRoutes.length).toBeGreaterThan(15);

    for (const route of protectedRoutes) {
      const res = await proxy(req(route));

      expect(res.status, route).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname, route).toBe("/login");
    }
  });

  it("only pages physically under src/app/demo can be served as /demo (no route group maps into it)", () => {
    const offenders = discoverRoutes()
      .filter((r) => isDemoPath(r.route))
      .filter((r) => r.physical !== "demo" && !r.physical.startsWith("demo/"))
      .map((r) => `${r.route} <- src/app/${r.physical}`);

    expect(offenders).toEqual([]);
  });
});
