"use client";

import * as React from "react";
import Link from "@/components/plain-link";
import { usePathname } from "next/navigation";
import { CircleHelp, LogOut, UserRound } from "lucide-react";

import { isNavItemAllowed, managementItems, workspaceItems, type NavItem } from "@/components/layout/app-sidebar";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { signOutAction } from "@/lib/auth/actions";
import type { AppRole } from "@/lib/auth/roles";

/** Nama pendek untuk tombol bawah: label menu yang panjang tidak muat. */
const SHORT: Record<string, string> = {
  "/dashboard": "Dasbor", "/meetings": "Rapat", "/action-items": "Tugas", "/approvals": "Setujui", "/minutes": "Notulen", "/calendar": "Kalender", "/pengajuan-rapat": "Pengajuan",
  "/dasbor-admin": "Dasbor", "/organization": "Organisasi", "/users": "Pengguna", "/persetujuan-admin": "Persetujuan", "/audit-log": "Audit", "/shared-meetings": "Dibagikan",
};

/** Empat menu yang paling sering dipakai tiap peran; yang tidak boleh dibuka dilewati dan diisi menu berikutnya. */
function preferred(role: AppRole) {
  if (role === "super_admin") return ["/dasbor-admin", "/users", "/persetujuan-admin", "/organization"];

  return ["/dashboard", "/meetings", "/action-items", role === "ceo" || role === "direktur_unit" ? "/approvals" : "/minutes"];
}

/** Navigasi ala aplikasi ponsel: empat tombol menu dan tombol Akun di paling kanan. Hanya tampil di layar kecil. */
export function MobileNav({ user, role, workflowHidden, granted }: { user: { name: string; role: string }; role: AppRole; workflowHidden: boolean; granted: readonly string[] }) {
  const pathname = usePathname();
  const [openedAt, setOpenedAt] = React.useState<string | null>(null);
  const open = openedAt === pathname; // pindah halaman menutup lembar Akun dengan sendirinya

  const allowed = [...workspaceItems, ...managementItems].filter((i) => isNavItemAllowed(i, role, { workflowHidden, granted }));
  const order = preferred(role);
  const primary = [...order.map((url) => allowed.find((i) => i.url === url)).filter((i): i is NavItem => !!i), ...allowed.filter((i) => !order.includes(i.url))].slice(0, 4);
  const rest = allowed.filter((i) => !primary.includes(i));
  const active = (url: string) => pathname === url || pathname.startsWith(`${url}/`);
  const accountActive = open || ["/account", "/bantuan", ...rest.map((i) => i.url)].some(active);
  const tab = (on: boolean) => `flex min-h-14 min-w-0 flex-1 flex-col sm:max-w-32 items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-medium transition focus-visible:outline-2 focus-visible:outline-blue-600 ${on ? "bg-blue-50 font-semibold text-blue-700" : "text-slate-600"}`;
  const tile = "flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2 py-2 text-center text-xs font-medium text-slate-700";

  return (
    <>
      <nav aria-label="Navigasi bawah" className="fixed inset-x-0 bottom-0 z-[65] flex justify-center gap-1 sm:gap-3 border-t border-slate-200 bg-white px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] lg:hidden print:hidden">
        {primary.map((item) => (
          <Link prefetch={false} key={item.url} href={item.url} aria-current={active(item.url) ? "page" : undefined} className={tab(active(item.url))}>
            <item.icon className="size-5" />
            <span className="max-w-full truncate">{SHORT[item.url] ?? item.title}</span>
          </Link>
        ))}
        <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpenedAt(open ? null : pathname)} className={tab(accountActive)}>
          <UserRound className="size-5" />
          Akun
        </button>
      </nav>

      <Sheet open={open} onOpenChange={(next) => setOpenedAt(next ? pathname : null)}>
        <SheetContent side="bottom" className="z-[80] max-h-[85svh] gap-3 overflow-y-auto rounded-t-2xl pb-6 lg:hidden">
          <SheetHeader className="pb-0">
            <SheetTitle className="pr-8">{user.name}</SheetTitle>
            <p className="text-xs text-muted-foreground">{user.role}</p>
          </SheetHeader>
          <div className="grid grid-cols-3 gap-2 px-4">
            <Link prefetch={false} href="/account" onClick={() => setOpenedAt(null)} className={tile}><UserRound className="size-5 text-blue-600" />Akun Saya</Link>
            <Link prefetch={false} href="/bantuan" onClick={() => setOpenedAt(null)} className={tile}><CircleHelp className="size-5 text-blue-600" />Bantuan</Link>
            {rest.map((item) => (
              <Link prefetch={false} key={item.url} href={item.url} onClick={() => setOpenedAt(null)} className={tile}>
                <item.icon className={`size-5 ${item.iconColor}`} />
                {item.title}
              </Link>
            ))}
          </div>
          <div className="mx-4 rounded-xl border border-slate-200 p-1">
            <ThemeSwitcher />
          </div>
          <form action={signOutAction} className="px-4">
            <button type="submit" className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold btn-danger">
              <LogOut className="size-4" />
              Keluar
            </button>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}
