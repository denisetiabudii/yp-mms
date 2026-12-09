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
/** Tim/komite (PRD §6; migrasi 20261224000000). */
export const teamInput = z.object({ id: uuid.nullable(), name: z.string().trim().min(3).max(100), description: z.string().max(300), isActive: z.boolean() });
export const teamMembersInput = z.object({ teamId: uuid, userIds: z.array(uuid).max(200) });

/** Tindak lanjut (migrasi 20261202000000). Bentuk saja; identitas dan hak ditegakkan database. */
const actionText = z.string().max(4000);
const decisionId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const actionTarget = { actionId: uuid, version: z.number().int().min(1) };

export const actionCreateInput = z.object({
  requestId: uuid,
  title: actionText,
  meetingId: uuid.nullable(),
  decisionId: decisionId.nullable(),
  picId: uuid,
  supporterIds: z.array(uuid).max(50),
  expectedResult: actionText,
  verifierId: uuid,
  priority: z.enum(["Rendah", "Normal", "Tinggi", "Mendesak"]),
});
export const actionProgressInput = z.object({ ...actionTarget, done: z.boolean(), progress: z.number().finite(), note: actionText, obstacle: actionText, evidence: actionText });
export const actionVerifyInput = z.object({ ...actionTarget, decision: z.enum(["ok", "rework"]), note: actionText });
export const actionReassignInput = z.object({ ...actionTarget, picId: uuid.optional(), deadline: z.object({ date: z.string(), time: z.string() }).optional(), reason: actionText });
export const actionCancelInput = z.object({ ...actionTarget, reason: actionText });
export const actionNoteInput = z.object({ meetingId: uuid, decisionId: decisionId.nullable(), text: actionText });

export function invalid(result: { success: boolean }): string | null {
  return result.success ? null : "Data tidak valid.";
}
