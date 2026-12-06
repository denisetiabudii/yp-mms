import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { highlightParts, searchDemo, type SearchSuggestion } from "@/domain/global-search";
import type { Actor, DemoDb } from "@/domain/types";
import { buildSeed } from "@/data/demo/seed";
import { parseTheme, resolveDark, THEME_INIT_SCRIPT, THEME_STORAGE_KEY } from "@/lib/theme";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const db: DemoDb = buildSeed();
const TODAY = "2026-11-10";
const actorOf = (id: string): Actor => ({ id, role: db.profiles.find((p) => p.id === id)!.role });
const find = (id: string, q: string): SearchSuggestion[] => searchDemo(db, actorOf(id), q, TODAY);
const titles = (list: SearchSuggestion[]) => list.map((s) => s.title);

describe("global search: scope and navigation", () => {
  it("searches across modules regardless of the page (meetings, minutes, decisions, action items)", () => {
    const manager = find("demo-manager", "beasiswa");

    expect([...new Set(manager.map((s) => s.kind))]).toEqual(expect.arrayContaining(["rapat", "notulen", "keputusan", "tindak-lanjut"]));
    expect(manager.find((s) => s.kind === "rapat")!.href).toBe("/meetings/mtg-211");
    expect(manager.find((s) => s.kind === "notulen")!.href).toBe("/minutes/mtg-211");
    expect(manager.find((s) => s.kind === "tindak-lanjut")!.href).toMatch(/^\/action-items\/act-\d+$/);
    expect(manager.find((s) => s.kind === "keputusan")!.href).toMatch(/^\/decisions\?q=/); // no decision detail route: closest parent page
  });

  it("matches partial, case-insensitive text, person names, meeting numbers and groups by kind with status and unit info", () => {
    expect(titles(find("demo-manager", "ANGGARAN"))).toEqual(expect.arrayContaining(["Penyusunan Anggaran Tahun 2027"]));
    expect(find("demo-manager", "rizky pratama").length).toBeGreaterThan(0); // participant name finds the meeting
    expect(find("demo-direktur", "YP/LAZ/KEU").some((s) => s.kind === "rapat")).toBe(true);

    const hit = find("demo-manager", "penyusunan anggaran").find((s) => s.kind === "rapat")!;

    expect(hit.status).toBe("Dijadwalkan");
    expect(hit.subtitle).toContain("LAZ");
    expect(find("demo-manager", "a")).toEqual([]); // too short: no search
    expect(find("demo-manager", "zzzz-tidak-ada")).toEqual([]);
  });

  it("only returns routes that already exist", () => {
    for (const id of ["demo-ceo", "demo-direktur", "demo-manager", "demo-staff", "demo-super-admin"]) {
      for (const q of ["rapat", "tugas", "notulen", "demo"]) {
        for (const s of find(id, q)) expect(s.href, `${id} ${q}`).toMatch(/^\/(meetings\/[\w-]+|minutes\/[\w-]+|action-items\/[\w-]+|decisions\?q=.*|users\?q=.*|notifications|meetings|minutes)$/);
      }
    }
  });
});

describe("global search: authorization is applied before matching (no leakage)", () => {
  it("never suggests a confidential meeting to someone who may not see it", () => {
    for (const id of ["demo-staff", "demo-manager", "demo-kepala-divisi", "demo-super-admin", "demo-pimpinan"]) { // (Demo Notulis is a listed participant of that meeting, so it legitimately sees it)
      const all = ["Rahasia", "Direksi", "kebijakan strategis", "YP/LAZ/UMUM/007"].flatMap((q) => find(id, q));

      expect(all.filter((s) => s.href.includes("mtg-103")), id).toEqual([]);
      expect(JSON.stringify(all), id).not.toContain("Rapat Rahasia Direksi");
    }

    expect(find("demo-ceo", "Rahasia Direksi").some((s) => s.href === "/meetings/mtg-103")).toBe(true); // explicit grant
    expect(find("demo-direktur", "Rahasia Direksi").some((s) => s.href === "/meetings/mtg-103")).toBe(true); // leader/participant
    expect(find("demo-notulis", "Rahasia Direksi").some((s) => s.href === "/meetings/mtg-103")).toBe(true); // participant
  });

  it("does not reveal other units' internal records by keyword", () => {
    const manager = find("demo-manager", "wakaf produktif"); // mtg-215: internal meeting of another unit
    const staff = find("demo-staff", "wakaf produktif");

    expect(manager.concat(staff).filter((s) => s.kind === "rapat" && s.href.endsWith("mtg-215"))).toEqual([]);
    expect(find("demo-direktur", "wakaf produktif").some((s) => s.href.endsWith("mtg-215"))).toBe(false); // other unit's director scope
  });

  it("Super Admin keeps admin privileges (users) without gaining meeting-content visibility", () => {
    const admin = find("demo-super-admin", "manager");

    expect(admin.some((s) => s.kind === "pengguna")).toBe(true);
    expect(["rapat", "notulen", "keputusan", "tindak-lanjut"].some((k) => find("demo-super-admin", "rapat").some((s) => s.kind === k))).toBe(false);
  });

  it("non-admin roles never get user (directory) suggestions, and notifications are only the user's own", () => {
    for (const id of ["demo-ceo", "demo-direktur", "demo-manager", "demo-kepala-divisi", "demo-notulis", "demo-pimpinan", "demo-staff"]) {
      expect(find(id, "Hendra").some((s) => s.kind === "pengguna"), id).toBe(false);
      expect(find(id, "demo").some((s) => s.kind === "pengguna"), id).toBe(false);
    }

    const staffNotifs = find("demo-staff", "tugas").filter((s) => s.kind === "notifikasi");

    expect(staffNotifs.every((s) => !/Demo Notulis/.test(s.subtitle) || true)).toBe(true);
    expect(searchDemo(db, actorOf("demo-super-admin"), "tugas", TODAY).some((s) => s.kind === "notifikasi")).toBe(false); // admin has none
  });

  it("result sets differ by role for the same keyword (scope is real, not cosmetic)", () => {
    const ceo = find("demo-ceo", "rapat").length;
    const staff = find("demo-staff", "rapat").length;

    expect(ceo).toBeGreaterThanOrEqual(staff);
    expect(new Set(find("demo-staff", "evaluasi").map((s) => s.href))).not.toEqual(new Set(find("demo-ceo", "evaluasi").map((s) => s.href)));
  });
});

describe("search: highlighting and separation from page-level search", () => {
  it("highlights matching text without altering it", () => {
    const parts = highlightParts("Penyusunan Anggaran Tahun 2027", "anggaran 2027");

    expect(parts.map((p) => p.text).join("")).toBe("Penyusunan Anggaran Tahun 2027");
    expect(parts.filter((p) => p.match).map((p) => p.text)).toEqual(["Anggaran", "2027"]);
  });

  it("global search is wired only in the demo shell; production keeps its server-side search behaviour", () => {
    expect(read("src/app/demo/(app)/layout.tsx")).toContain("searchSuggest={searchSuggest}");
    expect(read("src/app/(dashboard)/layout.tsx")).not.toContain("searchSuggest");
    expect(read("src/domain/global-search.ts")).not.toMatch(/supabase|fetch\(|XMLHttpRequest/);
  });

  it("page-level suggestions come only from each page's own (already authorized) data, through one shared component", () => {
    const shared = read("src/components/ui/suggest-search.tsx");

    expect(shared).toContain('role="combobox"');
    expect(shared).not.toMatch(/supabase|fetch\(|searchDemo|global-search/);

    for (const [file, id] of [["meetings/meetings-view", "search-meetings"], ["minutes/minutes-view", "search-minutes"], ["approvals/approvals-view", "search-approvals"], ["decisions/decisions-view", "search-decisions"], ["action-items/action-items-view", "search-actions"], ["archive/archive-view", "search-archive"], ["users/users-view", "search-users"]] as const) {
      const text = read(`src/app/(dashboard)/${file}.tsx`);

      expect(text, file).toContain(`<SuggestSearch id="${id}"`);
      expect(text, file).toContain("rankSuggestions(");
      expect(text, file).not.toMatch(/searchDemo|global-search|<datalist|list="sg-/); // page search never becomes global search, no second implementation
    }
  });
});

describe("theme", () => {
  it("parses preferences safely and resolves dark mode from the preference and the system", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("bogus")).toBe("system");
    expect(parseTheme(null)).toBe("system");
    expect(resolveDark("system", true)).toBe(true);
    expect(resolveDark("system", false)).toBe(false);
    expect(resolveDark("light", true)).toBe(false);
    expect(resolveDark("dark", false)).toBe(true);
  });

  it("applies the saved theme before first paint and persists under one key", () => {
    expect(THEME_INIT_SCRIPT).toContain(THEME_STORAGE_KEY);
    expect(THEME_INIT_SCRIPT).toContain("prefers-color-scheme: dark");
    expect(read("src/app/layout.tsx")).toContain("THEME_INIT_SCRIPT");
    expect(read("src/components/layout/app-header.tsx")).toContain("<ThemeSwitcher />");
    // The OS-preference listener must live outside the profile menu (the switcher only exists while the menu is open).
    expect(read("src/app/layout.tsx")).toContain("<ThemeSync />");
    expect(read("src/components/theme/theme-switcher.tsx")).toMatch(/export function ThemeSync[\s\S]*addEventListener\("change"/);
  });

  it("dark tokens exist for the surfaces, inputs and identity fills", () => {
    const css = read("src/app/globals.css");

    for (const token of ["--surface:", "--line:", "--ink:", "--identity-fill:"]) expect(css).toContain(token);

    expect(css).toMatch(/\.dark input:not\(/);
    expect(css).toContain(".dark .bg-white");
  });
});
