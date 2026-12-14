import { describe, expect, it } from "vitest";

import { doneNote, listPage, type DoneState } from "@/lib/notification-done";

const state = (extra: Partial<DoneState> = {}): DoneState => ({ actionStatus: () => undefined, missing: false, ...extra });

describe("penjelasan notifikasi yang sudah dikerjakan", () => {
  it("tidak memberi penjelasan selama pekerjaannya masih bisa dilakukan, atau notifikasi hanya informasi", () => {
    expect(doneNote({ kind: "notulen-review", href: "/minutes/m1" }, { reviewNow: true }, state())).toBeUndefined();
    expect(doneNote({ kind: "tugas-selesai", href: "/action-items/a1" }, {}, state())).toBeUndefined();
  });

  it("menjelaskan sebabnya menurut keadaan terkini", () => {
    expect(doneNote({ kind: "notulen-review", href: "/minutes/m1" }, {}, state())).toContain("sudah ditinjau");
    expect(doneNote({ kind: "deadline", href: "/action-items/a1" }, {}, state({ actionStatus: () => "selesai" }))).toBe("Tugas ini sudah selesai.");
    expect(doneNote({ kind: "undangan", href: "/meetings/x" }, {}, state({ meetingStatus: "dibatalkan" }))).toBe("Rapat ini sudah dibatalkan.");
  });

  it("tombol serah terima dijelaskan hanya bila semua pekerjaannya selesai", () => {
    const item = { kind: "permintaan" as const, href: "/dashboard", links: [{ label: "A", href: "/action-items/a1" }, { label: "B", href: "/action-items/a2" }] };

    expect(doneNote(item, {}, state({ actionStatus: () => "selesai" }))).toContain("sudah selesai");
    expect(doneNote(item, {}, state({ actionStatus: (h) => (h.endsWith("a1") ? "selesai" : "berjalan") }))).toBeUndefined();
  });

  it("rekaman yang sudah tidak tersedia diarahkan ke daftarnya", () => {
    expect(doneNote({ kind: "verifikasi", href: "/action-items/a1" }, {}, state({ missing: true }))).toContain("daftarnya");
    expect(listPage("/minutes/m1")?.href).toBe("/minutes");
    expect(listPage("/dashboard")).toBeNull();
  });
});
