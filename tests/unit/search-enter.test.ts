import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { enterTarget } from "@/lib/suggest";

describe("Enter di pencarian global", () => {
  it("tanpa kecocokan tetap di halaman, dan tidak ada halaman cadangan", () => {
    expect(enterTarget(0, -1, "zzzz", "zzzz")).toBe(-1);
    expect(readFileSync("src/components/layout/global-search.tsx", "utf8")).not.toContain("fallbackRoute");
  });

  it("membuka hasil teratas atau yang dipilih", () => {
    expect(enterTarget(3, -1, "rapat", "rapat")).toBe(0);
    expect(enterTarget(3, 2, "rapat", "rapat")).toBe(2);
  });

  it("tidak membuka hasil lama atau pintasan", () => {
    expect(enterTarget(3, -1, "rapatx", "rapat")).toBe(-1);
    expect(enterTarget(8, -1, "r", "r")).toBe(-1);
    expect(enterTarget(8, -1, "", "")).toBe(-1);
  });
});
