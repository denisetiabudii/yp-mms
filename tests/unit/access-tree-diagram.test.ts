import { describe, expect, it } from "vitest";

import { buildAccessTree, defaultCollapsed, DIAGRAM_BOX, layoutDiagram, type TreeInput, type TreeNode } from "@/lib/access-tree";

const node = (id: string, parentId: string | null, kind: TreeNode["kind"]): TreeNode => ({ id, parentId, kind, name: id.toUpperCase(), code: null, isActive: true });
const base = (extra: TreeNode[] = []): TreeInput => ({
  nodes: [node("g", null, "grup"), node("u1", "g", "unit"), node("d1", "u1", "departemen"), node("d2", "u1", "departemen"), node("v1", "d1", "divisi"), ...extra],
  people: [],
  positions: [],
  nodePositions: [],
  assignments: [],
  scopes: [],
});
const all = (input: TreeInput) => new Set(input.nodes.map((n) => n.id));
const layout = (input: TreeInput, expanded = all(input)) => layoutDiagram(buildAccessTree(input), expanded);

describe("diagram layout grows with the organisation", () => {
  it("places every visible node once, one level per row, parents centred over their children, with no overlap on a row", () => {
    const l = layout(base());
    const by = new Map(l.nodes.map((n) => [n.node.id, n]));

    expect(l.nodes).toHaveLength(5);
    expect(by.get("g")!.y).toBe(0);
    expect(by.get("u1")!.y).toBe(DIAGRAM_BOX.h + DIAGRAM_BOX.gapY);
    expect(by.get("v1")!.y).toBe(3 * (DIAGRAM_BOX.h + DIAGRAM_BOX.gapY));

    const centre = (id: string) => by.get(id)!.x + DIAGRAM_BOX.w / 2;

    expect(centre("u1")).toBeCloseTo((centre("d1") + centre("d2")) / 2);

    const row = l.nodes.filter((n) => n.depth === 2).sort((a, b) => a.x - b.x);

    expect(row[1].x).toBeGreaterThanOrEqual(row[0].x + DIAGRAM_BOX.w);
    expect(l.edges).toHaveLength(4);
  });

  it("a new unit appears automatically: more nodes, a wider diagram, and an edge from the group", () => {
    const before = layout(base());
    const after = layout(base([node("u2", "g", "unit"), node("d3", "u2", "departemen")]));

    expect(after.nodes).toHaveLength(before.nodes.length + 2);
    expect(after.width).toBeGreaterThan(before.width);
    expect(after.edges.filter((e) => e.from === "g")).toHaveLength(2);

    const rows = new Map<number, number[]>();

    for (const n of after.nodes) rows.set(n.depth, [...(rows.get(n.depth) ?? []), n.x]);
    for (const xs of rows.values()) expect(new Set(xs).size).toBe(xs.length); // no two nodes share a slot
  });

  it("a collapsed node hides its descendants but keeps itself; inactive and unknown parents still lay out", () => {
    const input = base();
    const collapsed = layout(input, new Set(["g", "u1"])); // d1 and d2 shown, v1 hidden

    expect(collapsed.nodes.map((n) => n.node.id).sort()).toEqual(["d1", "d2", "g", "u1"]);
    expect(collapsed.nodes.find((n) => n.node.id === "d1")!.hasChildren).toBe(true);
    expect(collapsed.nodes.find((n) => n.node.id === "d1")!.expanded).toBe(false);

    const orphan = layout(base([node("x", "missing-parent", "unit")]));

    expect(orphan.nodes.map((n) => n.node.id)).toContain("x"); // an orphan is a root of its own
  });
});

describe("default view of a big tree", () => {
  it("a small tree is fully open; a big one opens only to the units", () => {
    const small = buildAccessTree(base());

    expect(defaultCollapsed(small, 5).size).toBe(0);

    const many = Array.from({ length: 14 }, (_, i) => node(`x${i}`, "u1", "departemen"));
    const big = buildAccessTree(base(many));

    expect([...defaultCollapsed(big, 19)]).toEqual(["u1"]); // the unit with departments is collapsed; the group stays open
  });
});
