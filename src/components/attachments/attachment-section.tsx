import { AttachmentPanel } from "@/components/attachments/attachment-panel";
import type { AttachmentKind } from "@/lib/attachments/model";
import { canAddAttachment, listAttachments, loadAttachmentLimits } from "@/lib/attachments/server";

/** Server component: memuat daftar, wewenang menambah, dan batas, lalu menampilkan panel. */
export async function AttachmentSection({ kind, targetId, title }: { kind: AttachmentKind; targetId: string; title: string }) {
  const [items, canAdd, limits] = await Promise.all([listAttachments(kind, targetId), canAddAttachment(kind, targetId), loadAttachmentLimits()]);

  return <AttachmentPanel kind={kind} targetId={targetId} title={title} items={items} canAdd={canAdd} limits={limits} />;
}
