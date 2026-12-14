import { describe, expect, it } from "vitest";

import { nextSort, paginate, sortRows } from "@/lib/data-table";

const rows = [
  { name: "Budi", at: "2026-12-02" as string | null },
  { name: "andi", at: null },
  { name: "Citra", at: "2026-12-10" as string | null },
];
const value = (r: (typeof rows)[number], key: "name" | "at") => r[key];

describe("data table helpers", () => {
  it("cycles ascending, descending, then back to the original order", () => {
    const first = nextSort<"name" | "at">(null, "name");

    expect(first).toEqual({ key: "name", desc: false });
    expect(nextSort(first, "name")).toEqual({ key: "name", desc: true });
    expect(nextSort({ key: "name", desc: true }, "name")).toBeNull();
    expect(nextSort(first, "at")).toEqual({ key: "at", desc: false });
  });

  it("sorts without mutating and keeps empty values last in both directions", () => {
    expect(sortRows(rows, { key: "name", desc: false }, value).map((r) => r.name)).toEqual(["andi", "Budi", "Citra"]);
    expect(sortRows(rows, { key: "at", desc: false }, value).map((r) => r.name)).toEqual(["Budi", "Citra", "andi"]);
    expect(sortRows(rows, { key: "at", desc: true }, value).map((r) => r.name)).toEqual(["Citra", "Budi", "andi"]);
    expect(sortRows(rows, null, value)).toEqual(rows);
    expect(rows[0].name).toBe("Budi");
  });

  it("splits into pages and clamps a page that no longer exists", () => {
    const list = Array.from({ length: 23 }, (_, i) => i);

    expect(paginate(list, 1, 10)).toMatchObject({ page: 1, pages: 3, from: 1, to: 10, total: 23 });
    expect(paginate(list, 3, 10).rows).toEqual([20, 21, 22]);
    expect(paginate(list, 9, 10).page).toBe(3);
    expect(paginate([], 1, 10)).toMatchObject({ page: 1, pages: 1, from: 0, to: 0, rows: [] });
  });
});
