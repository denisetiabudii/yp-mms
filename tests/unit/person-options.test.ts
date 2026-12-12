import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PersonOptions } from "@/components/meetings/person-options";
import type { OrgGroup } from "@/domain/org-selection";

const lite = (id: string) => ({ id, name: id, position: "", orgNodeIds: [] as string[] });
const all = [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }, { id: "z", label: "Z" }];
const option = (p: { id: string; label: string }) => h("option", { value: p.id }, p.label);
const group = (nodeId: string, label: string, ids: string[]): OrgGroup => ({ nodeId, label, kind: "unit", depth: 0, people: ids.map(lite) });
const render = (groups: OrgGroup[]) => renderToStaticMarkup(h("select", null, h(PersonOptions<{ id: string; label: string }>, { groups, all, option })));

describe("PersonOptions", () => {
  it("groups people by node in order, lists each person once, and puts the unplaced last", () => {
    const html = render([group("n1", "Unit A", ["a", "b"]), group("n2", "Unit B · Dept", ["b", "c"])]);

    expect(html).toContain('<optgroup label="Unit A"><option value="a">A</option><option value="b">B</option></optgroup>');
    expect(html).toContain('<optgroup label="Unit B · Dept"><option value="c">C</option></optgroup>');
    expect(html).toContain('<optgroup label="Tanpa penempatan"><option value="z">Z</option></optgroup>');
    expect(html.match(/value="b"/g)).toHaveLength(1);
  });

  it("renders a plain list without headings when there is only one section", () => {
    const html = render([]);

    expect(html).not.toContain("optgroup");
    expect(html.match(/<option/g)).toHaveLength(4);
  });
});
