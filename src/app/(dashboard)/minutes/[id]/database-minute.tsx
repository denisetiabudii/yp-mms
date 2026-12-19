"use client";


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
  locked = false,
  canReview,
  canAmend,
  workflow,
  people,
  template,
  below,
}: {
  meeting: Meeting;
  minute: Minute;
  version: number;
  canEdit: boolean;
  /** Rapat terkunci: tidak ada yang dapat mengubah notulen. */
  locked?: boolean;
  canReview: boolean;
  canAmend: boolean;
  /** Database mendukung pengajuan, tinjauan, dan amandemen. */
  workflow: boolean;
  people: { id: string; name: string; label?: string; group?: string }[];
  template?: MinuteTemplate;
  below?: React.ReactNode;
}) {
  const done = (result: { ok: true; value: number } | { ok: false; error: string }) => {
    if (!result.ok) return { ok: false as const, message: result.error };

    // Status, versi, dan riwayat sudah dikirim server bersama jawaban aksi (revalidatePath).

    return { ok: true as const };
  };

  return (
    <MinuteEditor
      // Dibuat ulang bila status atau jumlah versi berubah; penyimpanan draf biasa tidak menghapus ketikan.
      key={`${meeting.id}:${minute.status}:${minute.versions.length}`}
      meeting={meeting}
      template={template}
      below={below}
      initialMinute={minute}
      database={{
        canEdit,
        locked,
        version,
        people,
        onSave: async (content, expectedVersion) => {
          const result = await saveMinuteDraftAction(meeting.id, expectedVersion, content);

          if (!result.ok) return { ok: false, message: result.error };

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
