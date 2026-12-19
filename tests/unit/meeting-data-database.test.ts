import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import { detectMeetingModule, resetMeetingModuleMemo, type ProbeClient } from "@/lib/meeting-data/availability";
import { createDatabaseMeetingQueries, mapMeetingRow, unitAndDepartment, wibDateTime, MEETING_SELECT, type MeetingRow, type PersonName, type ReaderClient } from "@/lib/meeting-data/database";
import { buildDirectory, classifyDirectoryError, labelPeople, loadMeetingDirectory, organizerChoices, type DirectoryClient, type DirectoryOrgRow } from "@/lib/meeting-data/directory";

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

const org: DirectoryOrgRow[] = [
  { id: U(1), parent_id: null, kind: "grup", name: "Grup", code: null, is_active: true, sort_order: 0 },
  { id: U(2), parent_id: U(1), kind: "unit", name: "LAZ", code: "LAZ", is_active: true, sort_order: 1 },
  { id: U(3), parent_id: U(2), kind: "departemen", name: "Program", code: "PRG", is_active: true, sort_order: 1 },
  { id: U(4), parent_id: U(3), kind: "divisi", name: "Divisi Lapangan", code: null, is_active: true, sort_order: 2 },
  { id: U(5), parent_id: U(1), kind: "unit", name: "Wakaf", code: "WKF", is_active: true, sort_order: 2 },
  { id: U(6), parent_id: U(5), kind: "departemen", name: "Nonaktif", code: null, is_active: false, sort_order: 1 },
  { id: U(7), parent_id: U(1), kind: "unit", name: "Unit Lama", code: null, is_active: false, sort_order: 3 },
];

describe("production directory (organization, types, people by stable ID)", () => {
  it("groups sub-nodes under their nearest unit; excludes the root group and inactive nodes", () => {
    const d = buildDirectory(org, [{ code: "rutin", name: "Rapat Rutin", is_active: true, sort_order: 1 }, { code: "lama", name: "Lama", is_active: false, sort_order: 2 }], [{ id: U(10), full_name: "Budi", position_label: "Manager Program" }, { id: U(11), full_name: "Citra", position_label: null }]);

    expect(d.units.map((u) => u.name)).toEqual(["LAZ", "Wakaf"]);
    expect(d.units[0]!.sub.map((s) => `${s.kind}:${s.name}`)).toEqual(["departemen:Program", "divisi:Divisi Lapangan"]); // divisi under a departemen still belongs to the unit
    expect(d.units[1]!.sub).toEqual([]);
    expect(d.types).toEqual([{ code: "rutin", name: "Rapat Rutin" }]);
    expect(d.people).toEqual([{ id: U(10), name: "Budi", position: "Manager Program", orgNodeIds: [] }, { id: U(11), name: "Citra", position: "", orgNodeIds: [] }]);
  });

  it("carries each unit's parent group and sub-node parents so the form can count parent users (Tahap F)", () => {
    const d = buildDirectory(org, [], []);

    expect(d.units[0]!.parent).toEqual({ id: U(1), name: "Grup" });
    expect(d.units[0]!.sub.map((x) => x.parentId)).toEqual([U(2), U(3)]);
  });

  it("identity is the ID: duplicate names are distinguished by position in the label only", () => {
    const labels = labelPeople([{ id: U(1), name: "Sari", position: "Manager Program" }, { id: U(2), name: "Sari", position: "Staff Keuangan" }, { id: U(3), name: "Budi", position: "Staff" }]);

    expect(labels.map((l) => l.label)).toEqual(["Sari — Manager Program", "Sari — Staff Keuangan", "Budi — Staff"]);
    expect(labels.map((l) => l.id)).toEqual([U(1), U(2), U(3)]);
  });

  it("classifies database errors: missing objects = not enabled (not a transient failure)", () => {
    for (const code of ["42P01", "42883", "PGRST202", "PGRST205"]) expect(classifyDirectoryError({ code })).toBe("not_enabled");
    expect(classifyDirectoryError({ code: "42501" })).toBe("forbidden");
    expect(classifyDirectoryError({ code: "XX000" })).toBe("error");
    expect(classifyDirectoryError(null)).toBe("error");
  });

  const dirClient = (over: Partial<Record<"org" | "types" | "people", { data?: unknown; error?: { code: string } }>> = {}): DirectoryClient => ({
    from: (table) => ({ select: async () => (table === "org_nodes" ? { data: org, error: null, ...over.org } : { data: [], error: null, ...over.types }) as never }),
    rpc: async () => ({ data: [], error: null, ...over.people }) as never,
  });

  it("loads the directory; failures are reported with a stable priority (not enabled > forbidden > error)", async () => {
    expect((await loadMeetingDirectory(dirClient())).ok).toBe(true);
    expect(await loadMeetingDirectory(dirClient({ people: { data: null, error: { code: "42501" } } }))).toEqual({ ok: false, reason: "forbidden" });
    expect(await loadMeetingDirectory(dirClient({ people: { data: null, error: { code: "42501" }, }, types: { data: null, error: { code: "42P01" } } }))).toEqual({ ok: false, reason: "not_enabled" });
    expect(await loadMeetingDirectory(dirClient({ org: { data: null, error: { code: "08006" } } }))).toEqual({ ok: false, reason: "error" });
  });

  it("offers the group as a meeting owner only when the database says the user may create there", async () => {
    const withAnswer = (answer: unknown, error: { code: string } | null = null): DirectoryClient => ({
      from: (table) => ({ select: async () => (table === "org_nodes" ? { data: org, error: null } : { data: [], error: null }) as never }),
      rpc: async (fn: string) => (fn === "can_create_meeting_at" ? { data: answer, error } : { data: [], error: null }) as never,
    });
    const group = async (client: DirectoryClient) => {
      const r = await loadMeetingDirectory(client);

      return r.ok ? r.directory.group : "failed";
    };

    expect(await group(withAnswer(true))).toEqual({ id: U(1), name: "Grup" });
    expect(await group(withAnswer(false))).toBeUndefined();
    expect(await group(withAnswer(null, { code: "42883" }))).toBeUndefined(); // database without the function: no group option, no failure
  });
});

describe("organizer choices follow the user's creation scope", () => {
  const directory = buildDirectory(org, [], []);

  it("without scope data nothing is filtered (the database still enforces)", () => {
    const all = organizerChoices(directory);

    expect(all.units.map((u) => u.name)).toEqual(["LAZ", "Wakaf"]);
    expect(all.unitSelectable(U(2))).toBe(true);
  });

  it("a manager of one department sees its unit, only that department and its divisions, and must pick one (not the whole unit)", () => {
    const choices = organizerChoices({ ...directory, creatableNodes: [U(3), U(4)] });

    expect(choices.units.map((u) => u.name)).toEqual(["LAZ"]); // Wakaf has nothing for this user
    expect(choices.subsOf(U(2)).map((s) => s.name)).toEqual(["Program", "Divisi Lapangan"]);
    expect(choices.unitSelectable(U(2))).toBe(false);
  });

  it("a unit-level manager may host the whole unit; the meeting being edited is always kept", () => {
    expect(organizerChoices({ ...directory, creatableNodes: [U(2), U(3), U(4)] }).unitSelectable(U(2))).toBe(true);
    expect(organizerChoices({ ...directory, creatableNodes: [U(3)] }, [U(5)]).units.map((u) => u.name)).toEqual(["LAZ", "Wakaf"]);
  });

  it("the loader fills creatableNodes from my_role_scope, ignores unknown ids, and leaves it unset when the function is missing", async () => {
    const client = (scope: { data: unknown; error: { code: string } | null }): DirectoryClient => ({
      from: (table) => ({ select: async () => (table === "org_nodes" ? { data: org, error: null } : { data: [], error: null }) as never }),
      rpc: async (fn: string) => (fn === "my_role_scope" ? scope : { data: [], error: null }) as never,
    });
    const load = async (scope: { data: unknown; error: { code: string } | null }) => {
      const r = await loadMeetingDirectory(client(scope));

      return r.ok ? r.directory.creatableNodes : "failed";
    };

    expect(await load({ data: [U(3), U(99), U(1)], error: null })).toEqual([U(3)]); // unknown id and the group are dropped
    expect(await load({ data: null, error: { code: "42883" } })).toBeUndefined();
  });
});

describe("module availability probe", () => {
  beforeEach(resetMeetingModuleMemo);

  const probe = (table: { code?: string } | null, fn: { code?: string } | null): ProbeClient => ({
    from: () => ({ select: () => ({ limit: async () => ({ data: [], error: table }) }) }),
    rpc: async () => ({ data: [], error: fn }),
  });

  it("is enabled only when both the table and the function exist", async () => {
    expect(await detectMeetingModule(probe(null, null))).toBe("enabled");
    resetMeetingModuleMemo();
    expect(await detectMeetingModule(probe({ code: "PGRST205" }, null))).toBe("not_enabled"); // migration 8 missing
    expect(await detectMeetingModule(probe(null, { code: "PGRST202" }))).toBe("not_enabled"); // migration 10 missing
  });

  it("remembers an enabled module so later pages skip the two probe calls", async () => {
    let calls = 0;
    const counting: ProbeClient = { from: () => ({ select: () => ({ limit: async () => { calls += 1; return { data: [], error: null }; } }) }), rpc: async () => ({ data: [], error: null }) };

    await detectMeetingModule(counting);
    await detectMeetingModule(counting);
    expect(calls).toBe(1);
  });

  it("any other error is thrown, never silently treated as 'use dummy data'", async () => {
    await expect(detectMeetingModule(probe({ code: "08006" }, null))).rejects.toThrow(/gagal/);
    await expect(detectMeetingModule(probe(null, { code: "42501" }))).rejects.toThrow(/gagal/);
  });
});

describe("meeting reader mapping (database row -> UI model)", () => {
  const row: MeetingRow = {
    id: U(50),
    meeting_number: null,
    title: "Rapat Koordinasi",
    purpose: null,
    org_node_id: U(4),
    classification: "rahasia",
    status: "dijadwalkan",
    mode: "hibrida",
    location: "Ruang A",
    meeting_url: "https://meet.example/x",
    starts_at: "2026-12-10T17:30:00+00:00", // 11 Dec 00:30 WIB
    ends_at: "2026-12-10T19:00:00+00:00",
    leader_id: U(10),
    notetaker_id: null,
    moderator_id: U(12),
    row_version: 3,
    meeting_types: { code: "koordinasi" },
    meeting_participants: [{ user_id: U(10), attendance_status: "Hadir" }, { user_id: U(99), attendance_status: "Belum konfirmasi" }],
    meeting_agendas: [{ position: 2, topic: "Kedua", owner_id: null, duration_minutes: null }, { position: 1, topic: "Pertama", owner_id: U(10), duration_minutes: 15 }],
  };
  const names = new Map<string, PersonName>([[U(10), { id: U(10), full_name: "Budi", position_label: "Manager Program" }], [U(12), { id: U(12), full_name: "Dewi", position_label: null }]]);

  it("converts times to WIB wall-clock (date boundary) and never uses the server zone", () => {
    expect(wibDateTime("2026-12-10T17:30:00+00:00")).toEqual({ date: "2026-12-11", time: "00:30" });
    expect(wibDateTime("2026-12-10T16:59:00Z")).toEqual({ date: "2026-12-10", time: "23:59" });
  });

  it("carries the creator id so the edit form can keep the creator as a locked participant", () => {
    expect(mapMeetingRow({ ...row, created_by: U(10) }, names, org).createdById).toBe(U(10));
    expect(mapMeetingRow({ ...row, created_by: null }, names, org).createdById).toBeUndefined();
  });

  it("maps labels, ids, version, source, agenda order, and honest placeholders", () => {
    const m = mapMeetingRow(row, names, org);

    expect(m).toMatchObject({
      id: U(50), number: "", title: "Rapat Koordinasi", typeId: "koordinasi", date: "2026-12-11", startTime: "00:30", endTime: "02:00",
      mode: "Hibrida", classification: "Rahasia", status: "Dijadwalkan", leader: "Budi", leaderId: U(10), moderator: "Dewi", moderatorId: U(12),
      notetaker: "", minuteStatus: "Belum dibuat", decisionCount: 0, actionItemCount: 0, version: 3, source: "database", orgNodeId: U(4),
      link: "https://meet.example/x",
    });
    expect(m.agenda.map((a) => `${a.order}:${a.topic}:${a.owner}`)).toEqual(["1:Pertama:Budi", "2:Kedua:"]);
    expect(m.participants.map((p) => `${p.name}|${p.position}|${p.attendance}`)).toEqual(["Budi|Manager Program|Hadir", "(nama tidak tersedia)||Belum konfirmasi"]);
    expect(m.participantIds).toEqual([U(10), U(99)]);
  });

  it("derives unit and department from the owning node (divisi under a departemen belongs to the unit)", () => {
    const lite = org.map((n) => ({ id: n.id, parent_id: n.parent_id, kind: n.kind }));

    expect(unitAndDepartment(U(2), lite)).toEqual({ unitId: U(2) });
    expect(unitAndDepartment(U(3), lite)).toEqual({ unitId: U(2), departmentId: U(3) });
    expect(unitAndDepartment(U(4), lite)).toEqual({ unitId: U(2), departmentId: U(4) });
    expect(unitAndDepartment("unknown", lite)).toEqual({ unitId: "unknown" });
  });
});

describe("meeting reader flow (queries go through the user's session client; errors are not swallowed)", () => {
  const row = { ...({} as MeetingRow), id: U(50), meeting_number: null, title: "Rapat", purpose: null, org_node_id: U(3), classification: "umum", status: "dijadwalkan", mode: "luring", location: "A", meeting_url: null, starts_at: "2026-12-10T02:00:00Z", ends_at: "2026-12-10T03:00:00Z", leader_id: U(10), notetaker_id: null, moderator_id: null, row_version: 1, meeting_types: { code: "rutin" }, meeting_participants: [{ user_id: U(10), attendance_status: "Belum konfirmasi" }], meeting_agendas: [] } as MeetingRow;

  function client(over: { list?: { data: unknown; error: { code: string } | null }; single?: { data: unknown; error: null }; manage?: { data: unknown; error: { code: string } | null } } = {}) {
    const calls: string[] = [];
    const c: ReaderClient = {
      from: (table) => {
        calls.push(`from:${table}`);

        const list = table === "meetings" ? (over.list ?? { data: [row], error: null }) : { data: org.map((n) => ({ id: n.id, parent_id: n.parent_id, kind: n.kind })), error: null };

        return {
          select: (cols: string) => {
            calls.push(`select:${cols === MEETING_SELECT ? "meetings" : table}`);

            return Object.assign(Promise.resolve(list as never), {
              order: () => Promise.resolve(list as never),
              gte: (col: string, value: string) => {
                calls.push(`gte:${col}`);
                expect(Date.parse(value)).toBeLessThan(Date.now());

                return { order: () => ({ limit: (n: number) => { calls.push(`limit:${n}`); return Promise.resolve(list as never); } }) };
              },
              eq: () => ({ maybeSingle: () => Promise.resolve((over.single ?? { data: row, error: null }) as never) }),
            }) as never;
          },
        };
      },
      rpc: async (fn, args) => {
        calls.push(`rpc:${fn}:${JSON.stringify(args)}`);

        return (fn === "visible_people" ? { data: [{ id: U(10), full_name: "Budi", position_label: "Manager" }], error: null } : (over.manage ?? { data: true, error: null })) as never;
      },
    };

    return { c, calls };
  }

  it("lists visible meetings and resolves names for the unique involved ids only", async () => {
    const { c, calls } = client();
    const list = await createDatabaseMeetingQueries(c).listVisible();

    expect(list).toHaveLength(1);
    expect(list[0]!.leader).toBe("Budi");
    expect(calls).toContain(`rpc:visible_people:${JSON.stringify({ p_ids: [U(10)] })}`);
    // Windowed and capped in the database (PRD §9), not filtered in the browser.
    expect(calls).toEqual(expect.arrayContaining(["gte:starts_at", "limit:1000"]));
  });

  it("a database error is thrown, not turned into an empty list", async () => {
    const { c } = client({ list: { data: null, error: { code: "42501" } } });

    await expect(createDatabaseMeetingQueries(c).listVisible()).rejects.toThrow(/Gagal membaca rapat/);
  });

  it("getById: non-UUID ids never reach the database; unknown/invisible -> null; canManage comes from the database", async () => {
    const spy = client();

    expect(await createDatabaseMeetingQueries(spy.c).getById("mtg-1")).toBeNull();
    expect(spy.calls).toEqual([]);

    expect(await createDatabaseMeetingQueries(client({ single: { data: null, error: null } }).c).getById(U(50))).toBeNull();

    const yes = await createDatabaseMeetingQueries(client().c).getById(U(50));

    expect(yes!.canManage).toBe(true);
    expect((await createDatabaseMeetingQueries(client({ manage: { data: false, error: null } }).c).getById(U(50)))!.canManage).toBe(false);
    expect((await createDatabaseMeetingQueries(client({ manage: { data: null, error: { code: "42501" } } }).c).getById(U(50)))!.canManage).toBe(false); // fails closed
  });
});

describe("portability boundary of the database modules", () => {
  it("directory, availability, reader, and write helpers import no Supabase package, Mode Demo, prototype, or dummy module", () => {
    for (const rel of ["directory.ts", "availability.ts", "database.ts", "write.ts"]) {
      const text = read(`src/lib/meeting-data/${rel}`).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

      expect(text, rel).not.toMatch(/@supabase|@\/lib\/supabase|@\/domain\/|@\/data\/demo|@\/components\/demo|@\/lib\/demo|@\/lib\/meetings"|meeting-data\/dummy|zustand|localStorage/);
    }
  });

  it("the Supabase client is created only in server.ts (and server actions) and passed into the portable modules", () => {
    expect(read("src/lib/meeting-data/server.ts")).toContain("createClient");
    expect(read("src/lib/meeting-data/server.ts")).toContain("detectMeetingModule");
  });
});
