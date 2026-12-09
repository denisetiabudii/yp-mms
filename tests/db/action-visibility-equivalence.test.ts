import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261222000000: task, task-children, notification and attachment visibility computed from a per-statement context.
 * The rules must equal the previous definition: compared for every user and every task, plus the rows RLS returns.
 */
describe("task visibility: new context-based rules equal the previous definition", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  const actions: string[] = [];

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "dir", role: "direktur_unit", assignments: [[org.LAZ, "Direktur"]] },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "far", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "staff2", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "out", role: "staff", assignments: [[org.KEU, "Staff"]] },
      { key: "pimpinan", role: "pimpinan_rapat", assignments: [[org.PRG, "Staff"]] },
    ]);

    const type = (await t.admin<{ id: string }>("select id from public.meeting_types limit 1"))[0].id;
    const meeting = async (cls: string, node: string, manager: string) =>
      (await t.admin<{ id: string }>(
        `with m as (insert into public.meetings (title, meeting_type_id, org_node_id, classification, status, mode, location, starts_at, ends_at, leader_id, created_by)
                    values ('Rapat uji tugas', $1, $2, $3::public.meeting_classification, 'dijadwalkan', 'luring', 'R', now() + interval '3 days', now() + interval '3 days 1 hour', $4, $4) returning id),
              x as (insert into public.meeting_managers (meeting_id, user_id) select id, $5::uuid from m where $3 = 'rahasia')
         select id from m`, [type, node, cls, u.pimpinan, manager]))[0].id;
    const ms = { umumPRG: await meeting("umum", org.PRG, u.mgr), internalPRG: await meeting("internal", org.PRG, u.mgr), rahasiaPRG: await meeting("rahasia", org.PRG, u.mgr), umumKEU: await meeting("umum", org.KEU, u.far) };
    const task = async (meetingId: string | null, pic: string, verifier: string, creator: string, supporter?: string) => {
      const id = (await t.admin<{ id: string }>(
        "insert into public.action_items (title, meeting_id, pic_id, deadline_at, priority, status, progress, verifier_id, created_by) values ('Tugas uji', $1, $2, now() + interval '5 days', 'normal', 'belum_dimulai', 0, $3, $4) returning id",
        [meetingId, pic, verifier, creator]))[0].id;

      if (supporter) await t.admin("insert into public.action_supporters (action_id, user_id) values ($1, $2)", [id, supporter]);
      await t.admin("insert into public.action_updates (action_id, actor_id, action, status, progress, note) values ($1, $2, 'Dibuat', 'belum_dimulai', 0, 'uji')", [id, creator]);
      await t.admin("insert into public.notifications (recipient_id, kind, entity_type, action_id, message) values ($1, 'tugas-baru', 'action', $2, 'uji')", [pic, id]);
      actions.push(id);
    };

    for (const m of Object.values(ms)) {
      await task(m, u.staff, u.mgr, u.mgr);
      await task(m, u.out, u.far, u.far, u.staff2);
    }
    // Direct instructions (no meeting): visible to PIC/verifier/creator/supporter, and to CEO/director whose scope covers the PIC.
    await task(null, u.staff, u.dir, u.dir);
    await task(null, u.out, u.ceo, u.ceo, u.staff2);
    await task(null, u.staff2, u.mgr, u.mgr);

    await t.db.exec(`
      create function public.ref_can_view_action_v1(p_action uuid) returns boolean language sql stable security definer set search_path = '' as $$
        select public.is_workflow_user() and exists (select 1 from public.action_items a where a.id = p_action
          and (a.pic_id = (select auth.uid()) or a.verifier_id = (select auth.uid()) or a.created_by = (select auth.uid())
               or exists (select 1 from public.action_supporters s where s.action_id = a.id and s.user_id = (select auth.uid()))
               or (a.meeting_id is not null and public.can_view_meeting(a.meeting_id))
               or (a.meeting_id is null and public.my_role() in ('ceo', 'direktur_unit') and public.in_my_scope(a.pic_id))))
      $$;
      grant execute on function public.ref_can_view_action_v1(uuid) to authenticated;`);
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

  it("for every user and every task: reference == new function == RLS rows on tasks, updates, supporters and notifications", async () => {
    const mismatches: string[] = [];
    let visible = 0;

    for (const who of Object.keys(u)) {
      await t.as({ id: u[who] }, async (q) => {
        await become(q, who);

        const rls = new Set((await q<{ id: string }>("select id from public.action_items")).map((r) => r.id));
        const updates = new Set((await q<{ action_id: string }>("select distinct action_id from public.action_updates")).map((r) => r.action_id));
        const supporters = new Set((await q<{ action_id: string }>("select distinct action_id from public.action_supporters")).map((r) => r.action_id));
        const notes = new Set((await q<{ action_id: string }>("select action_id from public.notifications where action_id is not null")).map((r) => r.action_id));

        for (const id of actions) {
          const [r] = await q<{ ref: boolean; neu: boolean }>("select public.ref_can_view_action_v1($1) as ref, public.can_view_action($1) as neu", [id]);

          if (r.ref !== r.neu) mismatches.push(`${who}: function differs on ${id}`);
          if (r.ref !== rls.has(id)) mismatches.push(`${who}: RLS on tasks differs on ${id} (ref ${r.ref})`);
          if (r.ref !== updates.has(id)) mismatches.push(`${who}: updates differ on ${id}`);
          if (!r.ref && supporters.has(id)) mismatches.push(`${who}: supporters leak on ${id}`);
          if (!r.ref && notes.has(id)) mismatches.push(`${who}: notification leaks on ${id}`);
          if (r.ref) visible += 1;
        }
      });
    }

    expect(mismatches).toEqual([]);
    expect(visible).toBeGreaterThan(20);
  }, 240_000);
});
