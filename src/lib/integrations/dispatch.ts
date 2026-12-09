import "server-only";

import { emailConfigured, sendEmail } from "@/lib/integrations/email";
import { sendWhatsAppText, whatsappConfigured } from "@/lib/integrations/whatsapp";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";

/**
 * Pengirim salinan notifikasi ke e-mail dan WhatsApp (PRD §16; migrasi 20261225000000).
 *
 * Basis data menulis notifikasi dalam aplikasi seperti biasa. Pengirim ini mengklaim notifikasi baru SATU KALI
 * (notification_outbox_claim, kunci rahasia server) lalu mengirim salinannya sesuai pilihan penerima:
 *   - e-mail bila pengiriman e-mail terpasang dan penerima tidak mematikannya;
 *   - WhatsApp bila WhatsApp Cloud API terpasang dan penerima mengisi nomor serta menyetujui.
 * Rapat Rahasia: teks netral tanpa judul/isi. Kegagalan kirim tidak diulang (notifikasi dalam aplikasi tetap ada).
 * Dijalankan setelah halaman dimuat (after) dan oleh rute terjadwal /api/notifications/dispatch.
 */

export type OutboxRow = {
  id: string;
  kind: string;
  message: string;
  meeting_id: string | null;
  action_id: string | null;
  confidential: boolean;
  email: string | null;
  email_enabled: boolean;
  whatsapp_number: string | null;
};

const SUBJECT: Record<string, string> = {
  undangan: "Undangan rapat",
  pengingat: "Pengingat rapat",
  dibatalkan: "Rapat dibatalkan",
  "notulen-review": "Notulen menunggu tinjauan",
  "notulen-revisi": "Notulen perlu revisi",
  "notulen-disetujui": "Notulen disetujui",
  "tugas-baru": "Tugas baru",
  verifikasi: "Tugas menunggu verifikasi",
  "tugas-selesai": "Tugas selesai",
  deadline: "Batas waktu tugas mendekat",
  terlambat: "Tugas terlambat",
  "tindak-lanjut-kosong": "Keputusan belum memiliki tindak lanjut",
};

const MINUTE_KINDS = new Set(["notulen-review", "notulen-revisi", "notulen-disetujui", "tindak-lanjut-kosong"]);

/** Isi pesan di luar aplikasi (murni; diuji). */
export function composeOutboxMessage(row: OutboxRow, origin: string): { subject: string; text: string; link: string } {
  const subject = SUBJECT[row.kind] ?? "Pemberitahuan YP-MMS";
  const link = row.action_id
    ? `${origin}/action-items/${row.action_id}`
    : row.meeting_id
      ? `${origin}/${MINUTE_KINDS.has(row.kind) ? "minutes" : "meetings"}/${row.meeting_id}`
      : `${origin}/notifications`;
  const body = row.confidential ? "Ada pemberitahuan baru terkait rapat Rahasia. Rinciannya hanya dapat dilihat di aplikasi." : row.message;

  return { subject: `[YP-MMS] ${subject}`, text: `${body}\n\nBuka: ${link}`, link };
}

export function dispatchEnabled() {
  return isAdminClientConfigured() && (emailConfigured() || whatsappConfigured());
}

/** Kirim notifikasi baru. Mengembalikan jumlah pesan e-mail dan WhatsApp yang berhasil dikirim. */
export async function dispatchNotifications(origin: string, limit = 50): Promise<{ claimed: number; email: number; whatsapp: number }> {
  const result = { claimed: 0, email: 0, whatsapp: 0 };

  if (!dispatchEnabled()) return result;

  const admin = createAdminClient();

  if (!admin) return result;

  const { data, error } = await admin.rpc("notification_outbox_claim", { p_limit: limit });

  if (error) {
    // Migrasi belum diterapkan atau galat lain: tidak mengirim apa pun, tidak menggagalkan halaman.
    if (error.code !== "PGRST202" && error.code !== "42883") console.error("[kirim] klaim gagal:", error.code ?? "?");

    return result;
  }

  const rows = (data ?? []) as OutboxRow[];

  result.claimed = rows.length;

  await Promise.all(
    rows.map(async (row) => {
      const { subject, text } = composeOutboxMessage(row, origin);

      if (emailConfigured() && row.email_enabled && row.email) {
        const sent = await sendEmail({ to: [row.email], subject, text });

        if (!("reason" in sent)) result.email += sent.sent;
      }

      if (whatsappConfigured() && row.whatsapp_number) {
        const sent = await sendWhatsAppText(row.whatsapp_number, `${subject.replace("[YP-MMS] ", "YP-MMS: ")}\n${text}`);

        if (sent.sent) result.whatsapp += 1;
      }
    }),
  );

  return result;
}

/**
 * Jadwalkan pengiriman setelah respons selesai (next/server `after`), tanpa memperlambat halaman atau aksi.
 * Server Component wajib memberikan `origin` (headers() tidak boleh dipanggil di dalam `after` di sana).
 */
export async function scheduleDispatch(origin?: string) {
  if (!dispatchEnabled()) return;

  const { after } = await import("next/server");
  const known = origin;

  after(async () => {
    try {
      const { appOrigin } = await import("@/lib/integrations/meeting-links");

      await dispatchNotifications(known ?? (await appOrigin()));
    } catch {
      console.error("[kirim] pengiriman latar belakang gagal");
    }
  });
}
