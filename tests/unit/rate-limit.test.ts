import { describe, expect, it } from "vitest";

import { allowRequest } from "@/lib/rate-limit";

describe("allowRequest", () => {
  it("allows up to the limit per key and again after the window", () => {
    for (let i = 0; i < 3; i += 1) expect(allowRequest("a", 3, 1000, 100 + i)).toBe(true);
    expect(allowRequest("a", 3, 1000, 200)).toBe(false);
    expect(allowRequest("b", 3, 1000, 200)).toBe(true);
    expect(allowRequest("a", 3, 1000, 2000)).toBe(true);
  });
});
