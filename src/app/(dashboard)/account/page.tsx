import { redirect } from "next/navigation";

import { describeSource } from "@/lib/audit-context-core";
import { mfaPending } from "@/lib/auth/mfa";
import { getSessionState } from "@/lib/auth/session";
import { registerSession } from "@/lib/auth/sign-in";
import { createClient } from "@/lib/supabase/server";

import { NotificationChannelsForm } from "@/components/account/notification-channels-form";
import { emailConfigured } from "@/lib/integrations/email";
import { whatsappConfigured } from "@/lib/integrations/whatsapp";

import { saveNotificationChannelsAction } from "./actions";
import { AccountView } from "./account-view";
import { DevicesCard, TwoStepCard, type DeviceRow } from "./security-cards";

export const metadata = { title: "Akun Saya | YP-MMS" };

export default async function AccountPage() {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  const { user } = session;

  const supabase = await createClient();
  const own = await supabase.from("user_assignments").select("positions(name), org_nodes(name)").eq("user_id", user.id);

  if (own.error) throw new Error(`Gagal memuat penugasan: ${own.error.code ?? own.error.message}`);

  const assignments = ((own.data ?? []) as unknown as { positions: { name: string } | null; org_nodes: { name: string } | null }[]).map((a) => `${a.positions?.name ?? "Tanpa jabatan"} — ${a.org_nodes?.name ?? ""}`);

  // Saluran notifikasi (PRD §16). Tabel belum ada (migrasi belum diterapkan): bagian ini tidak ditampilkan.
  const channels = await supabase.from("notification_channels").select("email_enabled, whatsapp_number, whatsapp_consent_at").maybeSingle();
  const row = channels.data as { email_enabled: boolean; whatsapp_number: string | null; whatsapp_consent_at: string | null } | null;

  // Verifikasi 2 langkah dan daftar perangkat: hanya ditampilkan bila database sudah mendukung (migrasi diterapkan).
  const secured = (await mfaPending(supabase)) !== null;
  const factors = secured ? await supabase.auth.mfa.listFactors() : null;
  const mfaEnabled = !!factors?.data?.totp.some((f) => f.status === "verified");

  await registerSession(supabase);

  const listed = await supabase.rpc("my_devices");
  const when = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
  const devices: DeviceRow[] = ((listed.data ?? []) as { session_id: string; context: { device?: string } | null; signed_in_at: string; is_current: boolean }[]).map((d) => ({
    sessionId: d.session_id,
    label: describeSource(d.context) || "Perangkat tidak diketahui",
    device: d.context?.device ?? "unknown",
    signedInAt: `${when.format(new Date(d.signed_in_at))} WIB`,
    current: d.is_current,
  }));

  return (
    <>
      <AccountView fullName={user.fullName} email={user.email} roleLabel={user.roleLabel} assignments={assignments} />
      {(secured || !listed.error) && (
        <div className="mx-auto mt-6 max-w-3xl space-y-6">
          {secured && <TwoStepCard enabled={mfaEnabled} />}
          {!listed.error && <DevicesCard devices={devices} />}
        </div>
      )}
      {!channels.error && (
        <div className="mx-auto mt-6 max-w-3xl">
          <NotificationChannelsForm
            initial={{ email: row?.email_enabled ?? true, whatsapp: row?.whatsapp_number ? `0${row.whatsapp_number.slice(2)}` : "", consent: !!row?.whatsapp_consent_at }}
            configured={{ email: emailConfigured(), whatsapp: whatsappConfigured() }}
            onSave={saveNotificationChannelsAction}
          />
        </div>
      )}
    </>
  );
}
