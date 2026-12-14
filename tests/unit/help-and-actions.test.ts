import { describe, expect, it } from "vitest";

import { detailOs } from "@/lib/audit-context-core";
import { actionKind } from "@/lib/busy-label";
import { guideFor, relevantSections } from "@/lib/help/guide";

describe("panduan bantuan", () => {
  it("bagian administrator tidak pernah diberikan kepada peran lain", () => {
    expect(guideFor("staff").some((s) => s.id.startsWith("admin-") || s.id === "buat-rapat")).toBe(false);
    expect(relevantSections("bagaimana mengundang pengguna baru", "staff").some((s) => s.id === "admin-pengguna")).toBe(false);
    expect(relevantSections("bagaimana mengundang pengguna baru", "super_admin")[0].id).toBe("admin-pengguna");
  });

  it("memilih bagian yang cocok dan membatasi jumlahnya", () => {
    expect(relevantSections("cara membuat rapat rahasia", "manager")[0].id).toBe("buat-rapat");
    expect(relevantSections("xyz", "staff").length).toBeLessThanOrEqual(4);
    expect(relevantSections("xyz", "staff").length).toBeGreaterThan(0);
  });
});

describe("animasi tombol sesuai aksi", () => {
  it("membaca jenis aksi dari kata kerja tombol", () => {
    expect([actionKind("Simpan Rapat"), actionKind("Kirim untuk tinjauan"), actionKind("Ya, hapus"), actionKind("Setujui"), actionKind("Tolak"), actionKind("Unggah berkas ini"), actionKind("Keluar")]).toEqual(["simpan", "kirim", "hapus", "setuju", "tolak", "unggah", "keluar"]);
    expect(actionKind(null)).toBe("proses");
  });
});

describe("detail perangkat", () => {
  it("melengkapi Windows dan Android dari petunjuk peramban, dan membuang karakter asing", () => {
    expect(detailOs("Windows", '"15.0.0"', '""')).toBe("Windows 11");
    expect(detailOs("Windows", '"10.0.0"')).toBe("Windows 10");
    expect(detailOs("Android 10", '"14.0.0"', '"SM-A546E"')).toBe("Android 14 · SM-A546E");
    expect(detailOs("Android 10", null, '"<b>x"')).toBe("Android 10 · bx");
    expect(detailOs("iOS 18", '"18.0"', '"iPhone"')).toBe("iOS 18");
  });
});
