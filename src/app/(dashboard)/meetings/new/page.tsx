import { redirect } from "next/navigation";

import { requireWorkflow } from "@/lib/auth/guards";
import { getFeatureAccess } from "@/lib/auth/workflow-access";
import { loadMeetingDirectory, DIRECTORY_FAILURE_MESSAGE, type DirectoryClient } from "@/lib/meeting-data/directory";
import { detectMeetingModule, type ProbeClient } from "@/lib/meeting-data/availability";
import { createClient } from "@/lib/supabase/server";

import { listMyDrafts, loadMyDraft } from "@/lib/work-drafts/server";
import { wibDateTime } from "@/lib/meeting-data/database";
import { loadMeetingRequests } from "@/lib/meeting-requests";
import { UUID_PATTERN } from "@/lib/org-validation";

import { MODULE_UNAVAILABLE_PATH } from "@/lib/meeting-data/server";
import { ResumeChoice } from "./resume-choice";
import { ProductionMeetingForm } from "./production-meeting-form";

export const metadata = { title: "Buat Rapat | YP-MMS" };

type Props = {
  // Next.js 15+: searchParams berupa Promise.
  searchParams: Promise<{ date?: string | string[]; draft?: string | string[]; created?: string | string[]; pengajuan?: string | string[] }>;
};

/** Hanya terima tanggal nyata berformat YYYY-MM-DD (mis. dari kalender); selain itu diabaikan. */
function validDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";

  const parsed = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : "";
}

import { MeetingCreated } from "./meeting-created";

export default async function NewMeetingPage({ searchParams }: Props) {
  await requireWorkflow();
  const { date, draft: draftParam, created, pengajuan } = await searchParams;
  const initialDate = validDate(date);
  // Role tanpa kewenangan membuat rapat tidak mendapat halaman ini (database tetap memeriksa ulang saat menyimpan).
  if (!(await getFeatureAccess()).createMeeting) redirect("/meetings?info=tanpa-buat-rapat");

  // Rapat baru saja dibuat: konfirmasi ditampilkan dari URL (tetap ada setelah render ulang server).
  if (typeof created === "string" && UUID_PATTERN.test(created)) return <MeetingCreated id={created} />;

  const supabase = await createClient();

  // Modul rapat database belum diterapkan: dinyatakan terang-terangan, tidak pernah memakai formulir prototipe.
  if ((await detectMeetingModule(supabase as unknown as ProbeClient)) === "not_enabled") redirect(MODULE_UNAVAILABLE_PATH);

  const result = await loadMeetingDirectory(supabase as unknown as DirectoryClient);

  if (!result.ok) {
    return (
      <p role="alert" className="mx-auto max-w-3xl rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {DIRECTORY_FAILURE_MESSAGE[result.reason]}
      </p>
    );
  }

  // Menjadwalkan pengajuan rapat lintas unit: hanya untuk pengajuan yang masih menunggu dan pengguna yang dapat membuat rapat grup.
  const group = result.directory.group;

  if (typeof pengajuan === "string" && UUID_PATTERN.test(pengajuan) && group) {
    const found = (await loadMeetingRequests())?.requests.find((r) => r.id === pengajuan && r.status === "diajukan");

    if (found) {
      const at = found.preferredAt ? wibDateTime(found.preferredAt) : null;

      return (
        <ProductionMeetingForm
          key={found.id}
          directory={result.directory}
          initialDate={at?.date ?? initialDate}
          request={{ id: found.id, title: found.title, purpose: `${found.purpose}\n\nDiajukan oleh ${found.nodeName} (${found.requesterName}) bersama ${found.unitNames}.`.slice(0, 2000), groupId: group.id, requesterId: found.requestedBy, unitIds: [found.orgNodeId, ...found.unitIds], date: at?.date ?? initialDate, start: at?.time.slice(0, 5) ?? "09:00" }}
        />
      );
    }
  }

  // Pekerjaan belum selesai: dilanjutkan bila diminta (?draft=), atau pengguna memilih lanjut/mulai baru agar draf lama tidak tertimpa diam-diam.
  const requested = typeof draftParam === "string" && UUID_PATTERN.test(draftParam) ? await loadMyDraft(draftParam) : null;

  if (requested && requested.summary.kind === "meeting_new") {
    return <ProductionMeetingForm key={requested.summary.id} directory={result.directory} initialDate={initialDate} draft={{ id: requested.summary.id, version: requested.summary.version, payload: requested.payload }} />;
  }

  const existing = (await listMyDrafts()).find((d) => d.kind === "meeting_new");

  if (existing) return <ResumeChoice id={existing.id} updatedAt={existing.updatedAt} />;

  return <ProductionMeetingForm key={initialDate} directory={result.directory} initialDate={initialDate} />;
}
