import { addDays, addMonths, startOfWeek } from "@/lib/dates";

export type CalendarPeriodView = "bulan" | "minggu" | "agenda";

/** Rentang periode (inklusif) berisi tanggal kursor. Tanggal berformat ISO "YYYY-MM-DD". */
export function periodRange(view: CalendarPeriodView, cursor: string): { start: string; end: string } {
  if (view === "minggu") {
    const start = startOfWeek(cursor);

    return { start, end: addDays(start, 6) };
  }

  // "bulan" dan "agenda": satu bulan kalender penuh.
  const start = addMonths(cursor, 0);

  return { start, end: addDays(addMonths(cursor, 1), -1) };
}

/** Menghitung seluruh rapat pada daftar yang diberikan (tanpa penyaringan status) dalam rentang inklusif. */
export function countMeetingsInPeriod(
  meetings: ReadonlyArray<{ date: string }>,
  range: { start: string; end: string },
): number {
  return meetings.filter((m) => m.date >= range.start && m.date <= range.end).length;
}

export function periodSummaryLabel(count: number): string {
  return count === 0 ? "Tidak ada rapat pada periode ini" : `${count} rapat pada periode ini`;
}
