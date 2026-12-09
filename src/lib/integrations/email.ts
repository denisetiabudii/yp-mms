import "server-only";

/**
 * E-mail (PRD §16 notifikasi e-mail, opsional). Notifikasi dalam aplikasi tetap saluran utama; e-mail adalah tambahan.
 * Aktif hanya bila variabel lingkungan server diisi:
 *   EMAIL_PROVIDER=resend, RESEND_API_KEY=<kunci>, EMAIL_FROM="YP-MMS <noreply@domain-klien>"
 * Tanpa itu, pengiriman dilewati dengan diam (tidak ada galat, tidak ada data dikirim). Kunci tidak pernah ada di kode atau
 * di peramban. Penyedia lain (mis. SMTP klien) dapat ditambahkan sebagai cabang baru di sendEmail tanpa mengubah pemanggil.
 */

export function emailConfigured() {
  return process.env.EMAIL_PROVIDER === "resend" && !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM;
}

export type EmailMessage = { to: string[]; subject: string; text: string };
export type EmailResult = { sent: number } | { sent: 0; reason: "not_configured" | "invalid" | "failed" };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  if (!emailConfigured()) return { sent: 0, reason: "not_configured" };

  const to = [...new Set(message.to.map((x) => x.trim().toLowerCase()))].filter((x) => EMAIL.test(x)).slice(0, 100);

  if (to.length === 0 || !message.subject.trim() || message.subject.length > 200 || message.text.length > 20_000) return { sent: 0, reason: "invalid" };

  try {
    // Satu permintaan per penerima: alamat penerima lain tidak terlihat.
    const results = await Promise.all(
      to.map((address) =>
        fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [address], subject: message.subject, text: message.text }),
          signal: AbortSignal.timeout(10_000),
        }).then((r) => r.ok, () => false),
      ),
    );
    const sent = results.filter(Boolean).length;

    if (sent < to.length) console.error("[email] sebagian gagal:", to.length - sent);
    return sent > 0 ? { sent } : { sent: 0, reason: "failed" };
  } catch {
    console.error("[email] gagal terhubung");
    return { sent: 0, reason: "failed" };
  }
}
