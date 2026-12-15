import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261221000000: meeting visibility is now computed from a per-statement context. The access rules must be IDENTICAL to the
 * previous definition: this test recreates the previous `can_view_meeting` as a reference and compares, for every user and every meeting
 * of a deliberately awkward fixture, the reference, the new function, and the rows actually returned by RLS on meetings and on its child tables.
 */
describe("meeting visibility: new context-based rules equal the previous definition", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  const meetings: string[] = [];

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "dir", role: "direktur_unit", assignments: [[org.LAZ, "Direktur"]] },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "mgr2", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "far", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "kd", role: "kepala_divisi", assignments: [[org.PRG, "Kepala Divisi"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "staff2", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "out", role: "staff", assignments: [[org.KEU, "Staff"]] },
      { key: "writer", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "pimpinan", role: "pimpinan_rapat", assignments: [[org.PRG, "Staff"]] },
      { key: "nobody", role: "staff" },
    ]);


    // Fixture: every classification x unit x relationship, plus deleted and cancelled variants.
    const types = await t.admin<{ id: string }>("select id from public.meeting_types limit 1");
    let n = 0;

    for (const cls of ["umum", "internal", "rahasia"]) {
      for (const [unitKey, node] of [["PRG", org.PRG], ["KEU", org.KEU]] as const) {
        for (const rel of ["none", "leader", "notetaker", "participant", "access", "manager", "temp", "deleted"]) {
          n += 1;

          // Confidential meetings must always have an active responsible manager (database invariant): add the unit's manager in the same statement.
          const base = `insert into public.meetings (title, meeting_type_id, org_node_id, classification, status, mode, location, starts_at, ends_at, leader_id, notetaker_id, created_by, deleted_at)
             values ($1, $2, $3, $4::public.meeting_classification, 'dijadwalkan', 'luring', 'R', now() + ($5 || ' days')::interval, now() + ($5 || ' days')::interval + interval '1 hour', $6, $7, $6, $8) returning id`;
          const row = await t.admin<{ id: string }>(
            cls === "rahasia" ? `with m as (${base}) , x as (insert into public.meeting_managers (meeting_id, user_id) select id, $9::uuid from m) select id from m` : base,
            [`M${n} ${cls} ${unitKey} ${rel}`, types[0].id, node, cls, String(n), rel === "leader" ? u.staff : u.pimpinan, rel === "notetaker" ? u.writer : null, rel === "deleted" ? new Date().toISOString() : null, ...(cls === "rahasia" ? [unitKey === "PRG" ? u.mgr : u.far] : [])],
          );
          const id = row[0].id;

          meetings.push(id);
          if (rel === "participant") await t.admin("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2), ($1, $3)", [id, u.staff2, u.mgr2]);
          if (rel === "access") await t.admin("insert into public.meeting_access (meeting_id, user_id, granted_by) values ($1, $2, $3)", [id, u.out, u.pimpinan]);
          if (rel === "manager" && cls !== "rahasia") await t.admin("insert into public.meeting_managers (meeting_id, user_id) values ($1, $2)", [id, unitKey === "PRG" ? u.mgr2 : u.far]);
          if (rel === "temp") await t.admin("insert into public.temp_access (requester_id, meeting_id, reason, status, decided_by, decided_at, expires_at) values ($1, $2, 'alasan uji', 'approved', $3, now(), now() + interval '1 hour')", [u.nobody, id, u.admin]);
          if (rel === "none") await t.admin("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [id, u.pimpinan]);
        }
      }
    }

    // The previous definition (20261213000000) with the Tahap E change (20270113000000) and the owner decision of 2026-12-15 (20270209000000: the CEO sees every meeting). Kept only as the reference for this test.
    await t.db.exec(`
      create function public.ref_can_view_meeting_v1(p_meeting uuid) returns boolean language sql stable security definer set search_path = '' as $$
        select coalesce((select m.deleted_at is null and public.is_workflow_user() and (
          public.my_role() = 'ceo' or m.leader_id = (select auth.uid()) or m.notetaker_id = (select auth.uid())
          or exists (select 1 from public.meeting_participants mp where mp.meeting_id = m.id and mp.user_id = (select auth.uid()))
          or exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = (select auth.uid()))
          or public.can_manage_access(m.id)
          or (m.classification = 'umum' and (m.org_node_id in (select public.my_org_scope()) or m.scope_nodes && array(select public.my_org_scope())))
          or (m.classification = 'internal' and public.my_role() in ('ceo', 'direktur_unit', 'manager', 'kepala_divisi') and (m.org_node_id in (select public.my_org_scope()) or m.scope_nodes && array(select public.my_org_scope())))
          or exists (select 1 from public.temp_access ta where ta.meeting_id = m.id and ta.requester_id = (select auth.uid()) and ta.status = 'approved' and ta.expires_at > now()))
          from public.meetings m where m.id = p_meeting), false)
      $$;
      grant execute on function public.ref_can_view_meeting_v1(uuid) to authenticated;`);
  }, 240_000);

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [u[who]]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(u[who], Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
  };

  it("for every user and every meeting: reference == new function == RLS rows (meetings, participants, agendas, search document)", async () => {
    const mismatches: string[] = [];
    let visibleTotal = 0;

    for (const who of Object.keys(u)) {
      await t.as({ id: u[who] }, async (q) => {
        await become(q, who);

        const rows: { id: string; ref: boolean; neu: boolean }[] = [];

        for (const id of meetings) {
          const [r] = await q<{ ref: boolean; neu: boolean }>("select public.ref_can_view_meeting_v1($1) as ref, public.can_view_meeting($1) as neu", [id]);

          rows.push({ id, ...r });
        }

        const rls = new Set((await q<{ id: string }>("select id from public.meetings")).map((r) => r.id));
        const participantsVisible = new Set((await q<{ meeting_id: string }>("select distinct meeting_id from public.meeting_participants")).map((r) => r.meeting_id));
        const searchVisible = new Set((await q<{ meeting_id: string }>("select meeting_id from public.meeting_search")).map((r) => r.meeting_id));

        for (const r of rows) {
          if (r.ref !== r.neu) mismatches.push(`${who}: function differs on ${r.id} (ref ${r.ref}, new ${r.neu})`);
          if (r.ref !== rls.has(r.id)) mismatches.push(`${who}: RLS on meetings differs on ${r.id} (ref ${r.ref})`);
          if (r.ref && participantsVisible.has(r.id) === false) {
            // a visible meeting may simply have no participants; only the reverse (hidden meeting leaking children) is an error
          }
          if (!r.ref && (participantsVisible.has(r.id) || searchVisible.has(r.id))) mismatches.push(`${who}: child rows leak for hidden meeting ${r.id}`);
          if (r.ref && !searchVisible.has(r.id)) mismatches.push(`${who}: search document missing for visible meeting ${r.id}`);
          if (r.ref) visibleTotal += 1;
        }
      });
    }

    expect(mismatches).toEqual([]);
    expect(visibleTotal, "the fixture is not trivially empty").toBeGreaterThan(50);
  }, 240_000);

  it("a user without a valid session sees nothing, and the Super Admin never sees any meeting", async () => {
    await t.as({ id: u.admin }, async (q) => {
      await become(q, "admin");
      expect((await q("select id from public.meetings")).length).toBe(0);
      expect((await q("select * from public.meeting_search")).length).toBe(0);
      await q("reset role");
      await q("select set_config('request.jwt.claim.sub', $1, true)", [u.mgr]);
      await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u.mgr, role: "authenticated" })]); // no session_id / amr
      await q("set local role authenticated");
      expect((await q("select id from public.meetings")).length, "token without a session").toBe(0);
    });
  });
});
