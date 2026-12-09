import { getSessionState } from "@/lib/auth/session";
import { getFeatureAccess } from "@/lib/auth/workflow-access";
import { meetingIcs } from "@/lib/integrations/calendar";
import { appOrigin, toCalendarMeeting } from "@/lib/integrations/meeting-links";
import { getMeetingQueries } from "@/lib/meeting-data/server";

/**
 * Unduh rapat sebagai berkas kalender .ics (impor ke Google Calendar, Outlook, kalender ponsel). Hanya rapat yang boleh dilihat
 * pemanggil (RLS); selain itu 404 tanpa membedakan "tidak ada" dari "tidak boleh". Rapat Rahasia tanpa judul dan lokasi.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionState();

  if (session.status !== "ok") return new Response("Silakan masuk terlebih dahulu.", { status: 401 });
  if (!(await getFeatureAccess()).workflow) return new Response("Akses ditolak.", { status: 403 });

  const { id } = await params;
  const detail = await (await getMeetingQueries()).getById(id);

  if (!detail || detail.meeting.source !== "database") return new Response("Rapat tidak ditemukan.", { status: 404 });

  const body = meetingIcs(toCalendarMeeting(detail.meeting, await appOrigin()));

  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="rapat-${detail.meeting.id.slice(0, 8)}.ics"`,
      "Cache-Control": "private, no-store",
    },
  });
}
