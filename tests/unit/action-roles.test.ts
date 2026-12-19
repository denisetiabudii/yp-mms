import { describe, expect, it } from "vitest";

import { actionRoles, badgeFor, nextStep } from "@/lib/action-roles";

const none = { isPic: false, isVerifier: false, isManager: false, isSupporter: false, isCreator: false };

describe("peran pada tindak lanjut", () => {
  it("tanpa peran apa pun berarti hanya melihat", () => {
    expect(actionRoles(none)).toEqual([]);
    expect(badgeFor([])).toEqual({ label: "Hanya lihat", viewOnly: true });
  });

  it("urutannya menaruh peran yang paling menentukan lebih dulu", () => {
    expect(actionRoles({ ...none, isCreator: true, isPic: true, isSupporter: true })).toEqual(["pic", "pendukung", "pembuat"]);
    expect(badgeFor(actionRoles({ ...none, isVerifier: true, isManager: true }))).toEqual({ label: "Verifikator", viewOnly: false });
  });
});

describe("langkah berikutnya", () => {
  const base = { pic: "Eko", verifier: "Dimas", canUpdate: false, canVerify: false, canManage: false };

  it("PIC diminta memperbarui progres", () => {
    expect(nextStep({ ...base, status: "Berjalan", canUpdate: true })).toMatch(/Giliran Anda: perbarui progres/);
  });

  it("pengelola atau verifikator yang bukan PIC boleh memperbarui, tetapi giliran tetap PIC", () => {
    const text = nextStep({ ...base, status: "Berjalan", canUpdate: true, isPic: false, canManage: true });

    expect(text).toMatch(/^Menunggu Eko memperbarui progres\. Anda juga boleh memperbaruinya atas nama PIC/);
    expect(text).not.toMatch(/Giliran Anda/);
  });

  it("verifikator diminta memeriksa saat menunggu verifikasi", () => {
    expect(nextStep({ ...base, status: "Menunggu verifikasi", canVerify: true })).toMatch(/Giliran Anda: periksa/);
  });

  it("yang hanya melihat diberi tahu siapa yang ditunggu", () => {
    expect(nextStep({ ...base, status: "Berjalan" })).toBe("Menunggu Eko memperbarui progres.");
    expect(nextStep({ ...base, status: "Menunggu verifikasi" })).toMatch(/Menunggu verifikasi dari Dimas/);
  });

  it("pengelola diberi tahu bahwa ia bisa mengubah penugasan", () => {
    expect(nextStep({ ...base, status: "Berjalan", canManage: true })).toMatch(/Ubah Penugasan/);
  });

  it("tugas yang sudah ditutup hanya bisa dilihat", () => {
    expect(nextStep({ ...base, status: "Selesai", canManage: true })).toMatch(/Hanya bisa dilihat/);
    expect(nextStep({ ...base, status: "Dibatalkan" })).toMatch(/Hanya bisa dilihat/);
  });
});
