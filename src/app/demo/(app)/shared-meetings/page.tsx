"use client";

import { DemoAdminOnly } from "@/components/demo/admin-guard";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { SharedMeetingList } from "@/components/meetings/shared-meeting-view";
import { CLASSIFICATION_LABEL, MEETING_STATUS_LABEL } from "@/domain/labels";
import { canReadSharedMeeting } from "@/domain/policy";
import { formatDateTime } from "@/lib/dates";

/** Mode Demo: rapat yang dibagikan kepada Super Admin (PRD §5), sama dengan Produksi. Hanya baca. */
export default function DemoSharedMeetingsPage() {
  const db = useDemoDb();
  const session = useDemoSession();

  if (!db || !session) return null;

  const items = db.meetings
    .filter((m) => canReadSharedMeeting(db, session.actor, m))
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    .map((m) => ({ id: m.id, title: m.title, number: m.number, when: formatDateTime(m.startsAt), classification: CLASSIFICATION_LABEL[m.classification], status: MEETING_STATUS_LABEL[m.status] }));

  return (
    <DemoAdminOnly>
      <SharedMeetingList items={items} hrefOf={(id) => `/demo/shared-meetings/${id}`} />
    </DemoAdminOnly>
  );
}
