import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { claims, createTestDb, type Query, type TestDb } from "./harness";

/** Migrasi 20270127000000: notifikasi "menunggu tindakan Anda" hanya tampil selama penerimanya masih dapat bertindak. */
describe("notifikasi sesuai hak penerima", () => {
  let t: TestDb;
  let u: Record<string, string>;
  let org: Record<string, string>;

  beforeAll(async () => {
    t = await createTestDb({ approvals: true });
    org = await t.orgNodes();
    u = await t.seedUsers([
      { key: "gsa", role: "super_admin" },
      { key: "ceo", role: "ceo", assignments: [[org.GRUP, "CEO"]] },
      { key: "dirMsj", role: "direktur_unit", assignments: [[org.MSJ, "Direktur"]] },
      { key: "staff", role: "staff", assignments: [[org.MSJ, "Staff"]] },
    ]);
    await t.db.query("update auth.users set encrypted_password = 'hash'");
  }, 120_000);

  afterAll(async () => {
    await t.db.close();
  });

  const become = async (q: Query, who: string) => {
    await q("reset role");
    await q("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    await q("select set_config('request.jwt.claims', $1, true)", [claims(who, Math.floor(Date.now() / 1000) + 10)]);
    await q("set local role authenticated");
  };
  const seen = async (q: Query, who: string) => {
    await become(q, who);
    return (await q<{ message: string }>("select message from public.notifications order by created_at")).map((r) => r.message);
  };
  const notice = async (q: Query, who: string, message: string) => {
    await q("reset role");
    await q("insert into public.notifications (recipient_id, kind, entity_type, message) values ($1, 'permintaan', 'akses', $2)", [who, message]);
  };
  const ask = async (q: Query) => {
    await become(q, u.gsa);
    return (await q<{ id: string }>("select public.admin_request_approval('nonaktifkan_akun', $1::jsonb, 'alasan uji') id", [JSON.stringify({ user: u.staff })]))[0].id;
  };
  const decide = async (q: Query, id: string) => {
    await q("reset role");
    await q("select public.approval_record_reauth($1)", [u.ceo]);
    await become(q, u.ceo);
    await q("select public.admin_decide_approval($1, false, 'Alasan uji penolakan')", [id]);
  };

  it("permintaan menunggu hilang dari CEO setelah diputuskan atau kedaluwarsa; hasilnya tetap terlihat pemohon", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      const id = await ask(q);
      expect(await seen(q, u.ceo)).toHaveLength(1);
      await decide(q, id);
      expect(await seen(q, u.ceo)).toEqual([]);
      expect((await seen(q, u.gsa)).some((m) => m.startsWith("Permintaan persetujuan ditolak"))).toBe(true);

      await ask(q);
      expect(await seen(q, u.ceo)).toHaveLength(1);
      await q("reset role");
      await q("update public.admin_approvals set created_at = now() - interval '2 days' where status = 'menunggu'");
      expect(await seen(q, u.ceo)).toEqual([]);
    });
  });

  it("notifikasi lama tanpa tombol: tampil hanya bagi yang masih berwenang", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await ask(q);
      await q("reset role");
      const [{ summary }] = await q<{ summary: string }>("select summary from public.admin_approvals where status = 'menunggu'");
      await notice(q, u.dirMsj, `Ada permintaan persetujuan yang menunggu keputusan Anda: ${summary}`);
      await notice(q, u.dirMsj, "Anda ditunjuk sebagai wakil penyetuju perubahan administrasi di Kemasjidan (menu Persetujuan Admin).");
      await notice(q, u.dirMsj, "Penunjukan Anda sebagai wakil penyetuju di Kemasjidan dicabut.");
      expect(await seen(q, u.dirMsj)).toEqual(["Penunjukan Anda sebagai wakil penyetuju di Kemasjidan dicabut."]);
    });
  });

  it("akses sementara dan koordinasi rapat hilang bila tidak ada lagi yang menunggu", async () => {
    await t.as({ id: u.gsa }, async (q) => {
      await notice(q, u.gsa, "Ada permintaan akses sementara yang menunggu keputusan Anda.");
      await notice(q, u.gsa, "Penanggung jawab utama Budi dinonaktifkan. 1 rapat perlu koordinasi.");
      expect(await seen(q, u.gsa)).toEqual([]);
    });
  });

  it("pemeriksa internal tidak dapat dipanggil pengguna", async () => {
    await t.as({ id: u.staff }, async (q) => {
      await become(q, u.staff);
      await expect(q("select public.notice_relevant($1, 'x', '[]'::jsonb)", [u.ceo])).rejects.toThrow(/permission denied/);
    });
  });
});
