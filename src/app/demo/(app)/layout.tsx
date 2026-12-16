"use client";

import * as React from "react";
import Link from "@/components/plain-link";
import { usePathname, useRouter } from "next/navigation";

import { AppPathProvider } from "@/components/app-path";
import { DataSourceProvider, type DataSourceValue } from "@/components/auth/data-source";
import { ActionsOverrideProvider, ViewerProvider } from "@/components/auth/viewer-provider";
import { DemoBanner } from "@/components/demo/demo-banner";
import { WorkflowUnavailable } from "@/components/demo/feature-guard";
import { WhenDemoHydrated } from "@/components/demo/demo-gate";
import { useDemoDb, useDemoMode, useDemoSession } from "@/components/demo/use-demo";
import { ToastProvider } from "@/components/feedback/toast-provider";
import { AppHeader } from "@/components/layout/app-header";
import { ADMIN_HOME_ROUTE, demoPermissions, hasWorkflowAccess, mayPickPeople, withDecisionOwners, isWorkflowRoute } from "@/domain/capabilities";
import { searchDemo } from "@/domain/global-search";
import { isAuditor } from "@/domain/policy";
import { isUnitApprover } from "@/domain/approvals";
import { ModuleScope } from "@/components/layout/module-scope";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { selectNotifications } from "@/domain/notification-selectors";
import { selectDirectory, selectVisibleActions, selectVisibleMeetings, selectVisibleMinutes } from "@/domain/selectors";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { DEMO_BASE_PATH } from "@/lib/demo/config";
import { clockIso } from "@/domain/core";
import { getSimulatedToday, setSimulatedNow, setSimulatedToday, subscribeSimulatedToday } from "@/lib/demo/clock";
import { useDemoStore } from "@/data/demo/store";

/**
 * Kerangka aplikasi demo. Memakai sidebar dan header yang SAMA dengan produksi (awalan rute /demo lewat
 * AppPathProvider), tetapi identitas dan data berasal dari store demo lokal. Tidak ada sesi Supabase,
 * cookie, atau pemanggilan server.
 */
function DemoShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const mode = useDemoMode();
  const db = useDemoDb();
  const session = useDemoSession();
  const logout = useDemoStore((s) => s.logout);
  const referenceDate = db?.settings.referenceDate ?? null;
  const simulatedToday = React.useSyncExternalStore(subscribeSimulatedToday, getSimulatedToday, () => null);
  // Halaman baru dirender setelah jam simulasi terpasang, agar semua "hari ini" memakai tanggal simulasi.
  const clockReady = !!referenceDate && simulatedToday === referenceDate;
  // Momen simulasi lengkap (tanggal + jam, maju 1 menit per peristiwa) untuk tenggat berwaktu. Nilai global idempoten ini
  // harus terpasang sebelum anak dirender, sama seperti tanggal simulasi di atas.
  setSimulatedNow(db && clockReady ? clockIso(db) : null);
  // Akun tanpa alur kerja (Super Admin tanpa keterlibatan): menu, pencarian, dan halaman alur kerja disembunyikan.
  const workflowHidden = React.useMemo(() => !!db && !!session && !hasWorkflowAccess(db, session.actor), [db, session]);
  const rawPath = usePathname();
  const appPath = rawPath === DEMO_BASE_PATH ? "/" : rawPath.startsWith(`${DEMO_BASE_PATH}/`) ? rawPath.slice(DEMO_BASE_PATH.length) : rawPath;
  // Penugasan Auditor (PRD §13) membuka menu Audit Log tanpa mengubah role, sama dengan Produksi.
  const granted = React.useMemo(() => (db && session ? [...(isAuditor(db, session.actor) ? ["/audit-log"] : []), ...(isUnitApprover(db, session.actor.id) ? ["/persetujuan-admin"] : [])] : []), [db, session]);
  const onLanding = workflowHidden && (appPath === "/dashboard" || appPath === "/dashboard/");

  React.useEffect(() => {
    setSimulatedToday(referenceDate);

    return () => setSimulatedToday(null);
  }, [referenceDate]);

  React.useEffect(() => {
    if (mode === "on" && !session) router.replace(`${DEMO_BASE_PATH}/login`);
  }, [mode, session, router]);

  // Halaman awal (setelah masuk/ganti akun) bagi akun tanpa alur kerja = fungsi administrasi, bukan dasbor kosong.
  React.useEffect(() => {
    if (onLanding) router.replace(`${DEMO_BASE_PATH}${ADMIN_HOME_ROUTE}`);
  }, [onLanding, router]);

  const dataSource = React.useMemo<DataSourceValue>(
    () =>
      db && session
        ? {
            permissions: demoPermissions(db, session.actor),
            meetings: selectVisibleMeetings(db, session.actor),
            minutes: withDecisionOwners(db, selectVisibleMinutes(db, session.actor)),
            actions: selectVisibleActions(db, session.actor),
            orgNodes: db.orgNodes.filter((n) => n.isActive).map((n) => ({ id: n.id, name: n.name, kind: n.kind, parentId: n.parentId })),
            // Sama dengan Produksi: daftar orang hanya untuk yang berwenang menugaskan; Super Admin tidak pernah menjadi pilihan.
            people: mayPickPeople(db, session.actor) ? selectDirectory(db).filter((p) => p.role !== "super_admin").map((p) => ({ id: p.id, name: p.name, position: p.position, unitId: p.unitId, orgNodeIds: p.orgNodeIds, isCeo: p.role === "ceo" })) : [],
            // Nama penanggung jawab keputusan tetap terbaca tanpa daftar orang.
          }
        : { meetings: [], minutes: [], actions: [], people: [], orgNodes: [] },
    [db, session],
  );
  // Pencarian global: otorisasi diterapkan oleh selektor (peran dan cakupan pengguna demo) sebelum pencocokan.
  const searchSuggest = React.useCallback(
    (query: string) => (db && session && referenceDate ? searchDemo(db, session.actor, query, referenceDate) : []),
    [db, session, referenceDate],
  );
  const unread = React.useMemo(() => (db && session && referenceDate ? selectNotifications(db, session.actor, referenceDate).filter((n) => !n.read).length : 0), [db, session, referenceDate]);

  if (mode !== "on" || !db) {
    return (
      <div className="mx-auto max-w-md space-y-3 py-24 text-center">
        <h1 className="text-xl font-bold">Mode Demo tidak aktif</h1>
        <p className="text-sm text-slate-600">Aktifkan Mode Demo lewat tombol di pojok kanan bawah, atau buka halaman masuk demo.</p>
        <Link href={`${DEMO_BASE_PATH}/login`} className="inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium btn-primary">Ke halaman masuk demo</Link>
      </div>
    );
  }

  if (!session || !clockReady) return null;

  const { profile } = session;

  return (
    <AppPathProvider basePath={DEMO_BASE_PATH}>
      <ToastProvider>
        <ViewerProvider viewer={{ id: profile.id, name: profile.fullName, role: profile.role }}>
          <DataSourceProvider value={dataSource}>
          <ActionsOverrideProvider actions={dataSource.actions}>
            <SidebarProvider className="flex min-h-svh flex-col">
              <DemoBanner />
              <AppHeader
                user={{ name: profile.fullName, role: ROLE_LABELS[profile.role] }}
                unreadCount={unread}
                searchSuggest={searchSuggest}
                role={profile.role}
                demo
                workflowHidden={workflowHidden}
                granted={granted}
                onSignOut={() => {
                  logout();
                  router.replace(`${DEMO_BASE_PATH}/login`);
                }}
              />

              <div className="flex min-h-0 flex-1">
                <AppSidebar role={profile.role} workflowHidden={workflowHidden} granted={granted} demo />

                <SidebarInset className="min-h-0 min-w-0">
                  <main className="min-w-0 flex-1 overflow-auto p-6 pt-[6.5rem] max-sm:pt-[9rem]"><ModuleScope>{onLanding ? null : workflowHidden && isWorkflowRoute(appPath) ? <WorkflowUnavailable /> : children}</ModuleScope></main>
                </SidebarInset>
              </div>
            </SidebarProvider>
          </ActionsOverrideProvider>
          </DataSourceProvider>
        </ViewerProvider>
      </ToastProvider>
    </AppPathProvider>
  );
}

export default function DemoAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <WhenDemoHydrated>
      <DemoShell>{children}</DemoShell>
    </WhenDemoHydrated>
  );
}
