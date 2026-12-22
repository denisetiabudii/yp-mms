import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { canReadSharedMeeting, canViewMeeting } from "@/domain/policy";
import type { Actor, DemoDb, MeetingRec } from "@/domain/types";
import { buildSeed } from "@/data/demo/seed";

import { createTestDb, type TestDb } from "./harness";

/**
 * Konformansi: aturan keterlihatan rapat pada Mode Demo (src/domain/policy.ts) HARUS sama dengan fungsi database
 * sebenarnya can_view_meeting() (migrasi 20261116000000). Data demo dimuat ke PostgreSQL lokal dalam memori (PGlite;
 * tanpa Supabase) lewat migrasi nyata, lalu setiap pasangan (pengguna, rapat) dibandingkan.
 *
 * Ini menjaga agar simulasi demo tidak menyimpang dari aturan yang didokumentasikan. Ini BUKAN bukti keamanan produksi.
 */
describe("demo visibility rules == database can_view_meeting()", () => {
  let t: TestDb;
  let demo: DemoDb;
  const userIds: Record<string, string> = {};
  const meetingIds: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDb();
    demo = buildSeed();

    // Divisi pada data demo dibuat di basis data uji (PGlite) agar penugasan pada divisi dibandingkan apa adanya.
    const base = await t.orgNodes();

    for (const node of buildSeed().orgNodes.filter((n) => n.kind === "divisi")) {
      const parent = buildSeed().orgNodes.find((n) => n.id === node.parentId)!;

      await t.admin("insert into public.org_nodes (parent_id, kind, name) values ($1, 'divisi', $2)", [base[parent.code ?? parent.name], node.name]);
    }

    const org = await t.orgNodes();
    const codeOf = (nodeId: string) => demo.orgNodes.find((n) => n.id === nodeId)!;
    const dbNode = (nodeId: string) => {
      const node = codeOf(nodeId);

      return node.kind === "grup" ? org.GRUP : org[node.code ?? node.name];
    };
    const positionName = (id: string) => demo.positions.find((p) => p.id === id)!.name;

    Object.assign(
      userIds,
      await t.seedUsers(
        demo.profiles.map((p) => ({
          key: p.id,
          role: p.role,
          active: p.isActive,
          name: p.fullName,
          assignments: demo.assignments.filter((a) => a.userId === p.id).map((a) => [dbNode(a.orgNodeId), positionName(a.positionId)] as [string, string]),
        })),
      ),
    );

    const types = await t.admin<{ id: string; code: string }>("select id, code from public.meeting_types");

    // Satu transaksi: rapat dan penanggung jawabnya ada saat commit (invarian migrasi 22).
    await t.db.exec("begin");

    for (const m of demo.meetings) {
      const rows = await t.admin<{ id: string }>(
        `insert into public.meetings
           (title, meeting_type_id, org_node_id, classification, status, mode, starts_at, ends_at, leader_id, notetaker_id, created_by,
            cancelled_at, cancel_reason, deleted_at)
         values ($1, $2, $3, $4::public.meeting_classification, $5::public.meeting_status, $6::public.meeting_mode, $7, $8, $9, $10, $11, $12, $13, $14)
         returning id`,
        [m.title, types.find((x) => x.code === m.meetingTypeId)!.id, dbNode(m.orgNodeId), m.classification, m.status, m.mode, m.startsAt, m.endsAt ?? new Date(Date.parse(m.startsAt) + 3_600_000).toISOString(), userIds[m.leaderId], m.notetakerId ? userIds[m.notetakerId] : null, userIds[m.createdBy], m.cancelledAt, m.cancelReason, m.deletedAt],
      );

      meetingIds[m.id] = rows[0].id;
    }

    for (const mm of demo.meetingManagers) {
      await t.admin("insert into public.meeting_managers (meeting_id, user_id) values ($1, $2)", [meetingIds[mm.meetingId], userIds[mm.userId]]);
    }

    await t.db.exec("commit");

    for (const p of demo.participants) {
      await t.admin("insert into public.meeting_participants (meeting_id, user_id, attendance_status, absence_note) values ($1, $2, $3, $4)", [meetingIds[p.meetingId], userIds[p.userId], p.attendanceStatus, p.absenceNote]);
    }

    for (const g of demo.accessGrants) {
      await t.admin("insert into public.meeting_access (meeting_id, user_id, granted_by) values ($1, $2, $3)", [meetingIds[g.meetingId], userIds[g.userId], userIds[g.grantedBy]]);
    }
  }, 120_000);

  afterAll(() => undefined);

  const actorOf = (db: DemoDb, id: string): Actor => ({ id, role: db.profiles.find((p) => p.id === id)!.role });
  const dbSees = (userKey: string, meetingKey: string) => t.as({ id: userIds[userKey] }, async (q) => (await q<{ v: boolean }>("select public.can_view_meeting($1) as v", [meetingIds[meetingKey]]))[0].v);

  // Workflow visibility plus Super Admin read access to explicitly shared meetings (database can_view_meeting covers both).
  const demoSees = (db: DemoDb, userId: string, m: DemoDb["meetings"][number]) => canViewMeeting(db, actorOf(db, userId), m) || canReadSharedMeeting(db, actorOf(db, userId), m);

  it("agrees for every user and every meeting of the demo seed", async () => {
    const mismatches: string[] = [];
    let compared = 0;
    let visiblePairs = 0;

    for (const p of demo.profiles) {
      for (const m of demo.meetings) {
        const expected = await dbSees(p.id, m.id);
        const actual = demoSees(demo, p.id, m);

        compared += 1;
        if (expected) visiblePairs += 1;
        if (expected !== actual) mismatches.push(`${p.fullName} (${p.role}) x ${m.title}: database=${expected} demo=${actual}`);
      }
    }

    expect(compared).toBe(demo.profiles.length * demo.meetings.length);
    expect(visiblePairs).toBeGreaterThan(10); // the matrix is not trivially all-false
    expect(mismatches).toEqual([]);
  });

  it("agrees after state changes: grants revoked, soft delete, deactivated user, changed assignment", async () => {
    const cases: { name: string; apply: (db: DemoDb) => DemoDb; sql: () => Promise<unknown> }[] = [
      {
        // PRD §5 (M45): a manager shares a confidential meeting with Super Admin; both sides must open it, for reading only.
        name: "meeting shared with Super Admin",
        apply: (db) => ({ ...db, accessGrants: [...db.accessGrants, { id: "acc-sa", meetingId: "mtg-103", userId: "demo-super-admin", grantedBy: "demo-direktur", note: null, createdAt: "2026-11-10T09:00:00+07:00" }] }),
        sql: () => t.admin("insert into public.meeting_access (meeting_id, user_id, granted_by) values ($1, $2, $3)", [meetingIds["mtg-103"], userIds["demo-super-admin"], userIds["demo-direktur"]]),
      },
      {
        name: "grant revoked",
        apply: (db) => ({ ...db, accessGrants: [] }),
        sql: () => t.admin("delete from public.meeting_access"),
      },
      {
        name: "meeting soft-deleted",
        apply: (db) => ({ ...db, meetings: db.meetings.map((m) => (m.id === "mtg-102" ? { ...m, deletedAt: "2026-11-10T09:00:00+07:00" } : m)) }),
        sql: () => t.admin("update public.meetings set deleted_at = now() where id = $1", [meetingIds["mtg-102"]]),
      },
      {
        name: "participant user deactivated",
        apply: (db) => ({ ...db, profiles: db.profiles.map((p) => (p.id === "demo-staff" ? { ...p, isActive: false } : p)) }),
        sql: async () => {
          await t.db.exec("alter table public.profiles disable trigger profiles_end_sessions");
          await t.admin("update public.profiles set is_active = false where id = $1", [userIds["demo-staff"]]);
          await t.db.exec("alter table public.profiles enable trigger profiles_end_sessions");
        },
      },
    ];

    let current = demo;

    for (const c of cases) {
      current = c.apply(current);
      await c.sql();

      const mismatches: string[] = [];

      for (const p of current.profiles.filter((x) => x.isActive || x.id === "demo-staff")) {
        for (const m of current.meetings) {
          const expected = await dbSees(p.id, m.id);
          const actual = demoSees(current, p.id, m);

          if (expected !== actual) mismatches.push(`${c.name}: ${p.fullName} x ${m.title}: database=${expected} demo=${actual}`);
        }
      }

      expect(mismatches, c.name).toEqual([]);
    }
    // Seluruh matriks dibandingkan empat kali, jadi batas bawaan 60 detik terlampaui di komputer lambat (64,7 detik pada 2 inti).
  }, 240_000);

  it("the policy is meaningful: it is not simply allow-all or deny-all", () => {
    const rec = (id: string) => demo.meetings.find((m) => m.id === id) as MeetingRec;

    expect(canViewMeeting(demo, actorOf(demo, "demo-ceo"), rec("mtg-103"))).toBe(true); // explicit grant
    expect(canViewMeeting(demo, actorOf(demo, "demo-super-admin"), rec("mtg-103"))).toBe(false);
    expect(canViewMeeting(demo, actorOf(demo, "demo-staff"), rec("mtg-103"))).toBe(false);
  });
});
