import { beforeEach, describe, expect, it, vi } from "vitest";

type Call = { method: string; args: unknown[] };

const state = {
  user: { id: "u1" } as { id: string } | null,
  result: { data: [] as unknown[], error: null as null | { code?: string; message: string } },
  calls: [] as Call[],
  created: 0,
};

function builder() {
  const b: Record<string, unknown> = {};
  for (const method of ["select", "is", "ilike", "order", "limit"]) {
    b[method] = (...args: unknown[]) => {
      state.calls.push({ method, args });
      return method === "limit" ? Promise.resolve(state.result) : b;
    };
  }
  return b;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    state.created += 1;
    return {
      auth: { getUser: async () => ({ data: { user: state.user } }) },
      from: (table: string) => {
        state.calls.push({ method: "from", args: [table] });
        return builder();
      },
    };
  },
}));

const { searchMinutesAction } = await import("@/lib/search/actions");

const callsOf = (method: string) => state.calls.filter((c) => c.method === method);

beforeEach(() => {
  state.user = { id: "u1" };
  state.result = { data: [], error: null };
  state.calls = [];
  state.created = 0;
});

describe("searchMinutesAction", () => {
  it("does not touch the database for short, empty or non-string input", async () => {
    expect(await searchMinutesAction("a")).toEqual([]);
    expect(await searchMinutesAction("   ")).toEqual([]);
    expect(await searchMinutesAction(undefined as unknown as string)).toEqual([]);
    expect(state.created).toBe(0);
  });

  it("returns nothing and never queries when nobody is signed in", async () => {
    state.user = null;
    expect(await searchMinutesAction("rapat")).toEqual([]);
    expect(callsOf("from")).toHaveLength(0);
  });

  it("queries the RLS-protected meetings table and nothing else", async () => {
    await searchMinutesAction("anggaran");
    expect(callsOf("from")[0].args).toEqual(["meetings"]);
    expect(callsOf("ilike")[0].args).toEqual(["title", "%anggaran%"]);
    expect(callsOf("limit")[0].args).toEqual([5]);
  });

  it("escapes LIKE wildcards so user input cannot widen the search", async () => {
    await searchMinutesAction("100%_\\ok");
    expect(callsOf("ilike")[0].args[1]).toBe("%100\\%\\_\\\\ok%");
  });

  it("strips control characters and caps the length", async () => {
    await searchMinutesAction("ra\u0000pat\u0007 " + "x".repeat(300));
    const pattern = String(callsOf("ilike")[0].args[1]);
    expect(pattern).not.toMatch(/[\u0000-\u001f]/);
    expect(pattern.length).toBeLessThanOrEqual(100 + 2);
  });

  it("maps rows to Indonesian labels and a detail link", async () => {
    state.result = {
      data: [{ id: "m-1", title: "Rapat Anggaran", starts_at: "2026-12-01T03:00:00Z", status: "dijadwalkan" }],
      error: null,
    };
    expect(await searchMinutesAction("anggaran")).toEqual([
      { id: "m-1", title: "Rapat Anggaran", date: expect.stringMatching(/2026/), status: "Dijadwalkan", href: "/meetings/m-1" },
    ]);
  });

  it("throws (instead of pretending there are no results) when the query fails", async () => {
    state.result = { data: [], error: { code: "42P01", message: "relation does not exist" } };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(searchMinutesAction("anggaran")).rejects.toThrow("Pencarian gagal");
    spy.mockRestore();
  });
});
