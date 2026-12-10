import Link from "next/link";
import { requireWorkflow } from "@/lib/auth/guards";
import { notFound } from "next/navigation";
import { Lock } from "lucide-react";

import { DIRECTORY_FAILURE_MESSAGE, loadMeetingDirectory, type DirectoryClient } from "@/lib/meeting-data/directory";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { meetingLock } from "@/lib/meetings";
import { UUID_PATTERN } from "@/lib/org-validation";
import { createClient } from "@/lib/supabase/server";
import { listMyDrafts, loadMyDraft } from "@/lib/work-drafts/server";

import { NewMeetingForm } from "../../new/new-meeting-form";
import { ProductionMeetingForm } from "../../new/production-meeting-form";
import { AccessWatcher } from "@/components/auth/access-watcher";

export const metadata = { title: "Ubah Rapat | YP-MMS" };

type Props = {
  // Next.js 15+: params berupa Promise.
  params: Promise<{ id: string }>;
  searchParams: Promise<{ draft?: string | string[] }>;
};

function Blocked({ id, title, text }: { id: string; title: string; text: string }) {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
        <Lock className="size-7" />
      </div>
      <h1 className="text-xl font-bold text-slate-800">{title}</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">{text}</p>
      <Link
        href={`/meetings/${id}`}
        className="mt-6 inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-medium transition btn-neutral"
      >
        Kembali ke detail rapat
      </Link>
    </div>
  );
}

export default async function EditMeetingPage({ params, searchParams }: Props) {
  await requireWorkflow();
  const { id } = await params;
  const { draft: draftParam } = await searchParams;
  const queries = await getMeetingQueries();
  const detail = await queries.getById(id);

  // Netral: tidak membedakan "tidak ada" dari "tidak boleh dilihat".
  if (!detail) notFound();

  const { meeting, canManage } = detail;

  // canManage hanya petunjuk tampilan; perubahan data tetap diotorisasi ulang di server saat disimpan.
  if (!canManage) {
    return (
      <Blocked
        id={id}
        title="Anda tidak berwenang"
        text={meeting.source === "database" ? "Hanya pengelola rapat pada cakupannya yang dapat mengubah rapat ini." : "Hanya pimpinan rapat, notulis, atau Direktur/Mudir unit yang dapat mengubah rapat ini."}
      />
    );
  }

  const lock = meetingLock(meeting);

  if (lock) return <Blocked id={id} title="Rapat tidak dapat diubah" text={lock} />;

  // Rapat dari database: formulir produksi yang benar-benar menyimpan (ID unit dan orang dari database).
  if (meeting.source === "database") {
    if (meeting.status !== "Dijadwalkan") return <Blocked id={id} title="Rapat tidak dapat diubah" text="Hanya rapat yang masih dijadwalkan yang dapat diubah." />;

    const result = await loadMeetingDirectory((await createClient()) as unknown as DirectoryClient);

    if (!result.ok) return <Blocked id={id} title="Formulir tidak dapat dimuat" text={DIRECTORY_FAILURE_MESSAGE[result.reason]} />;

    // key tanpa versi: menyimpan menaikkan versi, dan membuat ulang formulir akan menghapus konfirmasi berhasil.
    // Draf perubahan rapat ini yang masih aktif dipulihkan otomatis (satu draf per rapat); ?draft= hanya menegaskannya.
    const existingId = (await listMyDrafts()).find((d) => d.kind === "meeting_edit" && d.subjectId === meeting.id)?.id;
    const wanted = typeof draftParam === "string" && UUID_PATTERN.test(draftParam) ? draftParam : existingId;
    const requested = wanted ? await loadMyDraft(wanted) : null;
    const draft = requested && requested.summary.kind === "meeting_edit" && requested.summary.subjectId === meeting.id ? { id: requested.summary.id, version: requested.summary.version, payload: requested.payload } : undefined;

    return (
      <>
        <AccessWatcher target={{ kind: "meeting", id: meeting.id }} />
        <ProductionMeetingForm key={meeting.id} initialDate="" meeting={meeting} directory={result.directory} draft={draft} />
      </>
    );
  }

  // key: formulir dibuat ulang bila membuka rapat lain.
  return <NewMeetingForm key={meeting.id} initialDate="" meeting={meeting} />;
}
