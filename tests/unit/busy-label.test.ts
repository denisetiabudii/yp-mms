import { describe, expect, it } from "vitest";

import { busyMessage } from "@/lib/busy-label";

describe("busyMessage", () => {
  it("mengubah kata kerja tombol menjadi keterangan yang relevan", () => {
    expect(busyMessage("Simpan nama")).toBe("Menyimpan nama… mohon tunggu sampai selesai");
    expect(busyMessage("Kirim Undangan")).toBe("Mengirim Undangan… mohon tunggu sampai selesai");
    expect(busyMessage("Nonaktifkan")).toBe("Menonaktifkan… mohon tunggu sampai selesai");
  });
  it("memakai tulisan tombol apa adanya bila kata kerjanya tidak dikenal", () => {
    expect(busyMessage("Rapat Baru")).toBe("Memproses “Rapat Baru”… mohon tunggu sampai selesai");
  });
  it("jatuh ke pesan umum bila tidak ada label atau terlalu panjang", () => {
    expect(busyMessage(null)).toMatch(/^Memproses permintaan Anda/);
    expect(busyMessage("x".repeat(80))).toMatch(/^Memproses permintaan Anda/);
  });
  it("membuang titik tiga dan spasi ganda", () => {
    expect(busyMessage("  Simpan   batas… ")).toBe("Menyimpan batas… mohon tunggu sampai selesai");
  });
});
