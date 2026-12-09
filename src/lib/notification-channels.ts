import { z } from "zod";

/**
 * Saluran notifikasi milik pengguna (PRD §16; migrasi 20261225000000). Aturan normalisasi sama dengan fungsi basis data
 * set_my_notification_channels: 08xx / 8xx / +628xx menjadi 628xx; 10–15 digit diawali 62.
 */
export function normalizeWhatsApp(value: string): string {
  let digits = value.replace(/[^0-9]/g, "");

  if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith("8")) digits = `62${digits}`;

  return digits;
}

export const WHATSAPP_PATTERN = /^62[0-9]{8,13}$/;

export const notificationChannelsSchema = z
  .object({
    email: z.boolean(),
    whatsapp: z.string().max(25, "Nomor terlalu panjang."),
    consent: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const digits = normalizeWhatsApp(v.whatsapp);

    if (digits && !WHATSAPP_PATTERN.test(digits)) ctx.addIssue({ code: "custom", path: ["whatsapp"], message: "Nomor WhatsApp tidak valid. Contoh: 0812xxxxxxx atau +62812xxxxxxx." });
    if (v.consent && !digits) ctx.addIssue({ code: "custom", path: ["whatsapp"], message: "Isi nomor WhatsApp untuk menerima pemberitahuan lewat WhatsApp." });
  });

export type NotificationChannels = z.infer<typeof notificationChannelsSchema>;
