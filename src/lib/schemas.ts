import { z } from "zod";

/**
 * Skema Zod pada batas server (PRD §11: validasi data di batas aplikasi). Server Action adalah endpoint publik; setiap masukan dari
 * klien dibentuk ulang lewat skema ini sebelum menyentuh basis data. Basis data tetap memeriksa ulang semuanya.
 */
export const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

export const registerAttachmentInput = z.object({
  path: z.string().min(20).max(400),
  name: z.string().min(1).max(180),
  mime: z.string().max(120),
  size: z.number().int().positive().max(100 * 1024 * 1024),
});

export const handoffSubmitInput = z.object({ draftId: uuid, note: z.string().max(300) });
export const handoffRejectInput = z.object({ id: uuid, note: z.string().max(300) });

export const tempAccessRequestInput = z.object({ meetingId: uuid, reason: z.string().trim().min(5).max(500) });
export const tempAccessDecisionInput = z.object({ id: uuid, approve: z.boolean(), hours: z.number().int().min(1).max(72) });

export const attachmentLimitsInput = z.object({
  maxMb: z.number().int().min(1).max(50),
  types: z.array(z.string().trim().toLowerCase().regex(/^\.?[a-z0-9]{1,8}$/)).min(1).max(30),
});

const templateText = z.string().max(600);
export const minuteTemplateInput = z.object({ typeId: uuid, hint: z.string().max(400), outline: templateText });

/** Hasil `safeParse` -> pesan singkat untuk pengguna; null bila valid. */
export function invalid(result: { success: boolean }): string | null {
  return result.success ? null : "Data tidak valid.";
}
