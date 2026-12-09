import { CalendarPlus, Download, MessageCircle } from "lucide-react";

import { googleCalendarUrl } from "@/lib/integrations/calendar";
import { whatsappShareUrl } from "@/lib/integrations/whatsapp-link";
import { appOrigin, toCalendarMeeting } from "@/lib/integrations/meeting-links";
import type { Meeting } from "@/lib/meeting-data/model";

const link = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50";

/**
 * Kalender dan berbagi (PRD §16) tanpa kredensial: .ics, templat Google Calendar, dan "click to chat" WhatsApp. Semua dibuka oleh
 * pengguna sendiri; aplikasi tidak mengirim data ke layanan lain. Rapat Rahasia: pesan dan acara tanpa judul.
 */
export async function MeetingShare({ meeting }: { meeting: Meeting }) {
  if (meeting.status === "Dibatalkan") return null;

  const cal = toCalendarMeeting(meeting, await appOrigin());
  const text = meeting.classification === "Rahasia"
    ? `Undangan rapat: ${meeting.date} ${meeting.startTime} WIB. Rincian: ${cal.appUrl}`
    : `Undangan rapat "${meeting.title}" — ${meeting.date} ${meeting.startTime} WIB${meeting.location ? `, ${meeting.location}` : ""}. Rincian: ${cal.appUrl}`;

  return (
    <div className="flex flex-wrap gap-2" aria-label="Kalender dan berbagi">
      <a className={link} href={`/meetings/${meeting.id}/ics`} download><Download className="size-4" aria-hidden />Unduh .ics</a>
      <a className={link} href={googleCalendarUrl(cal)} target="_blank" rel="noopener noreferrer"><CalendarPlus className="size-4" aria-hidden />Tambah ke Google Calendar<span className="sr-only"> (tab baru)</span></a>
      <a className={link} href={whatsappShareUrl(text)} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-4" aria-hidden />Bagikan via WhatsApp<span className="sr-only"> (tab baru)</span></a>
    </div>
  );
}
