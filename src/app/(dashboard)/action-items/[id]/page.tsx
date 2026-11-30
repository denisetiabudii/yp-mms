import { notFound, redirect } from "next/navigation";

import { ActionDetail } from "@/components/actions/action-detail";
import { getAction } from "@/lib/actions";
import { getSessionState } from "@/lib/auth/session";
import { prototypeCanViewAction } from "@/lib/prototype-access";

type Props = {
  // Next.js 15+: params berupa Promise.
  params: Promise<{ id: string }>;
};

export default async function ActionItemDetailPage({ params }: Props) {
  const { id } = await params;
  const item = getAction(id);
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  const viewer = { id: session.user.id, name: session.user.fullName, role: session.user.role };
  // Netral (cegah IDOR). Tugas dari rapat yang tidak boleh dilihat ikut disembunyikan. Penyaringan
  // data dummy; setelah tugas dibaca dari database, RLS yang menentukan.
  if (!item || !prototypeCanViewAction(item, viewer)) notFound();

  return <ActionDetail initialItem={item} />;
}