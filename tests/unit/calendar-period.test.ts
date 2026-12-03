import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  countMeetingsInPeriod,
  periodRange,
  periodSummaryLabel,
} from "@/lib/calendar-period";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

describe("periodRange bulan", () => {
  it("menghitung awal dan akhir bulan", () => {
    expect(periodRange("bulan", "2028-02-15")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(periodRange("bulan", "2027-02-10")).toEqual({ start: "2027-02-01", end: "2027-02-28" });
    expect(periodRange("bulan", "2026-12-31")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
  });
});

describe("periodRange minggu", () => {
  it("Senin sampai Minggu", () => {
    expect(periodRange("minggu", "2026-03-04")).toEqual({ start: "2026-03-02", end: "2026-03-08" });
    expect(periodRange("minggu", "2026-12-31")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
  });

  it("Senin dan Minggu berada pada minggu yang sama", () => {
    const expected = { start: "2026-03-02", end: "2026-03-08" };

    expect(periodRange("minggu", "2026-03-02")).toEqual(expected);
    expect(periodRange("minggu", "2026-03-08")).toEqual(expected);
  });
});

describe("periodRange agenda", () => {
  it("sama dengan rentang bulan", () => {
    for (const cursor of ["2028-02-15", "2027-02-10", "2026-12-31", "2026-01-01", "2026-07-20"]) {
      expect(periodRange("agenda", cursor)).toEqual(periodRange("bulan", cursor));
    }
  });
});

describe("countMeetingsInPeriod", () => {
  const range = { start: "2026-03-02", end: "2026-03-08" };

  it("inklusif pada awal dan akhir", () => {
    expect(countMeetingsInPeriod([{ date: "2026-03-02" }, { date: "2026-03-08" }], range)).toBe(2);
  });

  it("mengecualikan tanggal di luar rentang", () => {
    expect(countMeetingsInPeriod([{ date: "2026-03-01" }, { date: "2026-03-09" }], range)).toBe(0);
  });

  it("daftar kosong menghasilkan 0", () => {
    expect(countMeetingsInPeriod([], range)).toBe(0);
  });

  it("menghitung persis daftar yang diberikan, termasuk yang dibatalkan", () => {
    const list = [
      { date: "2026-03-03", status: "Dijadwalkan" },
      { date: "2026-03-04", status: "Dibatalkan" },
      { date: "2026-03-04", status: "Selesai" },
    ];

    expect(countMeetingsInPeriod(list, range)).toBe(3);
  });
});

describe("periodSummaryLabel", () => {
  it("label sesuai jumlah", () => {
    expect(periodSummaryLabel(0)).toBe("Tidak ada rapat pada periode ini");
    expect(periodSummaryLabel(1)).toBe("1 rapat pada periode ini");
    expect(periodSummaryLabel(12)).toBe("12 rapat pada periode ini");
  });
});

describe("pemeriksaan sumber", () => {
  const view = read("src/app/(dashboard)/calendar/calendar-view.tsx");

  it("calendar-view memakai helper dengan daftar tersaring", () => {
    expect(view).toContain('from "@/lib/calendar-period"');
    expect(view).toContain("countMeetingsInPeriod(filtered");
    expect(view).toContain('role="status"');
    expect(view).toContain('data-testid="calendar-period-summary"');
  });

  it("ekspresi yang harus dipertahankan tetap ada", () => {
    expect(view).toContain("permissions ? permissions.createMeeting : true");
    expect(view).toContain("{canCreate && (");
  });

  it("calendar-period.ts hanya mengimpor dari @/lib/dates", () => {
    const src = read("src/lib/calendar-period.ts");
    const sources = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);

    expect(sources).toEqual(["@/lib/dates"]);
    expect(src).not.toMatch(/^\s*import\s+"/m);
  });

  it("halaman demo tetap memakai CalendarView yang sama", () => {
    const demo = read("src/app/demo/(app)/calendar/page.tsx");

    expect(demo).toContain("CalendarView");
    expect(demo).toContain('from "@/app/(dashboard)/calendar/calendar-view"');
  });
});
