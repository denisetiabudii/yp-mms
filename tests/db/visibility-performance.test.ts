import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrasi 20270129000000 dan 20270130000000 hanya mengubah cara menghitung: hasilnya untuk setiap pengguna harus identik dengan sebelumnya. */
describe("percepatan visibilitas tidak mengubah hak akses", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;
  let before: Record<string, { people: string[]; managers: string[]; selectable: string }>;

  const snapshot = async () => {
    const out: typeof before = {};

    for (const who of Object.keys(u)) {
      await t.as({ id: u[who] }, async (q: Query) => {
        await q("select set_config('request.jwt.claims', $1, true)", [claims(u[who], Math.floor(Date.now() / 1000) + 10)]);
        out[who] = {
          selectable: "",
          people: (await q<{ id: string }>("select id from public.action_visible_people()")).map((r) => r.id),
          managers: (await q<{ k: string }>("select meeting_id::text || user_id::text k from public.meeting_managers order by 1")).map((r) => r.k),
        };
        out[who].selectable = await q<{ id: string }>("select id from public.action_people()").then((r) => r.map((x) => x.id).join(), (e: { code?: string }) => `ditolak ${e.code}`);
      });
    }

    return out;
  };

  beforeAll(async () => {
    t = await createTestDb({ before: "20270129" });
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "dir", role: "direktur_unit", assignments: [[org.LAZ, "Direktur"]] },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "far", role: "manager", assignments: [[org.KEU, "Manager"]] },
      { key: "staff", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "out", role: "staff", assignments: [[org.KEU, "Staff"]] },
    ]);

    const type = (await t.admin<{ id: string }>("select id from public.meeting_types limit 1"))[0].id;
    const meeting = async (cls: string, node: string, leader: string, manager: string) =>
      (await t.admin<{ id: string }>(
        `with m as (insert into public.meetings (title, meeting_type_id, org_node_id, classification, status, mode, location, starts_at, ends_at, leader_id, created_by)
                    values ('Rapat uji', $1, $2, $3::public.meeting_classification, 'dijadwalkan', 'luring', 'R', now() + interval '3 days', now() + interval '3 days 1 hour', $4, $4) returning id),
              x as (insert into public.meeting_managers (meeting_id, user_id) select id, $5::uuid from m)
         select id from m`, [type, node, cls, leader, manager]))[0].id;
    const ms = [await meeting("umum", org.PRG, u.staff, u.mgr), await meeting("internal", org.PRG, u.mgr, u.mgr), await meeting("rahasia", org.PRG, u.out, u.mgr), await meeting("umum", org.KEU, u.far, u.far)];
    const task = async (meetingId: string | null, pic: string, verifier: string) => {
      const id = (await t.admin<{ id: string }>(
        "insert into public.action_items (title, meeting_id, pic_id, deadline_at, priority, status, progress, verifier_id, created_by) values ('Tugas', $1, $2, now() + interval '5 days', 'normal', 'belum_dimulai', 0, $3, $3) returning id",
        [meetingId, pic, verifier]))[0].id;
      await t.admin("insert into public.action_updates (action_id, actor_id, action, status, progress, note) values ($1, $2, 'Dibuat', 'belum_dimulai', 0, 'uji')", [id, verifier]);
    };

    for (const m of ms) await task(m, u.staff, u.mgr);
    await task(ms[3], u.out, u.far);
    await task(null, u.staff, u.dir);
    await task(null, u.out, u.ceo);
    await t.admin("insert into public.meeting_access (meeting_id, user_id) values ($1, $2)", [ms[2], u.admin]);
    // Penerima izin edit (bukan pimpinan/penanggung jawab) juga boleh membuat tugas; yang hanya baca tidak.
    await t.admin("insert into public.meeting_access (meeting_id, user_id, can_edit) values ($1, $2, true), ($3, $4, false)", [ms[3], u.staff, ms[0], u.out]);

    before = await snapshot();
    await t.db.exec(readFileSync("supabase/migrations/20270129000000_visibility_performance.sql", "utf8"));
    await t.db.exec(readFileSync("supabase/migrations/20270130000000_selectable_people_performance.sql", "utf8"));
  }, 240_000);

  afterAll(async () => {
    await t.db.close();
  });

  it("nama pada tugas dan baris penanggung jawab identik untuk setiap pengguna", async () => {
    const after = await snapshot();

    expect(Object.values(before).some((x) => x.people.length > 0)).toBe(true);
    expect(Object.values(before).some((x) => x.managers.length > 0)).toBe(true);
    expect(Object.values(before).some((x) => x.selectable.startsWith("ditolak"))).toBe(true);
    expect(Object.values(before).some((x) => !x.selectable.startsWith("ditolak"))).toBe(true);
    expect(after).toEqual(before);
  }, 240_000);
});
