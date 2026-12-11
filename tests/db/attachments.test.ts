import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/**
 * Migration 20261216000000: attachments for minutes and completion evidence. The in-memory database has no `storage` schema, so
 * the storage-object existence check is skipped here (it is exercised against the real project); everything else is covered.
 */
describe("attachments: authority, limits, privacy and audit", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb();
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "admin", role: "super_admin" },
      { key: "mgr", role: "manager", assignments: [[org.PRG, "Manager"]] },
      { key: "leader", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "writer", role: "notulis", assignments: [[org.PRG, "Notulis"]] },
      { key: "pic", role: "staff", assignments: [[org.PRG, "Staff"]] },
      { key: "outsider", role: "manager", assignments: [[org.KEU, "Manager"]] },
    ]);
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [u[who]]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(u[who], Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
  };
  const codeOf = async (q: Query, fn: () => Promise<unknown>) => {
    await q("savepoint s");
    try {
      await fn();
      await q("release savepoint s");

      return "ok";
    } catch (error) {
      await q("rollback to savepoint s");

      return (error as { code?: string }).code ?? "?";
    }
  };
  const id = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, "0")}`;

  /** A confidential meeting managed by `mgr`, notetaker `writer`, and a task for `pic`. */
  const fixture = async (q: Query) => {
    await become(q, "mgr");

    const meeting = (
      await q<{ id: string }>(
        "select public.meeting_create(null, 'PENANDA-JUDUL-RAHASIA', null, 'koordinasi', $1, 'rahasia', 'luring', 'Ruang', null, '2026-12-10T09:00:00+07:00', '2026-12-10T10:00:00+07:00', $2, $3, null, $4::uuid[], '[{\"topic\":\"Agenda satu\"}]') as id",
        [org.PRG, u.leader, u.writer, `{${u.writer},${u.pic}}`],
      )
    )[0].id;
    const action = (
      await q<{ id: string }>("select public.action_create(null, 'Tugas uji', $1, null, $2, '{}'::uuid[], now() + interval '5 days', 'normal', 'Dokumen', $3) as id", [meeting, u.pic, u.leader])
    )[0].id;

    return { meeting, action };
  };
  const register = (q: Query, path: string, name = "notulen.pdf", mime = "application/pdf", size = 1000) => q<{ r: string }>("select public.attachment_register($1, $2, $3, $4) as r", [path, name, mime, size]).then((r) => r[0].r);

  it("only the notetaker may attach to a minute; the manager, the leader, the outsider, the participant and the Super Admin may not", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const { meeting } = await fixture(q);

      await become(q, "writer");
      await register(q, `m/${meeting}/${id(1)}-notulen.pdf`);
      await register(q, `m/${meeting}/${id(2)}-daftar-hadir.png`, "daftar-hadir.png", "image/png");

      for (const who of ["mgr", "leader", "outsider", "admin", "pic"]) {
        await become(q, who);
        expect(await codeOf(q, () => register(q, `m/${meeting}/${id(3)}-x.pdf`)), who).toBe("42501");
      }
    });
  });

  it("while the minute is under review nothing can be attached or removed", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const { meeting } = await fixture(q);

      await become(q, "writer");

      const att = await register(q, `m/${meeting}/${id(40)}-a.pdf`);

      await q("reset role");
      await q("insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by) values ($1, 'menunggu_review', '{}'::jsonb, $2, $2) on conflict (meeting_id) do update set status = 'menunggu_review'", [meeting, u.writer]);
      await become(q, "writer");
      expect(await codeOf(q, () => register(q, `m/${meeting}/${id(41)}-b.pdf`))).toBe("42501");
      expect(await codeOf(q, () => q("select public.attachment_remove($1)", [att]))).toBe("42501");
    });
  });

  it("limits and types are enforced from settings; dangerous or unknown types are refused; the path must match the target", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const { meeting, action } = await fixture(q);

      await become(q, "writer");
      expect(await codeOf(q, () => register(q, `m/${meeting}/${id(4)}-a.exe`, "a.exe")), "exe").toBe("22023");
      expect(await codeOf(q, () => register(q, `m/${meeting}/${id(5)}-a.html`, "a.html")), "html").toBe("22023");
      expect(await codeOf(q, () => register(q, `m/${meeting}/${id(6)}-a`, "tanpa-ekstensi")), "no extension").toBe("22023");
      expect(await codeOf(q, () => register(q, `m/${meeting}/${id(7)}-a.pdf`, "a.pdf", "application/pdf", 11 * 1024 * 1024)), "over 10 MB").toBe("22023");
      expect(await codeOf(q, () => register(q, `m/${meeting}/../${id(8)}-a.pdf`)), "path traversal").toBe("42501");
      expect(await codeOf(q, () => register(q, `x/${meeting}/${id(9)}-a.pdf`)), "unknown prefix").toBe("42501");
      expect(await codeOf(q, () => register(q, `a/${action}/${id(10)}-a.pdf`)), "the notetaker cannot add task evidence").toBe("42501");
      await become(q, "admin");
      expect(await codeOf(q, () => q("select public.admin_set_attachment_limits(2, array['pdf','exe'])")), "exe cannot be allowed").toBe("22023");
      await q("select public.admin_set_attachment_limits(2, array['pdf'])");
      await become(q, "writer");
      expect(await codeOf(q, () => register(q, `m/${meeting}/${id(11)}-a.png`, "a.png", "image/png")), "png no longer allowed").toBe("22023");
      expect(await codeOf(q, () => register(q, `m/${meeting}/${id(12)}-a.pdf`, "a.pdf", "application/pdf", 3 * 1024 * 1024)), "over the new 2 MB limit").toBe("22023");
      await become(q, "mgr");
      expect(await codeOf(q, () => q("select public.admin_set_attachment_limits(10, array['pdf'])")), "non-admin cannot change limits").toBe("42501");
    });
  });

  it("only people who may see the meeting can list or open a file; a confidential minute stays hidden from the outsider and the Super Admin", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const { meeting } = await fixture(q);

      await become(q, "writer");

      const att = await register(q, `m/${meeting}/${id(20)}-rahasia.pdf`, "rahasia.pdf");

      for (const [who, n] of [["writer", 1], ["mgr", 1], ["leader", 1], ["pic", 1], ["outsider", 0], ["admin", 0]] as const) {
        await become(q, who);
        expect((await q("select * from public.attachment_list('meeting', $1)", [meeting])).length, `list ${who}`).toBe(n);
        expect((await q("select * from public.attachment_path($1)", [att])).length, `path ${who}`).toBe(n);
        expect((await q("select 1 from public.attachments where id = $1", [att])).length, `table ${who}`).toBe(n);
      }
    });
  });

  it("after the minute is approved nothing can be attached or removed (amendment is the only route)", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const { meeting } = await fixture(q);

      await become(q, "writer");

      const att = await register(q, `m/${meeting}/${id(30)}-a.pdf`);

      await q("reset role");
      await q("insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by) values ($1, 'disetujui', '{}'::jsonb, $2, $2) on conflict (meeting_id) do update set status = 'disetujui'", [meeting, u.writer]);
      await become(q, "writer");
      expect(await codeOf(q, () => register(q, `m/${meeting}/${id(31)}-b.pdf`))).toBe("42501");
      expect(await codeOf(q, () => q("select public.attachment_remove($1)", [att]))).toBe("42501");
    });
  });

  it("task evidence: the PIC and the task manager may attach while the task is open; others may not; a closed task is read-only", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const { action } = await fixture(q);

      await become(q, "pic");

      const ev = await register(q, `a/${action}/${id(40)}-hasil.pdf`, "hasil.pdf");

      expect((await q<{ kind: string }>("select kind from public.attachment_list('action', $1)", [action]))[0].kind).toBe("bukti");
      for (const who of ["outsider", "admin"]) {
        await become(q, who);
        expect(await codeOf(q, () => register(q, `a/${action}/${id(41)}-x.pdf`)), who).toBe("42501");
        expect((await q("select * from public.attachment_list('action', $1)", [action])).length, `list ${who}`).toBe(0);
      }
      await q("reset role");
      await q("update public.action_items set status = 'selesai', completed_at = now(), progress = 100 where id = $1", [action]);
      await become(q, "pic");
      expect(await codeOf(q, () => register(q, `a/${action}/${id(42)}-y.pdf`)), "closed task").toBe("42501");
      expect(await codeOf(q, () => q("select public.attachment_remove($1)", [ev])), "closed task remove").toBe("42501");
    });
  });

  it("removal is a soft delete by the uploader or manager, audited without the meeting title or file name", async () => {
    await t.as({ id: u.mgr }, async (q) => {
      const { meeting } = await fixture(q);

      await become(q, "writer");

      const att = await register(q, `m/${meeting}/${id(50)}-a.pdf`, "RAHASIA-NAMA.pdf");

      await become(q, "pic");
      expect(await codeOf(q, () => q("select public.attachment_remove($1)", [att])), "unrelated").toBe("42501");
      await become(q, "writer");
      await q("select public.attachment_remove($1)", [att]);
      await q("reset role");
      expect((await q<{ deleted_at: string | null }>("select deleted_at from public.attachments where id = $1", [att]))[0].deleted_at).not.toBeNull();
      await become(q, "writer");
      expect((await q("select * from public.attachment_list('meeting', $1)", [meeting])).length).toBe(0);
      await q("reset role");

      const rows = await q<{ action: string; summary: string; object_label: string }>("select action, summary, object_label from public.audit_logs where object_type = 'Lampiran' order by id");

      expect(rows.map((r) => r.action)).toEqual(["Tambah", "Hapus"]);
      expect(JSON.stringify(rows)).not.toMatch(/PENANDA-JUDUL-RAHASIA|RAHASIA-NAMA/);
    });
  });
});
