import { describe, expect, it } from "vitest";

import { scopeOptionsBelow } from "@/lib/scope-options";

const nodes = [
  { id: "g", name: "Grup", kind: "grup", parentId: null },
  { id: "u", name: "Unit", kind: "unit", parentId: "g" },
  { id: "d2", name: "Departemen B", kind: "departemen", parentId: "u", sortOrder: 2 },
  { id: "d1", name: "Departemen A", kind: "departemen", parentId: "u", sortOrder: 1 },
  { id: "v1", name: "Divisi A1", kind: "divisi", parentId: "d1" },
  { id: "off", name: "Nonaktif", kind: "departemen", parentId: "u", isActive: false },
  { id: "x", name: "Unit lain", kind: "unit", parentId: "g" },
];

describe("scopeOptionsBelow", () => {
  it("lists only active descendants of the owner, ordered and nested", () => {
    expect(scopeOptionsBelow(nodes, "u").map((o) => [o.id, o.depth, o.kindLabel])).toEqual([["d1", 0, "Departemen"], ["v1", 1, "Divisi"], ["d2", 0, "Departemen"]]);
  });

  it("never includes the owner, its parent, or siblings, and is empty for a leaf or no owner", () => {
    expect(scopeOptionsBelow(nodes, "u").some((o) => ["u", "g", "x"].includes(o.id))).toBe(false);
    expect(scopeOptionsBelow(nodes, "v1")).toEqual([]);
    expect(scopeOptionsBelow(nodes, "")).toEqual([]);
  });
});
