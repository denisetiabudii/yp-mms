import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

/**
 * Migration 20261226000000: faster visible_people (visible meetings computed once) and bulk can_manage_meetings.
 * The new functions must return exactly what the old per-row logic returned, for every kind of user.
 */
describe("meeting read performance functions", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let all: string[] = [];
  let meetingIds: string[] = [];

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin", name: "Admin" },
      { key: "ceo", role: "ceo", name: "Cici CEO" },
      { key: "mgr", role: "manager", name: "Budi Manager", assignments: [[org.PRG, "Manager"]] },
      { key: "notetaker", role: "notulis", name: "Citra Notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "staff", role: "staff", name: "Dewi Staf", assignments: [[org.PRG, "Staff"]] },
      { key: "outsider", role: "staff", name: "Eko Luar", assignments: [[org.WKF, "Staff"]] },
      { key: "stranger", role: "staff", name: "Fajar Asing" },
    ]);

    const type = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;
    const mk = async (cls: string, title: string, participants: string[]) => {
      const id = (await t.admin<{ id: string }>(
        `with created as (
           insert into public.meetings (title, meeting_type_id, org_node_id, classification, starts_at, ends_at, leader_id, notetaker_id, created_by)
           values ($1, $2, $3, $4, now() + interval '1 day', now() + interval '1 day 2 hours', $5, $6, $5) returning id, classification, leader_id
         ), owned as (
           insert into public.meeting_managers (meeting_id, user_id) select id, leader_id from created where classification = 'rahasia'
         )
         select id from created`,
        [title, type, org.PRG, cls, u.mgr, u.notetaker],
      ))[0].id;

      for (const p of participants) await t.admin("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [id, p]);

      return id;
    };

    meetingIds = [await mk("umum", "Umum", [u.staff]), await mk("internal", "Internal", [u.staff, u.outsider]), await mk("rahasia", "Rahasia", [u.outsider])];
    all = Object.values(u);

    // Definisi lama (per orang x per rapat) sebagai pembanding.
    await t.admin(`
      create function public.visible_people_old(p_ids uuid[]) returns table (id uuid, full_name text, position_label text)
      language plpgsql stable security definer set search_path = '' as $$
      begin
        if not public.is_session_valid() then raise exception 'Tidak berwenang.' using errcode = '42501'; end if;
        return query
          select p.id, p.full_name, public.person_position_label(p.id)
            from public.profiles p
           where p.id = any (coalesce(p_ids, '{}'))
             and exists (select 1 from public.meetings m where public.can_view_meeting(m.id)
                  and (m.leader_id = p.id or m.notetaker_id = p.id or m.moderator_id = p.id
                       or exists (select 1 from public.meeting_participants mp where mp.meeting_id = m.id and mp.user_id = p.id)
                       or exists (select 1 from public.meeting_agendas ag where ag.meeting_id = m.id and ag.owner_id = p.id)))
           order by p.full_name, p.id;
      end; $$;`);
    await t.admin("grant execute on function public.visible_people_old(uuid[]) to authenticated");
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  it.each(["admin", "ceo", "mgr", "notetaker", "staff", "outsider", "stranger"])("visible_people returns exactly what the old logic returned for %s", async (who) => {
    const [fresh, old] = await t.as({ id: u[who] }, async (q) => [
      (await q<{ id: string; full_name: string; position_label: string }>("select * from public.visible_people($1)", [all])).map((r) => JSON.stringify(r)),
      (await q<{ id: string; full_name: string; position_label: string }>("select * from public.visible_people_old($1)", [all])).map((r) => JSON.stringify(r)),
    ]);

    expect(fresh).toEqual(old);
  });

  it("an empty or missing list returns nothing", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      expect(await q("select * from public.visible_people($1)", [[]])).toHaveLength(0);
      expect(await q("select * from public.visible_people(null)")).toHaveLength(0);
    });
  });

  it("people outside every visible meeting stay hidden (Rahasia participant is not exposed to an unrelated staff)", async () => {
    const rows = await t.as({ id: u.stranger }, (q) => q<{ id: string }>("select * from public.visible_people($1)", [all]));

    expect(rows.map((r) => r.id)).not.toContain(u.outsider);
  });

  it.each(["admin", "ceo", "mgr", "notetaker", "staff", "outsider", "stranger"])("can_manage_meetings matches can_manage_meeting row by row for %s", async (who) => {
    await t.as({ id: u[who] }, async (q) => {
      const bulk = (await q<{ can_manage_meetings: string }>("select * from public.can_manage_meetings($1)", [meetingIds])).map((r) => r.can_manage_meetings).sort();
      const single: string[] = [];

      for (const id of meetingIds) if ((await q<{ ok: boolean }>("select public.can_manage_meeting($1) as ok", [id]))[0].ok) single.push(id);

      expect(bulk).toEqual(single.sort());
    });
  });

  it("refuses more than 1000 ids at once", async () => {
    const e = await t.asExpectError({ id: u.mgr }, "select * from public.can_manage_meetings($1)", [Array.from({ length: 1001 }, () => meetingIds[0])]);

    expect(e.code).toBe("22023");

  });
});
