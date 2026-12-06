import Link from "next/link";
import { AlertTriangle, FileClock } from "lucide-react";

import { HANDOFF_STATUS_LABEL, type AccountNotice, type DraftSummary, type HandoffInboxRow, type MyHandoff } from "@/lib/work-drafts/model";

import { DraftActions, HandoffRowActions, NoticeAck } from "./pending-work-actions";

const when = (iso: string) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(iso)) + " WIB";

/** Pekerjaan belum selesai dan pemberitahuan akun yang belum dibaca. Tidak menampilkan isi draf, hanya jenis dan waktunya. */
export function PendingWork({ drafts, notices, handoffs = [], inbox = [] }: { drafts: DraftSummary[]; notices: AccountNotice[]; handoffs?: MyHandoff[]; inbox?: HandoffInboxRow[] }) {
  if (!drafts.length && !notices.length && !inbox.length) return null;

  const latest = (meetingId: string | null) => handoffs.find((h) => h.meetingId === meetingId) ?? null;

  return (
    <section aria-label="Pekerjaan belum selesai" className="mb-6 space-y-3">
      {notices.map((n) => (
        <div key={n.id} role="status" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div className="flex-1 space-y-2">
            <p>{n.message}</p>
            <p className="text-xs text-amber-800">{when(n.createdAt)}</p>
          </div>
          <NoticeAck id={n.id} />
        </div>
      ))}

      {inbox.length > 0 && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4">
          <h2 className="mb-1 text-sm font-semibold text-slate-800">Draf diserahkan kepada Anda ({inbox.length})</h2>
          <p className="mb-3 text-xs text-slate-600">Menerima menjadikan salinan itu draf milik Anda; perubahan baru berlaku bila Anda menyimpannya lewat formulir ubah rapat dengan wewenang Anda sendiri.</p>
          <ul className="divide-y divide-blue-100">
            {inbox.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <div>
                  <p className="font-medium text-slate-800">Perubahan untuk &ldquo;{h.meetingTitle}&rdquo; dari {h.fromName}</p>
                  <p className="text-xs text-slate-500">{when(h.createdAt)}{h.note ? ` · ${h.note}` : ""}</p>
                </div>
                <HandoffRowActions id={h.id} meetingId={h.meetingId} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {drafts.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800"><FileClock className="size-4" />Pekerjaan belum selesai ({drafts.length})</h2>
          <ul className="divide-y divide-slate-100">
            {drafts.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <div>
                  <p className="font-medium text-slate-800">{d.label}</p>
                  <p className="text-xs text-slate-500">Terakhir disimpan {when(d.updatedAt)}. Disimpan sampai {when(d.expiresAt)} bila tidak dilanjutkan.</p>
                  {latest(d.subjectId) && d.kind === "meeting_edit" && (
                    <p className="text-xs text-slate-600">{HANDOFF_STATUS_LABEL[latest(d.subjectId)!.status]}{latest(d.subjectId)!.decisionNote ? `: "${latest(d.subjectId)!.decisionNote}"` : ""}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {d.accessible ? (
                    <Link href={d.kind === "meeting_new" ? `/meetings/new?draft=${d.id}` : `/meetings/${d.subjectId}/edit?draft=${d.id}`} className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium btn-primary">
                      Lanjutkan
                    </Link>
                  ) : (
                    <span className="text-xs text-slate-500">Rapat tidak lagi dapat Anda buka.</span>
                  )}
                  <DraftActions id={d.id} meetingId={d.accessible ? null : d.subjectId} canHandoff={d.kind === "meeting_edit"} waitingHandoffId={latest(d.subjectId)?.status === "submitted" ? latest(d.subjectId)!.id : null} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
