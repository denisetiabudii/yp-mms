import { describe, expect, it } from "vitest";

import { forSharedReader, type NotificationFeed } from "@/lib/notification-data/model";

describe("notification targets for a Super Admin reader", () => {
  const ok = (href: string) => ({ ok: true as const, href, typeLabel: "Rapat", label: "x", context: "" });
  const feed = {
    items: [],
    readIds: [],
    targets: { a: ok("/meetings/m1"), b: ok("/minutes/m2"), c: ok("/action-items/t1"), d: { ok: false as const, reason: "missing" as const, message: "x" } },
  } as unknown as NotificationFeed;

  it("opens meetings and minutes under Rapat Dibagikan and leaves everything else alone", () => {
    const targets = forSharedReader(feed).targets as Record<string, { href?: string; ok: boolean }>;

    expect(targets.a.href).toBe("/shared-meetings/m1");
    expect(targets.b.href).toBe("/shared-meetings/m2");
    expect(targets.c.href).toBe("/action-items/t1");
    expect(targets.d.ok).toBe(false);
  });
});
