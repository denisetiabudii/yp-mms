import { beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

// Meniru urutan GoTrue: undang (tanpa hash) -> klik tautan (hash acak sementara) -> pengguna menyimpan kata sandinya.
describe("gerbang kata sandi akun undangan", () => {
  let t: TestDb;
  let ids: Record<string, string>;

  const ready = async (key: string) =>
    t.as({ id: ids[key] }, async (q) => ({
      passwordSet: (await q<{ v: boolean }>("select public.my_password_set() as v"))[0].v,
      session: (await q<{ v: boolean }>("select public.is_session_valid() as v"))[0].v,
    }));

  beforeAll(async () => {
    t = await createTestDb();
    ids = await t.seedUsers([{ key: "lama" }, { key: "tamu" }]);
    await t.db.query("update auth.users set encrypted_password = 'hash-lama' where id = $1", [ids.lama]);
    await t.db.query("update auth.users set invited_at = now() where id = $1", [ids.tamu]);
  });

  it("akun yang dibuat dengan kata sandi tidak terpengaruh", async () => {
    expect(await ready("lama")).toEqual({ passwordSet: true, session: true });
  });

  it("mengklik tautan (kata sandi sementara) belum membuka akses", async () => {
    await t.db.query("update auth.users set encrypted_password = 'acak-sementara', email_confirmed_at = now() where id = $1", [ids.tamu]);

    expect(await ready("tamu")).toEqual({ passwordSet: false, session: false });
  });

  it("sesudah pengguna menyimpan kata sandinya sendiri, akses terbuka", async () => {
    await t.db.query("update auth.users set encrypted_password = 'pilihan-pengguna' where id = $1", [ids.tamu]);

    expect(await ready("tamu")).toEqual({ passwordSet: true, session: true });
  });
});
