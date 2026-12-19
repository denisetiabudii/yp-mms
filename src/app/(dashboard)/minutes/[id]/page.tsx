import Link from "@/components/plain-link";
import { notFound } from "next/navigation";

import { accountLabel } from "@/lib/account-label";

import { requireWorkflow } from "@/lib/auth/guards";
import { AttachmentSection } from "@/components/attachments/attachment-section";
import { MinuteEditor } from "@/components/minutes/minute-editor";
import { WorkflowSource } from "@/components/auth/workflow-source";
import { loadSelectablePeople } from "@/lib/action-data/server";
import { getSessionState } from "@/lib/auth/session";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { loadMinute } from "@/lib/minute-data/server";
import { loadLockInfo } from "@/lib/meeting-data/lock";
import { createBlankMinute, getMinute } from "@/lib/minutes";
import { applyOutline, parseTemplate } from "@/lib/minute-template";
import { createClient } from "@/lib/supabase/server";

import { DatabaseMinute } from "./database-minute";
import { AiConclusionAssist } from "@/components/minutes/ai-conclusion-assist";
import { aiConfigured } from "@/lib/integrations/ai";

export const metadata = { title: "Notulen | YP-MMS" };

type Props = {
  // Id notulen = id rapat. Next.js 15+: params berupa Promise.
  params: Promise<{ id: string }>;
};

export default async function MinuteDetailPage({ params }: Props) {
  await requireWorkflow();
  const { id } = await params;
  const queries = await getMeetingQueries();
  const detail = await queries.getById(id);

  // Netral: tidak membedakan "tidak ada" dari "tidak boleh dilihat" (cegah IDOR). Penyaringan
  // dilakukan sumber data (dummy sekarang); setelah notulen dibaca dari database, RLS pada rapat
  // induknya yang menentukan.
  if (!detail) notFound();

  const { meeting } = detail;

  // Rapat database: notulen dibaca dan disimpan di database; tidak pernah memakai editor prototipe yang tidak menyimpan.
  if (meeting.source === "database") {
    const session = await getSessionState();
    // Rapat Rahasia: tanpa penjelasan, notulen yang disembunyikan database terlihat seperti belum dibuat.
    if (session.status === "ok" && meeting.classification === "Rahasia") {
      const { data: allowed } = await (await createClient()).rpc("can_view_minute", { p_meeting: meeting.id });

      if (allowed === false) {
        return (
          <div role="status" className="mx-auto max-w-md space-y-2 rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
            <p>Notulen rapat Rahasia hanya dapat dibaca oleh peserta yang tercatat hadir dan sudah divalidasi, pimpinan rapat, CEO, atau yang diberi akses.</p>
            {meeting.notetakerId === session.user.id && <p>Anda notulis rapat ini. Isi kehadiran Anda di detail rapat, lalu minta penanggung jawab rapat memvalidasinya.</p>}
            <Link href={`/meetings/${meeting.id}`} className="font-medium underline">Kembali ke detail rapat</Link>
          </div>
        );
      }
    }

    // Tiga pembacaan ini tidak saling bergantung: satu putaran jaringan, bukan tiga berurutan.
    const [loaded, selectable, typeRow] = session.status === "ok"
      ? await Promise.all([loadMinute(meeting), loadSelectablePeople(), createClient().then((c) => c.from("meeting_types").select("minute_template").eq("code", meeting.typeId).maybeSingle())])
      : [null, null, null];

    if (session.status !== "ok" || !loaded) {
      return (
        <p role="status" className="mx-auto max-w-md rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
          Penyimpanan notulen belum diaktifkan di lingkungan ini.
        </p>
      );
    }

    // Database yang menentukan penulis (notulis yang ditunjuk; pada rapat Umum juga notulis lain yang hadir). Bila fungsinya belum
    // ada di database, berlaku aturan lama: hanya notulis yang ditunjuk.
    const { data: mayWrite } = await (await createClient()).rpc("can_write_minute", { p_meeting: meeting.id });
    const writer = typeof mayWrite === "boolean" ? mayWrite : meeting.notetakerId === session.user.id;
    // Rapat terkunci (20270228000000): notulen tidak dapat diubah, ditinjau, atau diamandemen oleh siapa pun.
    const frozen = (await loadLockInfo(await createClient() as never, meeting.id))?.locked === true;
    const canEdit = writer && meeting.status !== "Dibatalkan" && !frozen;
    const isLeader = meeting.leaderId === session.user.id;
    // Penanggung jawab keputusan: peserta rapat saja (sama dengan siapa yang ikut memutuskan). Orang lain diundang sebagai peserta dulu.
    // Pemilik yang sudah tercatat tetapi bukan peserta tetap tampil (diberi tanda) supaya tidak hilang diam-diam; boleh diganti.
    const everyone = new Map((selectable ?? []).map((p) => [p.id, accountLabel(p.full_name, p.position_label)]));
    const owned: string[] = loaded.minute.content.decisions.map((d) => d.ownerId ?? "");
    // Pengguna yang sedang mengisi tidak boleh menunjuk dirinya sendiri. Bila ia sudah tercatat sebagai pemilik (data lama), ia tetap tampil
    // dengan tanda "Anda" supaya terlihat dan bisa diganti.
    const attendees = (meeting.participantIds ?? []).flatMap((userId, i) => {
      if (userId === session.user.id && !owned.includes(userId)) return [];

      const p = meeting.participants[i];
      const label = everyone.get(userId) ?? accountLabel(p?.name ?? "", p?.position ?? "");

      return [{ id: userId, name: p?.name ?? "", label: userId === session.user.id ? `${label} (Anda, sebaiknya diganti)` : label }];
    }).sort((a, b) => a.name.localeCompare(b.name, "id"));
    const attending = new Set(attendees.map((p) => p.id));
    const outsiders = [...new Set(owned.filter((id) => id !== "" && !attending.has(id)))]
      .map((id) => ({ id, name: everyone.get(id) ?? "Akun tidak tersedia", label: `${everyone.get(id) ?? "Akun tidak tersedia"} (bukan peserta rapat ini)` }));
    const people = [...attendees, ...outsiders];

    // Template per jenis rapat (FR-019): kerangka awal hanya untuk notulen yang belum pernah disimpan.
    const template = parseTemplate(typeRow?.data?.minute_template);

    return (
      <WorkflowSource>
        <DatabaseMinute
          meeting={meeting}
          template={template}
          // Kerangka template hanya untuk yang akan mengisi; di mode baca ia terlihat seperti isi notulen.
          minute={canEdit ? applyOutline(loaded.minute, template) : loaded.minute}
          version={loaded.version}
          canEdit={canEdit}
          locked={frozen}
          canReview={isLeader && loaded.minute.status === "Menunggu Tinjauan" && !frozen}
          canAmend={(isLeader || writer) && loaded.minute.status === "Disetujui" && !frozen}
          workflow={loaded.workflow}
          people={people}
          below={
            <>
              {/* Asisten AI (FR-020): hanya bila diaktifkan, hanya notulis, tidak untuk rapat Rahasia. */}
              {canEdit && aiConfigured() && meeting.classification !== "Rahasia" && <AiConclusionAssist meetingId={meeting.id} />}
              <AttachmentSection kind="meeting" targetId={meeting.id} title="Lampiran" />
            </>
          }
        />
      </WorkflowSource>
    );
  }

  const minute = getMinute(id) ?? createBlankMinute(meeting);

  return <MinuteEditor meeting={meeting} initialMinute={minute} />;
}