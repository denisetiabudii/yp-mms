import { notFound } from "next/navigation";

import { MinuteEditor } from "@/components/minutes/minute-editor";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { createBlankMinute, getMinute } from "@/lib/minutes";

type Props = {
  // Id notulen = id rapat. Next.js 15+: params berupa Promise.
  params: Promise<{ id: string }>;
};

export default async function MinuteDetailPage({ params }: Props) {
  const { id } = await params;
  const queries = await getMeetingQueries();
  const detail = await queries.getById(id);

  // Netral: tidak membedakan "tidak ada" dari "tidak boleh dilihat" (cegah IDOR). Penyaringan
  // dilakukan sumber data (dummy sekarang); setelah notulen dibaca dari database, RLS pada rapat
  // induknya yang menentukan.
  if (!detail) notFound();

  const { meeting } = detail;
  const minute = getMinute(id) ?? createBlankMinute(meeting);

  return <MinuteEditor meeting={meeting} initialMinute={minute} />;
}