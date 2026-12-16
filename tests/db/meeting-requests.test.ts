import { beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type Query, type TestDb } from "./harness";

describe("pengajuan rapat lintas unit", () => {
  let t: TestDb;
  let ids: Record<string, string>;
  let nodes: Record<string, string>;
  let unitA: string;
  let unitB: string;

  const submit = (q: Query, node: string, units: string[]) =>
    q<{ v: string }>("select public.meeting_request_create($1, $2, 'Koordinasi bersama', 'Menyamakan jadwal program', null) as v", [node, units]);
  const as = async (q: Query, key: string) => {
    await q("select set_config('request.jwt.claim.sub', $1, true)", [ids[key]]);
    await q("select set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || jsonb_build_object('sub', $1::text))::text, true)", [ids[key]]);
  };

  beforeAll(async () => {
    t = await createTestDb();
    nodes = await t.orgNodes();
    const units = await t.admin<{ id: string }>("select id from public.org_nodes where kind = 'unit' and is_active order by name limit 2");
    [unitA, unitB] = units.map((u) => u.id);
    ids = await t.seedUsers([
      { key: "manajer", role: "manager", assignments: [[unitA, "Manager"]] },
      { key: "staf", assignments: [[unitA, "Staff"]] },
      { key: "grup", role: "manager", assignments: [[nodes.GRUP, "Manager"]] },
      { key: "ceo", role: "ceo", assignments: [[nodes.GRUP, "CEO"]] },
      { key: "wakil", role: "manager", assignments: [[unitB, "Manager"]] },
    ]);
  });

  it("hanya pengelola unit yang dapat mengajukan, dan hanya untuk unit lain", async () => {
    await expect(t.as({ id: ids.staf }, (q) => submit(q, unitA, [unitB]))).rejects.toMatchObject({ code: "42501" });
    await expect(t.as({ id: ids.manajer }, (q) => submit(q, unitA, [unitA]))).rejects.toMatchObject({ code: "22023" });
    await expect(t.as({ id: ids.manajer }, (q) => submit(q, unitB, [unitA]))).rejects.toMatchObject({ code: "42501" });
    await t.as({ id: ids.manajer }, (q) => submit(q, unitA, [unitB]));
  });

  it("tingkat grup melihat dan memutuskan; orang lain tidak melihatnya; pengaju diberi tahu", async () => {
    await t.as({ id: ids.manajer }, async (q) => {
      const [{ v: id }] = await submit(q, unitA, [unitB]);

      await as(q, "staf");
      expect(await q("select * from public.meeting_request_list()")).toHaveLength(0);
      await expect(q("select public.meeting_request_decide($1, 'ditolak', 'tidak perlu', null)", [id])).rejects.toMatchObject({ code: "42501" });
    });
    await t.as({ id: ids.manajer }, async (q) => {
      const [{ v: id }] = await submit(q, unitA, [unitB]);

      await as(q, "ceo");
      expect(await q("select id from public.meeting_request_list()")).toHaveLength(1);
      await q("select public.meeting_request_decide($1, 'ditolak', 'Digabung dengan rapat bulanan', null)", [id]);
      await as(q, "manajer");
      const [listed] = await q<{ status: string; decider_name: string; decided_at: string }>("select status, decider_name, decided_at from public.meeting_request_list()");

      expect(listed.status).toBe("ditolak");
      expect(listed.decider_name).toBe("ceo"); // siapa yang menolak terlihat oleh pengaju
      expect(listed.decided_at).toBeTruthy();
      expect((await q<{ message: string }>("select message from public.notifications where title = 'Pengajuan rapat ditolak'"))[0].message).toContain("ditolak oleh ceo");
    });
  });

  it("tidak dapat ditandai dijadwalkan tanpa rapat tingkat grup, dan pengaju dapat membatalkan", async () => {
    await t.as({ id: ids.manajer }, async (q) => {
      const [{ v: id }] = await submit(q, unitA, [unitB]);

      await as(q, "grup");
      await expect(q("select public.meeting_request_decide($1, 'dijadwalkan', null, $2)", [id, "00000000-0000-4000-8000-000000000000"])).rejects.toMatchObject({ code: "22023" });
    });
    await t.as({ id: ids.manajer }, async (q) => {
      const [{ v: id }] = await submit(q, unitA, [unitB]);

      await q("select public.meeting_request_cancel($1)", [id]);
      await expect(q("select public.meeting_request_cancel($1)", [id])).rejects.toMatchObject({ code: "P0002" });
    });
  });

  it("CEO dapat meneruskan ke pembuat rapat grup, sekali, dan pengajuan tetap menunggu", async () => {
    await t.as({ id: ids.manajer }, async (q) => {
      const [{ v: id }] = await submit(q, unitA, [unitB]);

      await as(q, "grup");
      await expect(q("select public.meeting_request_forward($1, null)", [id])).rejects.toMatchObject({ code: "42501" });
    });
    await t.as({ id: ids.manajer }, async (q) => {
      const [{ v: id }] = await submit(q, unitA, [unitB]);

      await as(q, "ceo");
      await q("select public.meeting_request_forward($1, 'Mohon dijadwalkan minggu depan')", [id]);
      const [row] = await q<{ status: string; forwarded_note: string }>("select status, forwarded_note from public.meeting_request_list()");

      expect(row).toEqual({ status: "diajukan", forwarded_note: "Mohon dijadwalkan minggu depan" });
      expect((await q<{ n: string }>("select forwarder_name as n from public.meeting_request_list() where forwarded_note = 'Mohon dijadwalkan minggu depan'"))[0].n).not.toContain("wakil CEO");
      await as(q, "grup");
      expect(await q("select 1 from public.notifications where title = 'CEO meneruskan pengajuan rapat'")).toHaveLength(1);
    });
    await t.as({ id: ids.manajer }, async (q) => {
      const [{ v: id }] = await submit(q, unitA, [unitB]);

      await as(q, "ceo");
      await q("select public.meeting_request_forward($1, null)", [id]);
      await expect(q("select public.meeting_request_forward($1, null)", [id])).rejects.toMatchObject({ code: "22023" });
    });
  });

  it("wakil CEO diberi tahu, melihat pengajuan yang masuk, menolak, dan meneruskannya; sebelum ditunjuk tidak", async () => {
    await t.as({ id: ids.manajer }, async (q) => {
      await submit(q, unitA, [unitB]);

      await as(q, "wakil");
      expect(await q("select 1 from public.meeting_request_list() where not is_mine")).toHaveLength(0);
      expect(await q("select 1 from public.notifications where title = 'Pengajuan rapat lintas unit'")).toHaveLength(0);
    });

    await t.admin("insert into public.approval_delegates (user_id, delegated_by) values ($1, $2)", [ids.wakil, ids.ceo]);

    await t.as({ id: ids.manajer }, async (q) => {
      const [{ v: id }] = await submit(q, unitA, [unitB]);

      await as(q, "wakil");
      expect(await q("select 1 from public.notifications where title = 'Pengajuan rapat lintas unit'")).toHaveLength(1);
      expect((await q("select 1 from public.meeting_request_list() where id = $1 and not is_mine", [id])).length).toBe(1);
      await q("select public.meeting_request_forward($1, 'Diteruskan wakil')", [id]);
      expect(await q("select 1 from public.meeting_request_list() where id = $1 and forwarded_note = 'Diteruskan wakil'", [id])).toHaveLength(1);
      expect((await q<{ n: string }>("select forwarder_name as n from public.meeting_request_list() where id = $1", [id]))[0].n).toMatch(/ \(wakil CEO\)$/);
      await as(q, "grup");
      expect(await q("select 1 from public.notifications where title = 'Wakil CEO meneruskan pengajuan rapat'")).toHaveLength(1);
      await as(q, "wakil");

      await q("select public.meeting_request_decide($1, 'ditolak', 'Belum perlu sekarang', null)", [id]);
      expect(await q("select 1 from public.meeting_request_list() where id = $1 and status = 'ditolak'", [id])).toHaveLength(1);
      expect((await q<{ n: string }>("select decider_name as n from public.meeting_request_list() where id = $1", [id]))[0].n).toMatch(/ \(wakil CEO\)$/);
      await as(q, "manajer");
      expect((await q<{ message: string }>("select message from public.notifications where title = 'Pengajuan rapat ditolak' order by created_at desc limit 1"))[0].message).toContain("(wakil CEO)");
    });
    await t.as({ id: ids.manajer }, async (q) => {
      const [{ v: id }] = await submit(q, unitA, [unitB]);

      await as(q, "wakil");
      await expect(q("select public.meeting_request_decide($1, 'dijadwalkan', null, gen_random_uuid())", [id])).rejects.toMatchObject({ code: "22023" });
    });
  });

  it("tabelnya tidak dapat dibaca langsung", async () => {
    await expect(t.as({ id: ids.ceo }, (q) => q("select * from public.meeting_requests"))).rejects.toMatchObject({ code: "42501" });
  });
});
