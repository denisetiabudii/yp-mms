import { describe, expect, it } from "vitest";

import { scopeOptionsBelow, toggleAllScope, toggleScope, wholeScopeLabel } from "@/lib/scope-options";

const nodes = [
  { id: "g", name: "Grup", kind: "grup", parentId: null },
  { id: "u1", name: "Unit 1", kind: "unit", parentId: "g" },
  { id: "d1", name: "Dept 1", kind: "departemen", parentId: "u1" },
  { id: "v1", name: "Divisi 1", kind: "divisi", parentId: "d1" },
  { id: "d2", name: "Dept 2", kind: "departemen", parentId: "u1" },
  { id: "u2", name: "Unit 2", kind: "unit", parentId: "g" },
];

describe("cakupan rapat: seluruh bagian dan turunannya di setiap tingkat", () => {
  it("mencentang satu bagian ikut mencentang semua turunannya, dan melepasnya melepas turunannya", () => {
    const unit = scopeOptionsBelow(nodes, "g");

    expect(toggleScope(unit, [], "u1").sort()).toEqual(["d1", "d2", "u1", "v1"]);
    expect(toggleScope(unit, ["u1", "d1", "d2", "v1", "u2"], "u1")).toEqual(["u2"]);
    expect(toggleScope(unit, [], "d1").sort()).toEqual(["d1", "v1"]);
    expect(toggleScope(scopeOptionsBelow(nodes, "u1"), [], "d1").sort()).toEqual(["d1", "v1"]);
  });

  it("pilihan 'seluruh' memilih semuanya atau mengosongkan, dengan tulisan sesuai tingkat", () => {
    const group = scopeOptionsBelow(nodes, "g");
    const unit = scopeOptionsBelow(nodes, "u1");

    expect(toggleAllScope(group, []).sort()).toEqual(["d1", "d2", "u1", "u2", "v1"]);
    expect(toggleAllScope(group, ["u1", "d1", "d2", "v1", "u2"])).toEqual([]);
    expect(wholeScopeLabel(group)).toBe("Seluruh unit dan semua turunannya");
    expect(wholeScopeLabel(unit)).toBe("Seluruh departemen dan semua turunannya");
    expect(wholeScopeLabel(scopeOptionsBelow(nodes, "d1"))).toBe("Seluruh divisi dan semua turunannya");
  });
});
