import "server-only";

import { headers } from "next/headers";

import type { Meeting } from "@/lib/meeting-data/model";
import type { CalendarMeeting } from "@/lib/integrations/calendar";

/** Asal aplikasi untuk tautan di kalender/pesan: NEXT_PUBLIC_SITE_URL bila diisi, selain itu dari permintaan saat ini. */
export async function appOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");

  if (configured && /^https?:\/\//.test(configured)) return configured;

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");

  return `${proto}://${host}`;
}

/** Rapat (tanggal dan jam WIB) ke bentuk kalender. */
export function toCalendarMeeting(m: Meeting, origin: string): CalendarMeeting {
  const iso = (time: string) => `${m.date}T${time}:00+07:00`;

  return {
    id: m.id,
    title: m.title,
    classification: m.classification,
    startsAt: iso(m.startTime),
    endsAt: m.endTime ? iso(m.endTime) : null,
    location: m.location || undefined,
    link: m.link,
    appUrl: `${origin}/meetings/${m.id}`,
  };
}
