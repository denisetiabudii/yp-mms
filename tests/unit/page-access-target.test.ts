import { describe, expect, it } from "vitest";

import { pageTarget } from "@/lib/page-access-target";

const id = "bee30501-d4d5-43b8-907d-992432d2d79e";

describe("pageTarget", () => {
  it.each([`/meetings/${id}`, `/meetings/${id}/edit`, `/minutes/${id}`, `/shared-meetings/${id}`])("%s watches the meeting", (path) => {
    expect(pageTarget(path)).toEqual({ kind: "meeting", id });
  });

  it("watches a task detail", () => {
    expect(pageTarget(`/action-items/${id}`)).toEqual({ kind: "action", id });
  });

  it.each(["/meetings", "/meetings/new", "/dashboard", "/action-items/new", "/audit-log"])("%s has nothing to watch", (path) => {
    expect(pageTarget(path)).toBeNull();
  });
});
