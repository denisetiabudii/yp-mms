import { describe, expect, it } from "vitest";

import { isStaleActionError } from "@/lib/stale-action-error";

describe("stale or redirected Server Action responses", () => {
  it("recognises the browser's messages and nothing else", () => {
    expect(isStaleActionError(new Error("An unexpected response was received from the server."))).toBe(true);
    expect(isStaleActionError(new Error('Server Action "abc123" was not found on the server.'))).toBe(true);
    expect(isStaleActionError(new Error("Gagal memuat organisasi"))).toBe(false);
    expect(isStaleActionError(undefined)).toBe(false);
  });
});
