import { SharedMeetingList } from "@/components/meetings/shared-meeting-view";
import { CLASSIFICATION_LABEL, MEETING_STATUS_LABEL } from "@/domain/labels";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Rapat Dibagikan | YP-MMS" };

type Row = { id: string; meeting_number: string | null; title: string; classification: keyof typeof CLASSIFICATION_LABEL; status: keyof typeof MEETING_STATUS_LABEL; starts_at: string };

/**
 * PRD §5 Super Admin: "Akses isi rapat tetap mengikuti kebijakan dan penugasan khusus." Daftar ini hanya berisi rapat yang
 * SECARA EKSPLISIT dibagikan kepada Super Admin oleh pengelola rapat (izin akses rapat). RLS basis data yang menyaringnya;
 * Super Admin tidak dapat membagikan rapat kepada dirinya sendiri, dan tidak dapat menulis apa pun di alur kerja.
 */
export default async function SharedMeetingsPage() {
  await requireRole(ADMIN_ROLES);

  const { data, error } = await (await createClient())
    .from("meetings")
    .select("id, meeting_number, title, classification, status, starts_at")
    .order("starts_at", { ascending: false })
    .limit(200);

  return (
    <SharedMeetingList
      failed={!!error}
      hrefOf={(id) => `/shared-meetings/${id}`}
      items={((data ?? []) as Row[]).map((m) => ({
        id: m.id,
        title: m.title,
        number: m.meeting_number,
        when: formatDateTime(m.starts_at),
        classification: CLASSIFICATION_LABEL[m.classification] ?? m.classification,
        status: MEETING_STATUS_LABEL[m.status] ?? m.status,
      }))}
    />
  );
}
