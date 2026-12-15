import { beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

describe("lingkup peserta rapat ditegakkan database", () => {
  let t: TestDb;
  let ids: Record<string, string>;
  let nodes: Record<string, string>;
  let unitA: string;
  let unitB: string;

  const allowed = async (node: string, key: string) =>
    (await t.admin<{ v: boolean }>("select public.meeting_participant_allowed($1, $2) as v", [node, ids[key]]))[0].v;

  beforeAll(async () => {
    t = await createTestDb({ scope: true });
    nodes = await t.orgNodes();
    const units = await t.admin<{ id: string }>("select id from public.org_nodes where kind = 'unit' and is_active order by name limit 2");
    [unitA, unitB] = units.map((u) => u.id);
    ids = await t.seedUsers([
      { key: "a", assignments: [[unitA, "Staff"]] },
      { key: "b", assignments: [[unitB, "Staff"]] },
      { key: "ceo", role: "ceo", assignments: [[nodes.GRUP, "CEO"]] },
    ]);
  });

  it("menerima orang di unit dan di tingkat atasnya, menolak unit lain; rapat grup tidak dibatasi", async () => {
    expect(await allowed(unitA, "a")).toBe(true);
    expect(await allowed(unitA, "ceo")).toBe(true);
    expect(await allowed(unitA, "b")).toBe(false);
    expect(await allowed(nodes.GRUP, "b")).toBe(true);
  });

  it("menerima orang di SEMUA tingkat di atas penyelenggara, bukan hanya induk langsungnya", async () => {
    const [dept] = await t.admin<{ id: string }>("insert into public.org_nodes (parent_id, kind, name) values ($1, 'departemen', 'Departemen Uji Lingkup') returning id", [unitA]);
    const [division] = await t.admin<{ id: string }>("insert into public.org_nodes (parent_id, kind, name) values ($1, 'divisi', 'Divisi Uji Lingkup') returning id", [dept.id]);

    expect(await allowed(division.id, "a")).toBe(true); // unit di atas departemen
    expect(await allowed(division.id, "ceo")).toBe(true); // grup teratas
    expect(await allowed(division.id, "b")).toBe(false); // unit lain tetap ditolak
  });

  it("memasang pemeriksaan pada peserta baru saja", async () => {
    const [row] = await t.admin<{ def: string }>("select pg_get_triggerdef(oid) as def from pg_trigger where tgname = 'meeting_participants_scope'");

    expect(row.def).toContain("AFTER INSERT ON public.meeting_participants");
    expect(row.def).not.toContain("UPDATE");
  });
});
