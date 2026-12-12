import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { UnitTreeNavigator } from "@/components/users/unit-tree-navigator";
import type { OverviewInput, OverviewNode } from "@/lib/users-overview";

const node = (id: string, parentId: string | null, kind: OverviewNode["kind"], name: string): OverviewNode => ({ id, parentId, kind, name, code: null, isActive: true });
const input = (extra: OverviewNode[] = []): OverviewInput => ({
  nodes: [node("g", null, "grup", "Grup Uji"), node("a", "g", "unit", "Unit Alfa"), node("a1", "a", "departemen", "Dept Satu"), ...extra],
  users: [{ id: "u1", name: "Budi", role: "direktur_unit", status: "Aktif", assignments: [{ orgNodeId: "a", positionId: "p" }] }],
  positionNames: new Map([["p", "Direktur"]]),
  scopes: [],
});
const render = (i: OverviewInput) => renderToStaticMarkup(h(UnitTreeNavigator, { input: i, onSelect: () => undefined }));

describe("the Users landing tree follows the organisation", () => {
  it("draws every node as a link that opens that node, with its account count", () => {
    const html = render(input());

    for (const name of ["Grup Uji", "Unit Alfa", "Dept Satu"]) expect(html).toContain(name);
    expect(html).toContain("Unit Alfa: 1 akun. Buka daftar pengguna");
    expect(html).toContain("Dept Satu: 0 akun");
    expect((html.match(/role="link"/g) ?? []).length).toBe(3);
  });

  it("a new unit appears without any change to the component", () => {
    const html = render(input([node("b", "g", "unit", "Unit Baru Beta")]));

    expect(html).toContain("Unit Baru Beta");
    expect((html.match(/role="link"/g) ?? []).length).toBe(4);
  });
});
