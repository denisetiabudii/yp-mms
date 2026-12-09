import { appOrigin } from "@/lib/integrations/meeting-links";
import { dispatchNotifications } from "@/lib/integrations/dispatch";

/**
 * Rute terjadwal pengirim notifikasi (mis. Vercel Cron atau penjadwal lain setiap 5 menit). Dilindungi CRON_SECRET:
 * pemanggil wajib mengirim header "Authorization: Bearer <CRON_SECRET>" (Vercel Cron mengirimnya otomatis).
 * Tanpa CRON_SECRET terpasang, rute ini selalu menolak.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;

  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Tidak berwenang.", { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const result = await dispatchNotifications(await appOrigin(), 200);

  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
