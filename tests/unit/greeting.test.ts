import { describe, expect, it } from "vitest";

import { firstName, greetingFor, isNewAccount } from "@/lib/greeting";

describe("sapaan dasbor", () => {
  it("menyesuaikan jam", () => {
    expect([4, 10, 11, 14, 15, 18, 19, 0, 3].map((h) => greetingFor(h).icon)).toEqual(["pagi", "pagi", "siang", "siang", "sore", "sore", "malam", "malam", "malam"]);
  });

  it("mengenali akun baru dan memakai nama depan", () => {
    const now = Date.parse("2026-12-15T00:00:00Z");

    expect(isNewAccount("2026-12-13T00:00:00Z", now)).toBe(true);
    expect(isNewAccount("2026-12-01T00:00:00Z", now)).toBe(false);
    expect(isNewAccount(null, now)).toBe(false);
    expect(firstName("  Dimas Pratama ")).toBe("Dimas");
  });
});
