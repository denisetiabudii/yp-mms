import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Batas antara prototipe (data dummy + penyaringan tampilan) dan kode produksi.
 * Hanya pembacaan teks: menjaga agar logika dummy tidak dipakai sebagai penentu akses.
 */

const SRC = join(process.cwd(), "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);

    return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

const files = walk(SRC).map((path) => ({
  rel: relative(process.cwd(), path).replaceAll("\\", "/"),
  text: readFileSync(path, "utf8"),
}));

/** Modul yang hanya berisi data/logika prototipe. */
const PROTOTYPE_MODULES = [
  "@/lib/prototype-access",
  "@/lib/prototype",
  "@/lib/meetings",
  "@/lib/minutes",
  "@/lib/actions",
  "@/lib/notifications",
  "@/lib/reports",
  "@/components/auth/viewer-provider",
];

const imports = (text: string, mod: string) => new RegExp(`from\\s+["']${mod}["']`).test(text);

/** Kode yang menjadi batas otorisasi/produksi: tidak boleh bergantung pada modul prototipe. */
const isAuthority = (f: { rel: string; text: string }) =>
  /^\s*["']use server["']/m.test(f.text) ||
  /\/route\.ts$/.test(f.rel) ||
  f.rel.startsWith("src/lib/auth/") ||
  f.rel.startsWith("src/lib/supabase/") ||
  f.rel.startsWith("src/lib/search/") ||
  f.rel === "src/lib/audit.ts" ||
  f.rel === "src/proxy.ts";

describe("authorization boundary", () => {
  it("the old name-based src/lib/access module is gone and nothing imports it", () => {
    expect(files.some((f) => f.rel === "src/lib/access.ts")).toBe(false);
    expect(files.filter((f) => imports(f.text, "@/lib/access")).map((f) => f.rel)).toEqual([]);
  });

  it("server actions, route handlers and auth/data-access code never import prototype modules", () => {
    const offenders = files
      .filter(isAuthority)
      .flatMap((f) => PROTOTYPE_MODULES.filter((m) => imports(f.text, m)).map((m) => `${f.rel} -> ${m}`));

    expect(offenders).toEqual([]);
  });

  it("server-rendered detail pages gate dummy data with a visibility check and answer notFound()", () => {
    const pages = [
      "src/app/(dashboard)/meetings/[id]/page.tsx",
      "src/app/(dashboard)/meetings/[id]/edit/page.tsx",
      "src/app/(dashboard)/minutes/[id]/page.tsx",
      "src/app/(dashboard)/action-items/[id]/page.tsx",
    ];

    // Halaman rapat sudah membaca lewat MeetingQueries: pemeriksaan keterlihatan dilakukan sumber
    // datanya (src/lib/meeting-data/dummy.ts), bukan lagi di teks halaman. Tes tetap mewajibkan
    // adanya gerbang: halaman harus memakai getById() yang mengembalikan null bila tidak boleh dilihat,
    // dan sumber dummy wajib memanggil prototypeCanViewMeeting() di setiap jalur bacanya.
    const viaQueries = [
      "src/app/(dashboard)/meetings/[id]/page.tsx",
      "src/app/(dashboard)/meetings/[id]/edit/page.tsx",
      "src/app/(dashboard)/minutes/[id]/page.tsx",
    ];

    const dummy = files.find((x) => x.rel === "src/lib/meeting-data/dummy.ts");

    expect(dummy, "dummy meeting source").toBeDefined();
    expect(dummy!.text.match(/prototypeCanViewMeeting\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2);

    for (const rel of pages) {
      const f = files.find((x) => x.rel === rel);

      expect(f, rel).toBeDefined();

      if (viaQueries.includes(rel)) {
        expect(f!.text, rel).toContain("getMeetingQueries(");
        expect(f!.text, rel).toContain(".getById(");
        expect(f!.text, rel).toMatch(/if \(!detail\) notFound\(\);/);
        expect(f!.text, rel).not.toMatch(/\bgetMeeting\(/);
        expect(f!.text, rel).toContain("notFound()");
        continue;
      }

      expect(f!.text, rel).toMatch(/prototypeCanView(Meeting|Action)\(/);
      expect(f!.text, rel).toContain("notFound()");
      expect(f!.text, rel).toContain("getSessionState");
    }
  });

  it("client screens never import the raw MEETINGS / ACTION_ITEMS arrays without a visibility filter", () => {
    const screens = files.filter(
      (f) => /^\s*["']use client["']/m.test(f.text) && f.rel.startsWith("src/app/(dashboard)/"),
    );
    const raw = screens.filter((f) =>
      /import\s*\{[^}]*\b(MEETINGS|ACTION_ITEMS)\b[^}]*\}\s*from\s*["']@\/lib\/(meetings|actions)["']/.test(f.text),
    );

    // archive-view menyaring dengan prototypeCanViewMeeting; layar lain memakai hook ber-filter.
    expect(raw.filter((f) => !/prototypeCanView(Meeting|Action)\(/.test(f.text)).map((f) => f.rel)).toEqual([]);
  });

  it("the notification user-simulator cannot read other users' notifications in production builds", () => {
    const f = files.find((x) => x.rel === "src/app/(dashboard)/notifications/notifications-view.tsx")!;

    expect(f.text).toContain('process.env.NODE_ENV !== "production"');
    // Dengan prop `demo` (Mode Demo) pemilih tidak dipakai sama sekali; tanpa `demo` (produksi) tetap dijaga flag build.
    expect(f.text).toMatch(/SIMULATION_ENABLED && !demo \? simulatedUser : loginName/);
    expect(f.text).toMatch(/\{SIMULATION_ENABLED && !demo && \(/);
  });

  it("the privileged Supabase key stays server-only and out of NEXT_PUBLIC variables", () => {
    const admin = files.find((x) => x.rel === "src/lib/supabase/admin.ts")!;

    expect(admin.text).toContain('import "server-only"');
    expect(files.filter((f) => /NEXT_PUBLIC_[A-Z_]*(SECRET|SERVICE_ROLE)/.test(f.text)).map((f) => f.rel)).toEqual([]);
  });
});
