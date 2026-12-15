import { beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

describe("ringkasan pagi", () => {
  let t: TestDb;
  let ids: Record<string, string>;

  const digests = () => t.admin<{ recipient_id: string; message: string }>("select recipient_id, message from public.notifications where title = 'Ringkasan hari ini'");

  beforeAll(async () => {
    t = await createTestDb();
    const [unit] = await t.admin<{ id: string }>("select id from public.org_nodes where kind = 'unit' and is_active order by name limit 1");
    ids = await t.seedUsers([
      { key: "pimpinan", role: "manager", assignments: [[unit.id, "Manager"]] },
      { key: "santai", assignments: [[unit.id, "Staff"]] },
      { key: "admin", role: "super_admin" },
    ]);
    // Rapat hari ini (WIB) dengan "pimpinan" sebagai pemimpin.
    await t.db.query(
      `insert into public.meetings (title, meeting_type_id, org_node_id, starts_at, ends_at, leader_id, created_by)
       select 'Rapat hari ini', id, $1, date_trunc('day', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta' + interval '12 hours',
              date_trunc('day', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta' + interval '13 hours', $2, $2
         from public.meeting_types limit 1`,
      [unit.id, ids.pimpinan],
    );
  });

  it("hanya untuk yang punya sesuatu, berisi jumlah tanpa judul, dan sekali sehari", async () => {
    await t.db.query("select public.yp_morning_digest()");
    await t.db.query("select public.yp_morning_digest()");

    expect(await digests()).toEqual([{ recipient_id: ids.pimpinan, message: "Hari ini: 1 rapat." }]);
  });

  it("tidak dapat dipanggil klien", async () => {
    await expect(t.as({ id: ids.pimpinan }, (q) => q("select public.yp_morning_digest()"))).rejects.toMatchObject({ code: "42501" });
  });
});
