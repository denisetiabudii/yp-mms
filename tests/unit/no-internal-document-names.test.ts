import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));
/** Komentar boleh merujuk dokumen; teks yang dirender tidak. */
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[\s;{}(),])\/\/.*$/gm, "$1");

describe("teks di layar", () => {
  it("tidak menyebut dokumen internal (PRD)", () => {
    const offenders = files("src").filter((file) => withoutComments(readFileSync(file, "utf8")).includes("PRD"));

    expect(offenders).toEqual([]);
  });
});
