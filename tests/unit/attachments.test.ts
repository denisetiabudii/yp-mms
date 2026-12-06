import { describe, expect, it } from "vitest";

import { DEFAULT_LIMITS, extensionOf, formatSize, safeFileName, storagePath, validateFile } from "@/lib/attachments/model";

const ID = "00000000-0000-4000-8000-000000000001";

describe("attachment model", () => {
  it("builds storage paths that stay inside the meeting or task folder, whatever the file name", () => {
    expect(storagePath("meeting", ID, "Notulen Rapat.pdf", "u1")).toBe(`m/${ID}/u1-Notulen-Rapat.pdf`);
    expect(storagePath("action", ID, "bukti.png", "u2")).toBe(`a/${ID}/u2-bukti.png`);

    for (const hostile of ["../../etc/passwd", "..\\..\\x.pdf", "a/b/c.pdf", "x\u0000y.pdf", "  .hidden.pdf", "<script>.pdf", "ｆｕｌｌ.pdf"]) {
      const path = storagePath("meeting", ID, hostile, "u");

      expect(path.startsWith(`m/${ID}/u-`), hostile).toBe(true);
      expect(path.split("/").length, hostile).toBe(3); // no extra folder separators
      expect(path, hostile).not.toContain("..");
    }
    expect(safeFileName("")).toBe("berkas");
    expect(safeFileName("x".repeat(300)).length).toBeLessThanOrEqual(100);
  });

  it("validates type and size against the limits and never trusts the displayed name's case", () => {
    expect(validateFile("a.pdf", 1000, DEFAULT_LIMITS)).toBeNull();
    expect(validateFile("A.PDF", 1000, DEFAULT_LIMITS)).toBeNull();
    expect(validateFile("a.exe", 1000, DEFAULT_LIMITS)).toMatch(/tidak diizinkan/);
    expect(validateFile("a.svg", 1000, DEFAULT_LIMITS)).toMatch(/tidak diizinkan/);
    expect(validateFile("tanpa-ekstensi", 1000, DEFAULT_LIMITS)).toMatch(/tidak diizinkan/);
    expect(validateFile("a.pdf", 0, DEFAULT_LIMITS)).toMatch(/kosong/);
    expect(validateFile("a.pdf", 11 * 1024 * 1024, DEFAULT_LIMITS)).toMatch(/10 MB/);
    expect(validateFile("a.pdf", 3 * 1024 * 1024, { maxMb: 2, allowed: ["pdf"] })).toMatch(/2 MB/);
    expect(extensionOf("laporan.final.DOCX")).toBe("docx");
  });

  it("formats sizes for people", () => {
    expect([formatSize(500), formatSize(2048), formatSize(5 * 1024 * 1024)]).toEqual(["500 B", "2 KB", "5.0 MB"]);
  });
});
