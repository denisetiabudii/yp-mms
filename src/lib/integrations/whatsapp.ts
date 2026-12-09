import "server-only";

/**
 * WhatsApp (PRD §16, opsional).
 *  1. Tanpa kredensial: tautan "click to chat" (https://wa.me/?text=...) yang dibuka pengguna sendiri — lihat whatsappShareUrl
 *     di whatsapp-link.ts.
 *  2. Opsional, aktif hanya bila variabel lingkungan server diisi: WhatsApp Business Cloud API (Meta) untuk mengirim pesan templat.
 *     WHATSAPP_TOKEN dan WHATSAPP_PHONE_NUMBER_ID tidak pernah dikirim ke peramban dan tidak ada di kode.
 * Pesan tidak memuat judul rapat Rahasia (pemanggil wajib memakai teks netral).
 */

export function whatsappConfigured() {
  return !!process.env.WHATSAPP_TOKEN && !!process.env.WHATSAPP_PHONE_NUMBER_ID;
}

export type SendResult = { sent: true } | { sent: false; reason: "not_configured" | "invalid" | "failed" };

/** Kirim pesan teks ke nomor E.164 tanpa "+" (mis. 6281234567890). Nomor dan teks divalidasi; kegagalan tidak dilempar. */
export async function sendWhatsAppText(to: string, text: string): Promise<SendResult> {
  if (!whatsappConfigured()) return { sent: false, reason: "not_configured" };
  if (!/^\d{8,15}$/.test(to) || !text.trim() || text.length > 1000) return { sent: false, reason: "invalid" };

  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID!)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: text } }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) console.error("[whatsapp] gagal mengirim:", res.status);
    return res.ok ? { sent: true } : { sent: false, reason: "failed" };
  } catch {
    console.error("[whatsapp] gagal terhubung");
    return { sent: false, reason: "failed" };
  }
}
