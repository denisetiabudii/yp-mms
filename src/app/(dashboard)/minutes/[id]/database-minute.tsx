"use client";

import { useRouter } from "next/navigation";

import { amendMinuteAction, reviewMinuteAction, saveMinuteDraftAction, submitMinuteAction } from "@/app/(dashboard)/minutes/actions";
import { MinuteEditor } from "@/components/minutes/minute-editor";
import type { Meeting } from "@/lib/meeting-data/model";
import type { MinuteTemplate } from "@/lib/minute-template";
import type { Minute } from "@/lib/minutes";

/**
 * Editor notulen bersama, terikat ke database untuk rapat database. `canEdit`, `canReview`, dan `canAmend` hanya
 * petunjuk tampilan; database memeriksa ulang. Tidak dipakai Mode Demo.
 */
export function DatabaseMinute({
  meeting,
  minute,
  version,
  canEdit,
  canReview,
  canAmend,
  workflow,
  people,
  template,
}: {
  meeting: Meeting;
  minute: Minute;
  version: number;
  canEdit: boolean;
  canReview: boolean;
  canAmend: boolean;
  /** Database mendukung pengajuan, tinjauan, dan amandemen. */
  workflow: boolean;
  people: { id: string; name: string }[];
  template?: MinuteTemplate;
}) {
  const router = useRouter();
  const done = (result: { ok: true; value: number } | { ok: false; error: string }) => {
    if (!result.ok) return { ok: false as const, message: result.error };

    router.refresh(); // status, versi, dan riwayat dari server

    return { ok: true as const };
  };

  return (
    <MinuteEditor
      // Dibuat ulang bila status atau jumlah versi berubah; penyimpanan draf biasa tidak menghapus ketikan.
      key={`${meeting.id}:${minute.status}:${minute.versions.length}`}
      meeting={meeting}
      template={template}
      initialMinute={minute}
      database={{
        canEdit,
        version,
        people,
        onSave: async (content, expectedVersion) => {
          const result = await saveMinuteDraftAction(meeting.id, expectedVersion, content);

          if (!result.ok) return { ok: false, message: result.error };

          router.refresh(); // riwayat aktivitas dari server

          return { ok: true, version: result.version };
        },
        workflow: workflow
          ? {
              canReview,
              canAmend,
              onSubmit: async (content, expectedVersion) => {
                const result = await submitMinuteAction(meeting.id, expectedVersion, content);
                const outcome = done(result);

                return outcome.ok && result.ok ? { ok: true, version: result.value } : outcome;
              },
              onReview: async (decision, note, expectedVersion) => {
                const result = await reviewMinuteAction(meeting.id, expectedVersion, decision, note);
                const outcome = done(result);

                if (!outcome.ok || !result.ok) return outcome;

                return {
                  ok: true,
                  notice: result.value > 0 ? `${result.value} keputusan memerlukan tindak lanjut dan belum memilikinya. Buat tindak lanjutnya di modul Tindak Lanjut.` : undefined,
                };
              },
              onAmend: async (reason, expectedVersion) => done(await amendMinuteAction(meeting.id, expectedVersion, reason)),
            }
          : undefined,
      }}
    />
  );
}
