/**
 * Tenggat tugas sebagai tanggal DAN waktu (PRD 8.2: "Deadline: tanggal dan waktu target penyelesaian";
 * PRD 14.3: terlambat = deadline lebih kecil dari waktu saat ini).
 *
 * Fungsi murni tanpa dependensi, dipakai bersama oleh domain demo dan layar bersama. Semua momen memakai offset
 * +07:00 (Asia/Jakarta, PRD 10) yang sama, sehingga dua nilai dapat dibandingkan sebagai teks.
 */

/** Jam batas bawaan untuk data lama yang hanya punya tanggal: akhir hari (sama dengan perilaku tanggal-saja sebelumnya). */
export const LEGACY_DEADLINE_TIME = "23:59";

export const isValidClockTime = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

const isoWib = (date: string, time: string) => `${date}T${time}:00+07:00`;

/** Momen batas tugas. Data lama tanpa jam dianggap berakhir 23:59. */
export function deadlineMoment(date: string, time?: string | null): string {
  return isoWib(date, time && isValidClockTime(time) ? time : LEGACY_DEADLINE_TIME);
}

/** Momen selesai: ISO apa adanya; tanggal saja (data lama) dianggap akhir hari. */
export function completionMoment(value: string): string {
  return value.length === 10 ? isoWib(value, LEGACY_DEADLINE_TIME) : value;
}

/** Jam "HH:mm" untuk tampilan; data lama tanpa jam memakai jam bawaan. */
export function deadlineTimeOf(time?: string | null): string {
  return time && isValidClockTime(time) ? time : LEGACY_DEADLINE_TIME;
}
