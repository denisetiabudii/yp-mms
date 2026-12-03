import { notFound } from "next/navigation";

import { ACTION_ITEMS, isOpen } from "@/lib/actions";
import { getSessionState } from "@/lib/auth/session";
import { labelPeople, loadMeetingDirectory, type DirectoryClient } from "@/lib/meeting-data/directory";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { createClient } from "@/lib/supabase/server";

import { DatabaseMeetingControls } from "./database-meeting-controls";
import { MeetingDetailView } from "./meeting-detail-view";

type Props = {
  // Next.js 15+: params berupa Promise.
  params: Promise<{ id: string }>;
};

export default async function MeetingDetailPage({ params }: Props) {
  const { id } = await params;
  const queries = await getMeetingQueries();
  const detail = await queries.getById(id);

  // Netral: tidak membedakan "tidak ada" dari "tidak boleh dilihat" (cegah IDOR). Penyaringan
  // dilakukan sumber data (dummy sekarang; nanti RLS can_view_meeting() yang menentukan).
  if (!detail) notFound();

  const { meeting, canManage } = detail;
  const openActionItems = ACTION_ITEMS.filter((a) => a.meetingId === meeting.id && isOpen(a.status)).length;

  // Rapat dari database: tambahkan kontrol tulis (mulai/selesai, notulis, kehadiran sendiri, batalkan). Identitas dari sesi, bukan dari klien.
  const session = meeting.source === "database" ? await getSessionState() : null;

  // Daftar orang untuk menetapkan notulis: hanya untuk pengelola (database menolaknya bagi yang lain).
  const directory = session && canManage && meeting.status !== "Dibatalkan" ? await loadMeetingDirectory((await createClient()) as unknown as DirectoryClient) : null;
  const people = directory?.ok ? labelPeople(directory.directory.people) : [];

  return (
    <>
      <MeetingDetailView meeting={meeting} canManage={canManage} openActionItems={openActionItems} />
      {session?.status === "ok" && <DatabaseMeetingControls meeting={meeting} canManage={canManage} currentUserId={session.user.id} people={people} />}
    </>
  );
}
