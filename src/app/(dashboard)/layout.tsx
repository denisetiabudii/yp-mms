import { cookies } from "next/headers";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";

import { AccountBlocked } from "@/components/auth/account-blocked";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { ProductionHeader } from "@/components/layout/production-header";
import { MobileNav } from "@/components/layout/mobile-nav";
import { ResponsiveTables } from "@/components/layout/responsive-tables";
import { ModuleScope } from "@/components/layout/module-scope";
import { ToastProvider } from "@/components/feedback/toast-provider";
import { AccountNoticeListener } from "@/components/work/account-notice-listener";
import { AccessRequestAlert } from "@/components/work/access-request-alert";
import { NotificationLive } from "@/components/work/notification-live";
import { createClient } from "@/lib/supabase/server";
import { ViewerProvider } from "@/components/auth/viewer-provider";
import type { AppRole } from "@/lib/auth/roles";
import { getSessionState } from "@/lib/auth/session";
import { getFeatureAccess } from "@/lib/auth/workflow-access";
import { mfaPending, needsTwoStepReminder } from "@/lib/auth/mfa";
import { TwoStepReminder } from "@/components/auth/two-step-reminder";
import { loadInitialSetup } from "@/lib/initial-setup";
import { dispatchEnabled, scheduleDispatch } from "@/lib/integrations/dispatch";
import { appOrigin } from "@/lib/integrations/meeting-links";
import { ProductionPermissionsProvider } from "@/components/auth/data-source";
import { unreadCount } from "@/lib/notification-data/model";
import { loadNotificationFeed } from "@/lib/notification-data/server";
import { RedirectNotice } from "@/components/feedback/redirect-notice";
import { AccessWatcher } from "@/components/auth/access-watcher";
import { HelpPanel } from "@/components/help/help-panel";
import { helpAssistantConfigured } from "@/lib/help/ask";
import { guideFor } from "@/lib/help/guide";

/** Angka lonceng dari database. Modul belum ada atau gagal dibaca: tanpa angka (halaman lain tetap berjalan). */
async function countUnread(userId: string) {
  try {
    const feed = await loadNotificationFeed(userId);

    return feed ? unreadCount(feed) : 0;
  } catch (error) {
    console.error("[notifikasi] gagal menghitung:", error instanceof Error ? error.message : "?");

    return 0;
  }
}

/**
 * Header dengan angka notifikasi. Angka dihitung dari data basis data dan memerlukan beberapa kueri, jadi header diberi batas
 * Suspense: isi halaman tidak menunggu angka itu (tampil bersamaan; angka menyusul tanpa menggeser tata letak).
 */
async function HeaderWithUnread({ user, role, workflowHidden, granted }: { user: { id: string; fullName: string; roleLabel: string }; role: AppRole; workflowHidden: boolean; granted: readonly string[] }) {
  return <ProductionHeader user={{ name: user.fullName, role: user.roleLabel }} role={role} unreadCount={await countUnread(user.id)} workflowHidden={workflowHidden} granted={granted} />;
}

/** Jumlah permintaan akses sementara yang menunggu (hanya dibaca untuk Super Admin; basis data mengembalikan 0 untuk lainnya). */
async function AccessRequestWatcher({ userId }: { userId: string }) {
  let pending = 0;

  try {
    const { data } = await (await createClient()).rpc("temp_access_pending");

    pending = typeof data === "number" ? data : 0;
  } catch {
    pending = 0;
  }

  return <AccessRequestAlert pending={pending} userId={userId} />;
}

/** Pengingat memasang verifikasi 2 langkah bagi CEO dan Super Admin yang belum memasangnya. Gagal membaca = tanpa spanduk (halaman tetap berjalan). */
async function TwoStepWatcher({ role, userId }: { role: AppRole; userId: string }) {
  let remind = false;

  try {
    const supabase = await createClient();
    const featureActive = (await mfaPending(supabase)) !== null;

    if (needsTwoStepReminder({ role, featureActive, hasVerifiedFactor: false })) {
      const factors = await supabase.auth.mfa.listFactors();

      remind = needsTwoStepReminder({ role, featureActive, hasVerifiedFactor: !!factors.data?.totp.some((f) => f.status === "verified") });
    }
  } catch {
    remind = false;
  }

  return remind ? <TwoStepReminder userId={userId} /> : null;
}

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  // Lapisan kedua setelah proxy.ts: verifikasi sesi + status akun di server.
  const session = await getSessionState();

  if (session.status === "anonymous") redirect("/login");
  // Akun undangan yang baru mengklik tautan harus membuat kata sandi dulu.
  if (session.status === "needs-password") redirect("/reset-password?flow=invite");
  if (session.status === "blocked") return <AccountBlocked reason={session.reason} />;

  const { user } = session;

  // Database baru: Super Admin wajib mengangkat CEO pertama sebelum memakai halaman lain.
  if (user.role === "super_admin" && (await loadInitialSetup()).required) redirect("/pemasangan-awal");

  const access = await getFeatureAccess();
  // Pilihan menu lebar/ciut yang terakhir dipakai (cookie ditulis komponen sidebar).
  const sidebarOpen = (await cookies()).get("sidebar_state")?.value !== "false";
  // Notifikasi terjadwal (pengingat, tenggat) dibuat penjadwal basis data; salinannya dikirim setelah halaman dimuat.
  if (dispatchEnabled()) await scheduleDispatch(await appOrigin());
  // Penugasan khusus Auditor (PRD §13) membuka menu Audit Log tanpa mengubah role.
  const granted = [...(access.auditor ? ["/audit-log"] : []), ...(access.unitApprover ? ["/persetujuan-admin"] : [])];

  return (
    <ToastProvider>
    <ViewerProvider viewer={{ id: user.id, name: user.fullName, role: user.role }}>
    <AccessWatcher userId={user.id} auditor={access.auditor} canBeAuditor={user.role !== "super_admin"} home={user.role === "super_admin" ? "/shared-meetings" : "/dashboard"} />
    <Suspense fallback={null}><RedirectNotice /></Suspense>
    <AccountNoticeListener userId={user.id} />
    {user.role !== "super_admin" && <NotificationLive userId={user.id} />}
    {user.role === "super_admin" && (
      <Suspense fallback={null}>
        <AccessRequestWatcher userId={user.id} />
      </Suspense>
    )}
    <SidebarProvider defaultOpen={sidebarOpen} className="flex min-h-svh flex-col">
      {/* NAVBAR: berada di bagian paling atas */}
      <Suspense fallback={<ProductionHeader user={{ name: user.fullName, role: user.roleLabel }} role={user.role} unreadCount={0} workflowHidden={!access.workflow} granted={granted} />}>
        <HeaderWithUnread user={user} role={user.role} workflowHidden={!access.workflow} granted={granted} />
      </Suspense>

      {/* DASHBOARD BODY: sidebar dan konten */}
      <div className="flex min-h-0 flex-1">
        <AppSidebar role={user.role} workflowHidden={!access.workflow} granted={granted} />

        <SidebarInset className="min-h-0 min-w-0">
          {/*
            pt-[5.5rem] = ruang untuk header fixed (h-16) + jarak konten; pb-28 di ponsel = ruang untuk navigasi bawah.
            Halaman TIDAK perlu lagi memberi pt-20.
          */}
          <main className="min-w-0 flex-1 overflow-auto p-6 pt-[5.5rem] pb-28 lg:pb-6">
            {/* Lebar isi dibatasi supaya baris tidak memanjang di layar sangat lebar. */}
            <div className="mx-auto w-full max-w-[96rem]">
              <Suspense fallback={null}><TwoStepWatcher role={user.role} userId={user.id} /></Suspense>
              <ProductionPermissionsProvider createMeeting={access.createMeeting}>
                <ModuleScope>{children}</ModuleScope>
              </ProductionPermissionsProvider>
            </div>
          </main>
        </SidebarInset>
      </div>
      <ResponsiveTables />
      <HelpPanel sections={[...guideFor(user.role)]} assistant={helpAssistantConfigured()} />
      <MobileNav user={{ name: user.fullName, role: user.roleLabel }} role={user.role} workflowHidden={!access.workflow} granted={granted} />
    </SidebarProvider>
    </ViewerProvider>
    </ToastProvider>
  );
}
