import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type Query, type TestDb } from "./harness";

/** Migrations 20270114000000 and 20270208000000: every scheduled meeting includes at least three users (all if fewer) of EVERY level above it, up to the group. */
describe("quorum of every level above: at least three users of each, up to the group", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let type = "";

  beforeAll(async () => {
    t = await createTestDb({ quorum: true });
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "owner", role: "manager", assignments: [[org.PRG, "Manager"]] },
      // The group is above both the unit LAZ and the department PRG: four people there.
      { key: "g1", role: "staff", assignments: [[org.GRUP, "Staff"]] },
      { key: "g2", role: "staff", assignments: [[org.GRUP, "Staff"]] },
      { key: "g3", role: "staff", assignments: [[org.GRUP, "Staff"]] },
      { key: "g4", role: "staff", assignments: [[org.GRUP, "Staff"]] },
      // The CEO sees every meeting by role, so the CEO is never part of the required users.
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      // The unit LAZ is above department PRG: two people there.
      { key: "d1", role: "direktur_unit", assignments: [[org.LAZ, "Direktur"]] },
      { key: "d2", role: "staff", assignments: [[org.LAZ, "Staff"]] },
      { key: "member", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "admin", role: "super_admin" },
    ]);
    type = (await t.admin<{ id: string }>("select id from public.meeting_types where code = 'rutin'"))[0].id;
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  /** Runs `work` (as the owner) and then forces the deferred check; returns "ok" or the SQLSTATE of the refusal. */
  const attempt = async (q: Query, work: () => Promise<void>) => {
    await q("savepoint a");
    try {
      await work();
      await q("set constraints all immediate");
      await q("set constraints all deferred");
      await q("release savepoint a");

      return "ok";
    } catch (error) {
      await q("rollback to savepoint a");
      await q("set constraints all deferred");

      return (error as { code?: string }).code ?? "?";
    }
  };
  const meeting = async (q: Query, node: string, cls: string, leader: string, extra: { notetaker?: string; status?: string } = {}) =>
    (await q<{ id: string }>(
      `insert into public.meetings (title, meeting_type_id, org_node_id, classification, status, starts_at, ends_at, leader_id, notetaker_id, created_by)
       values ('Uji induk', $1, $2, $3::text::public.meeting_classification, $4::text::public.meeting_status, now() + interval '1 day', now() + interval '1 day 2 hours', $5, $6, $5) returning id`,
      [type, node, cls, extra.status ?? "dijadwalkan", leader, extra.notetaker ?? null],
    ))[0].id;
  const join = (q: Query, id: string, ...keys: string[]) => Promise.all(keys.map((k) => q("insert into public.meeting_participants (meeting_id, user_id) values ($1, $2)", [id, u[k]]))).then(() => undefined);

  it("a unit meeting needs three of the four group users; leader and notetaker count", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("reset role");
      expect(await attempt(q, async () => { const id = await meeting(q, org.LAZ, "umum", u.owner); await join(q, id, "g1", "g2"); })).toBe("22023");
      expect(await attempt(q, async () => { const id = await meeting(q, org.LAZ, "umum", u.owner); await join(q, id, "g1", "g2", "g3"); })).toBe("ok");

      // The leader and the note-taker count as included.
      expect(await attempt(q, async () => { const id = await meeting(q, org.LAZ, "umum", u.g1, { notetaker: u.g2 }); await join(q, id, "g3"); })).toBe("ok");
      expect(await attempt(q, async () => { await meeting(q, org.LAZ, "umum", u.owner); })).toBe("22023");
    });
  });

  it("a department meeting needs the unit above it AND the group, in any classification", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("reset role");

      for (const cls of ["umum", "internal", "rahasia"]) {
        const create = async (...keys: string[]) => {
          const id = await meeting(q, org.PRG, cls, u.owner);

          if (cls === "rahasia") await q("insert into public.meeting_managers (meeting_id, user_id, is_primary) values ($1, $2, true)", [id, u.owner]);
          await join(q, id, ...keys);
        };

        expect(await attempt(q, () => create("d1", "d2")), `${cls}: unit only, no group`).toBe("22023");
        expect(await attempt(q, () => create("g1", "g2", "g3")), `${cls}: group only, no unit`).toBe("22023");
        expect(await attempt(q, () => create("d1", "g1", "g2", "g3")), `${cls}: one of two unit users`).toBe("22023");
        expect(await attempt(q, () => create("d1", "d2", "g1", "g2")), `${cls}: two of three group users`).toBe("22023");
        expect(await attempt(q, () => create("d1", "d2", "g1", "g2", "g3")), `${cls}: all levels`).toBe("ok");
      }
    });
  });

  it("the CEO is never required, even if nobody else works at a level", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("reset role");

      const onlyCeo = (await t.admin<{ id: string }>("insert into public.org_nodes (parent_id, kind, name, code) values ($1, 'unit', 'Unit Uji Tanpa Orang', null) returning id", [org.GRUP]))[0].id;

      // The group has four staff users and the CEO: a meeting of this new unit needs three staff users, not the CEO.
      expect(await attempt(q, async () => { const id = await meeting(q, onlyCeo, "umum", u.owner); await join(q, id, "ceo", "g1", "g2"); })).toBe("22023");
      expect(await attempt(q, async () => { const id = await meeting(q, onlyCeo, "umum", u.owner); await join(q, id, "g1", "g2", "g3"); })).toBe("ok");
      expect((await q<{ n: number }>("select cardinality(public.parent_node_users($1)) n", [onlyCeo]))[0].n).toBe(4);
    });
  });

  it("a division needs every level above it; a level nobody works at asks for nothing; same level and below are not needed", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("reset role");

      const dept = (await t.admin<{ id: string }>("insert into public.org_nodes (parent_id, kind, name, code) values ($1, 'departemen', 'Departemen Kosong', null) returning id", [org.LAZ]))[0].id;
      const division = (await t.admin<{ id: string }>("insert into public.org_nodes (parent_id, kind, name, code) values ($1, 'divisi', 'Divisi Uji Induk', null) returning id", [dept]))[0].id;

      // The empty department asks for nothing, but the unit and the group above it still count.
      expect(await attempt(q, async () => { await meeting(q, division, "umum", u.owner); })).toBe("22023");
      expect(await attempt(q, async () => { const id = await meeting(q, division, "umum", u.owner); await join(q, id, "d1", "d2"); })).toBe("22023");
      expect(await attempt(q, async () => { const id = await meeting(q, division, "umum", u.owner); await join(q, id, "d1", "d2", "g1", "g2", "g3"); })).toBe("ok");

      // Same level or below are not required: a staff member of the department itself is only optional.
      expect(await attempt(q, async () => { const id = await meeting(q, org.PRG, "umum", u.owner); await join(q, id, "d1", "d2", "g1", "g2", "g3"); })).toBe("ok");
    });
  });

  it("only users who are active and not Super Admins count; removing one below the quorum is refused", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("reset role");
      // One of the two unit users is switched off: only one remains, so one is required.
      await q("update public.profiles set is_active = false where id = $1", [u.d2]);
      expect(await attempt(q, async () => { const id = await meeting(q, org.PRG, "umum", u.owner); await join(q, id, "d1", "g1", "g2", "g3"); })).toBe("ok");
      expect(await attempt(q, async () => { const id = await meeting(q, org.PRG, "umum", u.owner); await join(q, id, "g1", "g2", "g3"); })).toBe("22023");
      await q("update public.profiles set is_active = true where id = $1", [u.d2]);

      // A compliant meeting: dropping a participant of any level above is refused; the same change after the meeting was cancelled is not checked.
      const id = await meeting(q, org.PRG, "umum", u.owner);

      await join(q, id, "d1", "d2", "g1", "g2", "g3");
      await q("set constraints all immediate");
      await q("set constraints all deferred");
      expect(await attempt(q, async () => { await q("delete from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, u.d2]); })).toBe("22023");
      expect(await attempt(q, async () => { await q("delete from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, u.g3]); })).toBe("22023");
      expect(await attempt(q, async () => {
        await q("update public.meetings set status = 'dibatalkan', cancelled_at = now(), cancel_reason = 'Dibatalkan untuk uji' where id = $1", [id]);
        await q("delete from public.meeting_participants where meeting_id = $1 and user_id = $2", [id, u.d2]);
      })).toBe("ok");
    });
  });

  it("changing the node, the leader or the note-taker of a compliant meeting is checked again", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("reset role");

      const id = await meeting(q, org.PRG, "umum", u.d1);

      await join(q, id, "d2", "g1", "g2", "g3");
      await q("set constraints all immediate");
      await q("set constraints all deferred");
      // d1 (leader) is a unit user; handing the lead to someone else leaves only d2.
      expect(await attempt(q, async () => { await q("update public.meetings set leader_id = $2 where id = $1", [id, u.member]); })).toBe("22023");
      // Moving the meeting to the unit level drops the unit from the requirement but keeps the group (compliant).
      expect(await attempt(q, async () => { await q("update public.meetings set org_node_id = $2 where id = $1", [id, org.LAZ]); })).toBe("ok");
    });
  });

  it("the users of every level can be read and the quorum is one row per level above, nearest first", async () => {
    await t.as({ id: u.owner }, async (q) => {
      await q("reset role");

      const id = await meeting(q, org.PRG, "umum", u.owner);

      await q("set local role authenticated");
      await q("select set_config('request.jwt.claim.sub', $1, true)", [u.owner]);
      expect((await q<{ n: number }>("select cardinality(public.parent_node_users($1)) n", [org.PRG]))[0].n).toBe(2);
      expect(await q<{ required: number; included: number }>("select required, included from public.meeting_parent_quorum($1)", [id])).toEqual([
        { required: 2, included: 0 },
        { required: 3, included: 0 },
      ]);
    });
  });
});
