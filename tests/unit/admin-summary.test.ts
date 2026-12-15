import { describe, expect, it } from "vitest";

import { nodesWithWarnings, summarizeAccounts } from "@/lib/admin-summary";

const account = (id: string, over: Partial<Parameters<typeof summarizeAccounts>[0][number]> = {}) => ({ id, role: "staff" as const, is_active: true, invited_at: null, password_set: true, ...over });

describe("ringkasan Dasbor Admin", () => {
  it("memisahkan aktif, diundang, nonaktif; Super Admin tidak dihitung tanpa penugasan", () => {
    const accounts = [
      account("a"),
      account("b", { invited_at: "2026-12-01", password_set: false }),
      account("c", { is_active: false }),
      account("d", { role: "super_admin" }),
    ];

    expect(summarizeAccounts(accounts, new Set(["a"]))).toEqual({ total: 4, active: 2, invited: 1, inactive: 1, unassigned: 1 });
  });

  it("hanya unit aktif yang punya peringatan", () => {
    const node = (id: string, isActive: boolean) => ({ id, parentId: null, kind: "unit" as const, name: id, code: null, isActive });
    const result = nodesWithWarnings({ nodes: [node("hidup", true), node("mati", false)], positions: [], nodePositions: [], assignments: [], people: [], scopes: [] });

    expect(result.map((n) => n.id)).toEqual(["hidup"]);
    expect(result[0].warnings.length).toBeGreaterThan(0);
  });
});
