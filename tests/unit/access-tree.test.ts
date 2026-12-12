import { describe, expect, it } from "vitest";

import { buildAccessTree, type TreeInput } from "@/lib/access-tree";

const node = (id: string, parentId: string | null, kind: "grup" | "unit" | "departemen" | "divisi", name: string, isActive = true) => ({ id, parentId, kind, name, code: null, isActive });
const person = (id: string, name: string, role: TreeInput["people"][number]["role"], isActive = true) => ({ id, name, role, isActive });

const input: TreeInput = {
  nodes: [node("g", null, "grup", "Grup"), node("u1", "g", "unit", "Unit A"), node("u2", "g", "unit", "Unit B"), node("d1", "u1", "departemen", "Dept A1"), node("v1", "d1", "divisi", "Divisi A1a"), node("v2", "d1", "divisi", "Divisi A1b", false)],
  people: [person("ceo", "Cahya", "ceo"), person("dir", "Dewi", "direktur_unit"), person("mgr", "Made", "manager"), person("stf", "Sari", "staff"), person("off", "Oka", "manager", false), person("usa", "Admin A", "super_admin")],
  positions: [{ id: "p-ceo", name: "CEO" }, { id: "p-dir", name: "Direktur" }, { id: "p-mgr", name: "Manager" }, { id: "p-stf", name: "Staff" }],
  nodePositions: [
    { nodeId: "g", positionId: "p-ceo", role: "ceo" },
    { nodeId: "u1", positionId: "p-dir", role: "direktur_unit" },
    { nodeId: "d1", positionId: "p-mgr", role: "manager" },
    { nodeId: "d1", positionId: "p-stf", role: "staff" },
  ],
  assignments: [
    { userId: "ceo", nodeId: "g", positionId: "p-ceo" },
    { userId: "dir", nodeId: "u1", positionId: "p-dir" },
    { userId: "mgr", nodeId: "d1", positionId: "p-mgr" },
    { userId: "stf", nodeId: "d1", positionId: "p-stf" },
    { userId: "off", nodeId: "v1", positionId: "p-mgr" },
  ],
  scopes: [{ userId: "usa", nodeId: "u1" }],
};

describe("access tree (Pohon Hak Akses)", () => {
  const tree = buildAccessTree(input);

  it("lists the roots and the children of a node", () => {
    expect(tree.roots.map((n) => n.id)).toEqual(["g"]);
    expect(tree.children("g").map((n) => n.name)).toEqual(["Unit A", "Unit B"]);
    expect(tree.children("d1").map((n) => n.name)).toEqual(["Divisi A1a", "Divisi A1b"]);
  });

  it("authority flows down: a department sees its director and the CEO as inherited, staff do not carry authority", () => {
    const d = tree.detail("d1")!;

    expect(d.path).toEqual(["Grup", "Unit A", "Dept A1"]);
    expect(d.direct.map((h) => h.person.name).sort()).toEqual(["Made", "Sari"]);
    expect(d.inherited.map((h) => h.person.name).sort()).toEqual(["Cahya", "Dewi"]);
    expect(d.canViewInternal.map((h) => h.person.name).sort()).toEqual(["Cahya", "Dewi", "Made"]);
    expect(d.canManage.map((h) => h.person.name).sort()).toEqual(["Dewi", "Made"]); // the CEO does not manage meetings
    expect(d.canViewInternal.some((h) => h.person.name === "Sari")).toBe(false);
  });

  it("approvers follow authority: the unit director for nodes of the unit, the CEO for the group and for units without a director", () => {
    expect(tree.detail("d1")!.approvers).toMatchObject({ escalatesToCeo: false });
    expect(tree.detail("d1")!.approvers.directors.map((p) => p.name)).toEqual(["Dewi"]);
    expect(tree.detail("u2")!.approvers.escalatesToCeo).toBe(true);
    expect(tree.detail("g")!.approvers.escalatesToCeo).toBe(true);
  });

  it("the administrator is the nearest unit administrator above, otherwise the group", () => {
    expect(tree.detail("d1")!.admin).toMatchObject({ kind: "unit", node: "Unit A" });
    expect(tree.detail("v1")!.admin).toMatchObject({ kind: "unit", node: "Unit A" });
    expect(tree.detail("u2")!.admin).toMatchObject({ kind: "grup" });
  });

  it("warns about empty authority, inactive holders and inactive nodes; inactive people never count as able to manage", () => {
    const warn = (id: string) => tree.detail(id)!.warnings.join(" | ");

    expect(warn("u2")).toContain("Belum ada Direktur/Mudir aktif");
    expect(warn("u2")).toContain("Belum ada pengelola rapat aktif");
    expect(warn("v1")).toContain("Oka nonaktif");
    expect(warn("v2")).toContain("Node ini nonaktif");
    expect(tree.detail("v1")!.canManage.some((h) => h.person.name === "Oka")).toBe(false);
  });

  it("counts active accounts directly and including descendants", () => {
    expect(tree.counts("d1")).toEqual({ direct: 2, total: 2 });
    expect(tree.counts("u1")).toEqual({ direct: 1, total: 3 });
    expect(tree.counts("g").total).toBe(4);
  });
});
