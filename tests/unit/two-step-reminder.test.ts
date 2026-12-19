import { describe, expect, it } from "vitest";

import { needsTwoStepReminder } from "@/lib/auth/mfa";

describe("pengingat verifikasi 2 langkah", () => {
  const base = { featureActive: true, hasVerifiedFactor: false };

  it("mengingatkan CEO dan Super Admin yang belum memasang", () => {
    expect(needsTwoStepReminder({ ...base, role: "ceo" })).toBe(true);
    expect(needsTwoStepReminder({ ...base, role: "super_admin" })).toBe(true);
  });

  it("tidak mengingatkan yang sudah memasang", () => {
    expect(needsTwoStepReminder({ ...base, role: "ceo", hasVerifiedFactor: true })).toBe(false);
  });

  it("tidak mengingatkan peran lain", () => {
    for (const role of ["manager", "direktur_unit", "kepala_divisi", "notulis", "staff"]) expect(needsTwoStepReminder({ ...base, role })).toBe(false);
  });

  it("tidak mengingatkan bila fitur belum aktif di database (tidak ada yang bisa dipasang)", () => {
    expect(needsTwoStepReminder({ ...base, role: "ceo", featureActive: false })).toBe(false);
  });
});
