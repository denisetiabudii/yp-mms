/**
 * Integrasi kalender TANPA kredensial (PRD §16 Google Calendar): berkas .ics standar (RFC 5545) yang dapat diimpor ke Google
 * Calendar, Outlook, atau kalender ponsel, dan tautan "Tambahkan ke Google Calendar" (templat publik Google, tanpa OAuth).
 * Sinkronisasi dua arah dengan OAuth Google sengaja tidak dibuat: memerlukan kredensial klien dan persetujuan pemilik data.
 * Rapat Rahasia: isi tidak disertakan (hanya "Rapat Rahasia" dan waktu), agar judul tidak keluar dari aplikasi.
 */

export type CalendarMeeting = {
  id: string;
  title: string;
  classification: "Umum" | "Internal" | "Rahasia";
  /** ISO dengan zona waktu. */
  startsAt: string;
  /** null = sampai selesai (dianggap 1 jam untuk kalender). */
  endsAt: string | null;
  location?: string;
  link?: string;
  appUrl: string;
};

const utc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const end = (m: CalendarMeeting) => m.endsAt ?? new Date(Date.parse(m.startsAt) + 60 * 60 * 1000).toISOString();
const secret = (m: CalendarMeeting) => m.classification === "Rahasia";

/** Teks iCalendar: escape koma, titik koma, garis miring terbalik, dan baris baru. */
const ical = (v: string) => v.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Lipat baris > 75 oktet (RFC 5545 §3.1). */
function fold(line: string) {
  const out: string[] = [];
  let rest = line;

  while (Buffer.byteLength(rest, "utf8") > 75) {
    let cut = 75;

    while (Buffer.byteLength(rest.slice(0, cut), "utf8") > 75) cut -= 1;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }

  out.push(rest);
  return out.join("\r\n");
}

export function meetingIcs(m: CalendarMeeting, now: Date = new Date()): string {
  const title = secret(m) ? "Rapat Rahasia" : m.title;
  const description = secret(m) ? `Buka rincian di aplikasi: ${m.appUrl}` : [m.link ? `Tautan rapat: ${m.link}` : "", `Rincian: ${m.appUrl}`].filter(Boolean).join("\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//YP-MMS//Rapat//ID",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${m.id}@yp-mms`,
    `DTSTAMP:${utc(now.toISOString())}`,
    `DTSTART:${utc(m.startsAt)}`,
    `DTEND:${utc(end(m))}`,
    `SUMMARY:${ical(title)}`,
    `DESCRIPTION:${ical(description)}`,
    ...(m.location && !secret(m) ? [`LOCATION:${ical(m.location)}`] : []),
    `URL:${m.appUrl}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return lines.map(fold).join("\r\n") + "\r\n";
}

/** Tautan templat Google Calendar (dibuka pengguna sendiri; tidak ada data yang dikirim aplikasi ke Google). */
export function googleCalendarUrl(m: CalendarMeeting): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: secret(m) ? "Rapat Rahasia" : m.title,
    dates: `${utc(m.startsAt)}/${utc(end(m))}`,
    details: secret(m) ? `Rincian: ${m.appUrl}` : `${m.link ? `Tautan rapat: ${m.link}\n` : ""}Rincian: ${m.appUrl}`,
    ...(m.location && !secret(m) ? { location: m.location } : {}),
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
