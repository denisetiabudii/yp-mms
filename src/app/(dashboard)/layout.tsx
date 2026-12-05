import { redirect } from "next/navigation";

import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";

import { AccountBlocked } from "@/components/auth/account-blocked";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { ProductionHeader } from "@/components/layout/production-header";
import { ModuleScope } from "@/components/layout/module-scope";
import { ToastProvider } from "@/components/feedback/toast-provider";
import { ViewerProvider } from "@/components/auth/viewer-provider";
import { getSessionState } from "@/lib/auth/session";
import { getFeatureAccess } from "@/lib/auth/workflow-access";
import { ProductionPermissionsProvider } from "@/components/auth/data-source";
import { unreadCount } from "@/lib/notification-data/model";
import { loadNotificationFeed } from "@/lib/notification-data/server";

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

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  // Lapisan kedua setelah proxy.ts: verifikasi sesi + status akun di server.
  const session = await getSessionState();

  if (session.status === "anonymous") redirect("/login");
  if (session.status === "blocked") return <AccountBlocked reason={session.reason} />;

  const { user } = session;

  // Akun undangan yang baru mengklik tautan harus membuat kata sandi dulu. Tanpa ini, setelah sesi
  // berakhir ia tidak bisa masuk lagi (tidak punya kata sandi) dan akunnya tampak "terdaftar" semu.
  if (!user.passwordSet) redirect("/reset-password");

  const access = await getFeatureAccess();

  return (
    <ToastProvider variant="modal">
    <ViewerProvider viewer={{ id: user.id, name: user.fullName, role: user.role }}>
    <SidebarProvider className="flex min-h-svh flex-col">
      {/* NAVBAR: berada di bagian paling atas */}
      <ProductionHeader
        user={{ name: user.fullName, role: user.roleLabel }}
        unreadCount={await countUnread(user.id)}
        workflowHidden={!access.workflow}
      />

      {/* DASHBOARD BODY: sidebar dan konten */}
      <div className="flex min-h-0 flex-1">
        <AppSidebar role={user.role} workflowHidden={!access.workflow} />

        <SidebarInset className="min-h-0 min-w-0">
          {/*
            pt-[6.5rem] = ruang untuk header fixed (h-16) + tombol sidebar
            mobile + jarak konten. Halaman TIDAK perlu lagi memberi pt-20.
          */}
          <main className="min-w-0 flex-1 overflow-auto p-6 pt-[6.5rem]">
            <ProductionPermissionsProvider createMeeting={access.createMeeting}>
              <ModuleScope>{children}</ModuleScope>
            </ProductionPermissionsProvider>
          </main>
        </SidebarInset>
      </div>
    </SidebarProvider>
    </ViewerProvider>
    </ToastProvider>
  );
}
