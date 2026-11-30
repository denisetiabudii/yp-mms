import { notFound } from "next/navigation";

import { ACTION_ITEMS, isOpen } from "@/lib/actions";
import { getMeetingQueries } from "@/lib/meeting-data/server";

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

  return <MeetingDetailView meeting={meeting} canManage={canManage} openActionItems={openActionItems} />;
}
