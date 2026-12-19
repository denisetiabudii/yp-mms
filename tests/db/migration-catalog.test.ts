import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

import { catalogProblems, closureOf, listMigrations, syncIndex } from "../../scripts/db/lib.mjs";

/** The documented install order and prerequisites (supabase/modules/INSTALL.md, MIGRATION_INDEX.md). */
const ROOT = process.cwd();
const shim = readFileSync(join(ROOT, "supabase", "modules", "00-platform", "shim.sql"), "utf8");
const all = listMigrations() as { version: string; file: string; sql: string }[];

describe("migration catalog", () => {
  it("lists every migration once, in version order, with earlier prerequisites; the index is current", () => {
    expect(catalogProblems()).toEqual([]);
    expect(syncIndex({ check: true })).toEqual([]);
  });

  it("each migration installs with only its documented prerequisites", async () => {
    // Satu database bertumbuh sepanjang rantai prasyarat; cabang yang berbeda diuji pada database baru.
    for (const m of all) {
      const needed = closureOf(m.version) as string[];
      const skipped = all.filter((x) => x.version < m.version && !needed.includes(x.version));

      if (skipped.length === 0) continue; // seluruh pendahulunya diperlukan: dicakup instalasi berurutan

      const db = new PGlite();

      await db.exec(shim);
      for (const x of all.filter((a) => needed.includes(a.version))) await expect(db.exec(x.sql), `${m.file} needs ${x.file}`).resolves.toBeDefined();
      await db.close();
    }
  }, 900_000);

  it("migrations already applied to the preview database are byte-identical to their recorded fingerprints", () => {
    const recorded = JSON.parse(readFileSync(join(ROOT, "supabase", "modules", "applied-preview.json"), "utf8")) as Record<string, string>;

    expect(Object.keys(recorded)).toHaveLength(117);

    for (const [file, hash] of Object.entries(recorded)) {
      const source = all.find((m) => m.file === file)!;
      const flat = readFileSync(join(ROOT, "supabase", "migrations", file), "utf8");

      // Dibandingkan tanpa CR agar checkout Windows dan Linux sama.
      expect(createHash("sha256").update(flat.replace(/\r\n/g, "\n")).digest("hex"), file).toBe(hash);
      expect(source.sql).toBe(flat);
    }
  });
});
