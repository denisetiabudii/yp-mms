import { describe, expect, it } from "vitest";

import { groupAllPeopleByOrg, type OrgNodeLite, type PersonLite } from "@/domain/org-selection";

const nodes: OrgNodeLite[] = [
  { id: "u1", name: "Unit A", kind: "unit", parentId: "g" },
  { id: "u2", name: "Unit B", kind: "unit", parentId: "g" },
];
const person = (id: string, ...orgNodeIds: string[]): PersonLite => ({ id, name: id, position: "", orgNodeIds });
const people = [person("a", "u1"), person("b", "u2"), person("ceo", "g")];

describe("people grouping for the organizer", () => {
  it("a unit meeting lists its own unit first and keeps group-level people last", () => {
    const labels = groupAllPeopleByOrg(nodes, people, "u1").map((g) => g.label);

    expect(labels[0]).toContain("Langsung");
    expect(labels[labels.length - 1]).toBe("Di luar unit (mis. pimpinan grup)");
  });

  it("a group-level meeting (organizer is not a unit) lists the people placed at the group FIRST", () => {
    const groups = groupAllPeopleByOrg(nodes, people, "g");

    expect(groups[0]).toMatchObject({ nodeId: "tanpa-unit", label: "Tingkat grup (pimpinan grup)" });
    expect(groups[0].people.map((p) => p.id)).toEqual(["ceo"]);
    expect(groups.flatMap((g) => g.people).map((p) => p.id).sort()).toEqual(["a", "b", "ceo"]); // everyone exactly once
  });
});
