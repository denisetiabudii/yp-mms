import "server-only";

import { emailConfigured, sendEmail } from "@/lib/integrations/email";
import { appOrigin, toCalendarMeeting } from "@/lib/integrations/meeting-links";
import { googleCalendarUrl } from "@/lib/integrations/calendar";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";

/**
 * E-mail undangan setelah rapat dibuat (opsional; lihat email.ts). Rapat dibaca lewat sesi pembuat (RLS). Alamat e-mail peserta
 * hanya dibaca di server dengan kunci admin dan tidak pernah dikirim ke peramban. Rapat Rahasia: e-mail tanpa judul dan lokasi.
 * Kegagalan e-mail tidak membatalkan rapat (notifikasi dalam aplikasi tetap terkirim lewat basis data).
 */
export async function sendMeetingInvites(meetingId: string): Promise<number> {
  if (!emailConfigured() || !isAdminClientConfigured()) return 0;

  try {
    const detail = await (await getMeetingQueries()).getById(meetingId);
    const admin = createAdminClient();

    if (!detail || !admin) return 0;

    const m = detail.meeting;
    const ids = [...new Set([...(m.participantIds ?? []), m.notetakerId].filter((x): x is string => !!x))].slice(0, 100);
    const users = await Promise.all(ids.map((id) => admin.auth.admin.getUserById(id).then((r) => r.data.user?.email ?? null, () => null)));
    const to = users.filter((e): e is string => !!e);
    const cal = toCalendarMeeting(m, await appOrigin());
    const secret = m.classification === "Rahasia";
    const result = await sendEmail({
      to,
      subject: secret ? "Undangan rapat" : `Undangan rapat: ${m.title}`.slice(0, 200),
      text: [
        "Anda diundang ke rapat berikut.",
        secret ? "" : `Judul: ${m.title}`,
        `Waktu: ${m.date} ${m.startTime}${m.endTime ? `–${m.endTime}` : ""} WIB`,
        secret || !m.location ? "" : `Lokasi: ${m.location}`,
        `Rincian dan konfirmasi kehadiran: ${cal.appUrl}`,
        `Tambahkan ke Google Calendar: ${googleCalendarUrl(cal)}`,
      ].filter(Boolean).join("\n"),
    });

    return "reason" in result ? 0 : result.sent;
  } catch {
    console.error("[email] undangan gagal disiapkan");
    return 0;
  }
}
