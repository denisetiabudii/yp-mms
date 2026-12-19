import { notFound, redirect } from "next/navigation";

import { requireWorkflow } from "@/lib/auth/guards";
import { AttachmentSection } from "@/components/attachments/attachment-section";
import { DatabaseActionDetail } from "@/app/(dashboard)/action-items/database-action-views";
import { ActionDetail } from "@/components/actions/action-detail";
import { WorkflowSource } from "@/components/auth/workflow-source";
import { loadActionRows } from "@/lib/action-data/server";
import { actionRoles } from "@/lib/action-roles";
import { getAction } from "@/lib/actions";
import { getSessionState } from "@/lib/auth/session";
import { UUID_PATTERN } from "@/lib/org-validation";
import { prototypeCanViewAction } from "@/lib/prototype-access";
import { createClient } from "@/lib/supabase/server";
import { loadWorkflowData } from "@/lib/workflow-data/server";

export const metadata = { title: "Detail Tindak Lanjut | YP-MMS" };

type Props = {
  // Next.js 15+: params berupa Promise.
  params: Promise<{ id: string }>;
};

export default async function ActionItemDetailPage({ params }: Props) {
  await requireWorkflow();
  const { id } = await params;
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  const data = await loadWorkflowData();

  if (data) {
    // Netral (cegah IDOR): tidak ada dan tidak boleh dilihat sama; RLS menentukan barisnya.
    const item = UUID_PATTERN.test(id) ? data.value.actions.find((a) => a.id === id) : undefined;
    const row = item ? (await loadActionRows())?.find((r) => r.id === id) : undefined;

    if (!item || !row) notFound();

    const uid = session.user.id;
    const manage = (await (await createClient()).rpc("can_manage_action", { p_action: id })).data === true;

    return (
      <WorkflowSource>
        <DatabaseActionDetail
          item={item}
          rights={{
            isPic: row.pic_id === uid,
            canUpdate: row.pic_id === uid || manage,
            canVerify: row.verifier_id === uid && row.pic_id !== uid,
            canManage: manage,
            // Peran untuk kotak "Peran Anda": pengelola = berhak mengelola tetapi bukan verifikator (verifikator sudah disebut sendiri).
            roles: actionRoles({ isPic: row.pic_id === uid, isVerifier: row.verifier_id === uid, isManager: manage && row.verifier_id !== uid, isSupporter: (row.action_supporters ?? []).some((s) => s.user_id === uid), isCreator: row.created_by === uid }),
          }}
        />
        {/* Sejajar dengan kolom isi; ruang kanan untuk panel samping tetap (lihat SideRail). */}
        <div className="mt-6 xl:pr-[364px]">
          <AttachmentSection kind="action" targetId={item.id} title="Bukti penyelesaian (berkas)" />
        </div>
      </WorkflowSource>
    );
  }

  // Modul database belum diterapkan: tampilan prototipe yang ada tidak berubah.
  const item = getAction(id);
  const viewer = { id: session.user.id, name: session.user.fullName, role: session.user.role };

  if (!item || !prototypeCanViewAction(item, viewer)) notFound();

  return <ActionDetail initialItem={item} />;
}
