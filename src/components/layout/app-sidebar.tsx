"use client";

import Link from "@/components/plain-link";
import { useState, useEffect, type ComponentType } from "react";

import {
  LayoutDashboard,
  CalendarDays,
  CalendarCheck,
  Users,
  FileText,
  Vote,
  ClipboardList,
  CheckCircle2,
  Archive,
  BarChart3,
  Building2,
  ShieldCheck,
  ScrollText,
  FolderLock,
  ShieldAlert,
  ChevronDown,
  Send,
} from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { useAppHref, useAppPathname } from "@/components/app-path";
import { BrandLogo } from "@/components/brand-logo";
import { ADMIN_ROLES, APPROVAL_ROLES, REPORT_ROLES, REQUEST_ROLES } from "@/lib/auth/capabilities";
import type { AppRole } from "@/lib/auth/roles";
import { moduleOf } from "@/lib/module-identity";

export type NavItem = {
  title: string;
  url: string;
  icon: ComponentType<{ className?: string }>;
  iconColor: string;
  /** Bila diisi, menu hanya tampil untuk role ini (kenyamanan UI; penegakan ada di server). */
  roles?: readonly AppRole[];
  /** Menu alur kerja bisnis: disembunyikan untuk akun tanpa alur kerja (Super Admin tanpa keterlibatan; Mode Demo). */
  workflow?: boolean;
  /** Hanya Mode Demo (simulasi). Tidak pernah tampil di produksi maupun pada pencarian header. */
  demoOnly?: boolean;
};

const ADMIN_ONLY: readonly AppRole[] = ADMIN_ROLES;

// MENU RUANG KERJA
export const workspaceItems: NavItem[] = [
  { title: "Dasbor", url: "/dashboard", icon: LayoutDashboard, iconColor: "text-blue-600", workflow: true },
  { title: "Kalender Rapat", url: "/calendar", icon: CalendarDays, iconColor: "text-amber-600", workflow: true },
  { title: "Rapat", url: "/meetings", icon: CalendarCheck, iconColor: "text-blue-600", workflow: true },
  { title: "Pengajuan Rapat", url: "/pengajuan-rapat", icon: Send, iconColor: "text-teal-600", workflow: true, roles: REQUEST_ROLES },
  { title: "Manajemen Peserta Rapat", url: "/participants", icon: Users, iconColor: "text-violet-600", workflow: true },
  { title: "Notulen Rapat", url: "/minutes", icon: FileText, iconColor: "text-sky-600", workflow: true },
  { title: "Keputusan Rapat", url: "/decisions", icon: Vote, iconColor: "text-purple-600", workflow: true },
  { title: "Tindak Lanjut", url: "/action-items", icon: ClipboardList, iconColor: "text-orange-600", workflow: true },
  { title: "Persetujuan", url: "/approvals", icon: CheckCircle2, iconColor: "text-emerald-600", workflow: true },
];

// MENU ADMINISTRASI
export const managementItems: NavItem[] = [
  { title: "Arsip Rapat", url: "/archive", icon: Archive, iconColor: "text-amber-600", workflow: true },
  { title: "Laporan", url: "/reports", icon: BarChart3, iconColor: "text-cyan-600", workflow: true, roles: REPORT_ROLES },
  { title: "Dasbor Admin", url: "/dasbor-admin", icon: LayoutDashboard, iconColor: "text-blue-600", roles: ADMIN_ONLY },
  { title: "Organisasi", url: "/organization", icon: Building2, iconColor: "text-violet-600", roles: ADMIN_ONLY },
  { title: "Pengguna & Hak Akses", url: "/users", icon: ShieldCheck, iconColor: "text-emerald-600", roles: ADMIN_ONLY },
  { title: "Rapat Dibagikan", url: "/shared-meetings", icon: FolderLock, iconColor: "text-blue-600", roles: ADMIN_ONLY },
  { title: "Mutasi Personel", url: "/mutasi-personel", icon: ShieldCheck, iconColor: "text-teal-600", roles: ADMIN_ONLY },
  { title: "Persetujuan Admin", url: "/persetujuan-admin", icon: ShieldCheck, iconColor: "text-orange-600", roles: APPROVAL_ROLES },
  { title: "Audit Log", url: "/audit-log", icon: ScrollText, iconColor: "text-slate-600", roles: ADMIN_ONLY },
  { title: "Simulasi Keamanan", url: "/security", icon: ShieldAlert, iconColor: "text-rose-600", roles: ADMIN_ONLY, demoOnly: true },
];

/**
 * Satu-satunya aturan "menu ini boleh tampil untuk role ini". Dipakai sidebar
 * dan pencarian di header, supaya keduanya tidak pernah berbeda. Hanya
 * kenyamanan UI: akses sebenarnya tetap ditegakkan di server.
 */
export function isNavItemAllowed(item: NavItem, role: AppRole, options?: { workflowHidden?: boolean; demo?: boolean; granted?: readonly string[] }) {
  if (options?.workflowHidden && item.workflow) return false;
  if (item.demoOnly && !options?.demo) return false;
  // Penugasan khusus (mis. Auditor untuk Audit Log) membuka satu menu tanpa mengubah role.
  if (options?.granted?.includes(item.url)) return true;

  return !item.roles || item.roles.includes(role);
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 1023px)");

    const updateMobile = () => {
      setIsMobile(mediaQuery.matches);
    };

    updateMobile();
    mediaQuery.addEventListener("change", updateMobile);

    return () => {
      mediaQuery.removeEventListener("change", updateMobile);
    };
  }, []);

  return isMobile;
}

/** `workflowHidden`: Mode Demo, akun tanpa alur kerja (lihat hasWorkflowAccess). Produksi tidak mengisinya: menu tidak berubah. */
export function AppSidebar({ role, workflowHidden = false, demo = false, granted = [] }: { role: AppRole; workflowHidden?: boolean; demo?: boolean; granted?: readonly string[] }) {
  const pathname = useAppPathname();
  const href = useAppHref();
  const isMobile = useIsMobile();

  // State accordion untuk navigasi mobile
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [managementOpen, setManagementOpen] = useState(false);

  const visible = (items: NavItem[]) =>
    items.filter((item) => isNavItemAllowed(item, role, { workflowHidden, demo, granted }));

  const workspace = visible(workspaceItems);
  const management = visible(managementItems);

  // Render item navigasi
  const renderMenuItems = (items: NavItem[]) =>
    items.map((item) => {
      // Menyala juga di halaman turunan, mis. /meetings/new atau /minutes/mtg-001
      const isActive = pathname === item.url || pathname.startsWith(`${item.url}/`);

      return (
        <SidebarMenuItem key={item.url} data-module={moduleOf(item.url) ?? undefined}>
          <SidebarMenuButton
            render={<Link prefetch={false} href={href(item.url)} />}
            isActive={isActive}
            tooltip={item.title}
            className="
              h-9
              rounded-lg
              text-slate-700
              transition-all duration-150
              hover:bg-(--identity-soft)
              hover:text-(--identity-strong)
              focus-visible:ring-2
              focus-visible:ring-(--identity)
              data-[active=true]:bg-(--identity-soft)
              data-[active=true]:font-semibold
              data-[active=true]:text-(--identity-strong)
              group-data-[collapsible=icon]:!size-9
              group-data-[collapsible=icon]:justify-center
            "
          >
            <item.icon className="size-4 shrink-0 text-(--identity) transition-colors" />
            <span>{item.title}</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      );
    });

  const groupLabelClass =
    "text-[11px] font-semibold uppercase tracking-wider text-slate-500 group-data-[collapsible=icon]:hidden";

  const accordionButtonClass =
    "rounded-lg font-semibold text-slate-800 hover:bg-[#EAF0FB] focus-visible:ring-2 focus-visible:ring-[#2563EB]/40";

  return (
    <Sidebar
      collapsible="icon"
      className="border-r border-slate-200 bg-white text-slate-700"
    >
      {/* Identitas aplikasi di puncak menu (desktop); di ponsel sudah ada pada header. */}
      {!isMobile && (
        <SidebarHeader className="h-16 shrink-0 justify-center border-b border-slate-200 px-3 group-data-[collapsible=icon]:px-1">
          <Link prefetch={false} href={href(workflowHidden ? "/organization" : "/dashboard")} className="flex min-w-0 items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 group-data-[collapsible=icon]:justify-center">
            <BrandLogo className="h-9 shrink-0 group-data-[collapsible=icon]:h-7" />
            <span className="min-w-0 group-data-[collapsible=icon]:hidden">
              <span className="block text-sm font-extrabold leading-none tracking-wide text-slate-900">YP-MMS</span>
              <span className="mt-1 block truncate text-[11px] leading-none text-slate-500">Meeting Management</span>
            </span>
          </Link>
        </SidebarHeader>
      )}

      <SidebarContent className="gap-0 py-1">
        {/* RUANG KERJA */}
        {workspace.length > 0 && (
          <SidebarGroup>
            {isMobile ? (
              <>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      onClick={() => setWorkspaceOpen((previous) => !previous)}
                      aria-expanded={workspaceOpen}
                      className={accordionButtonClass}
                    >
                      <LayoutDashboard />
                      <span>Ruang Kerja</span>
                      <ChevronDown
                        className={`ml-auto text-slate-500 transition-transform ${workspaceOpen ? "rotate-180" : ""}`}
                      />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>

                {workspaceOpen && (
                  <SidebarMenu className="mt-1 pl-3">{renderMenuItems(workspace)}</SidebarMenu>
                )}
              </>
            ) : (
              <>
                <SidebarGroupLabel className={groupLabelClass}>
                  Ruang Kerja
                </SidebarGroupLabel>

                <SidebarMenu>{renderMenuItems(workspace)}</SidebarMenu>
              </>
            )}
          </SidebarGroup>
        )}

        {/* ADMINISTRASI */}
        {management.length > 0 && (
          <SidebarGroup>
            {isMobile ? (
              <>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      onClick={() => setManagementOpen((previous) => !previous)}
                      aria-expanded={managementOpen}
                      className={accordionButtonClass}
                    >
                      <Building2 />
                      <span>Administrasi</span>
                      <ChevronDown
                        className={`ml-auto text-slate-500 transition-transform ${managementOpen ? "rotate-180" : ""}`}
                      />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>

                {managementOpen && (
                  <SidebarMenu className="mt-1 pl-3">{renderMenuItems(management)}</SidebarMenu>
                )}
              </>
            ) : (
              <>
                <SidebarGroupLabel className={groupLabelClass}>
                  Administrasi
                </SidebarGroupLabel>

                <SidebarMenu>{renderMenuItems(management)}</SidebarMenu>
              </>
            )}
          </SidebarGroup>
        )}
      </SidebarContent>

      {/* SIDEBAR FOOTER */}
      <SidebarFooter className="border-t border-slate-200 p-3 group-data-[collapsible=icon]:hidden">
        <p className="text-xs text-slate-500">YP-MMS · Yuk Peduli Grup</p>
      </SidebarFooter>
    </Sidebar>
  );
}