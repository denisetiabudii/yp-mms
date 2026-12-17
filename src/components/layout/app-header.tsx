"use client";

import Link from "@/components/plain-link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, CircleHelp, UserRound, LogOut } from "lucide-react";

import { useAppHref, useAppPathname } from "@/components/app-path";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { HELP_TOGGLE_EVENT } from "@/components/help/help-panel";
import { GlobalSearch } from "@/components/layout/global-search";
import { NotificationMenu } from "@/components/layout/notification-menu";
import type { NotificationPreview } from "@/lib/notification-preview";
import type { AppRole } from "@/lib/auth/roles";
import type { SearchSuggestion } from "@/domain/global-search";
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { signOutAction } from "@/lib/auth/actions";

/**
 * Halaman tujuan pencarian: daftar Notulen Rapat (sama dengan menu sidebar).
 * Halaman /minutes perlu membaca query `?q=` dan menyaring notulen
 * (judul, tanggal, peserta). Kalau nanti ingin mencari lintas notulen,
 * keputusan, dan tindak lanjut, buat halaman pencarian terpadu lalu ganti
 * nilai ini.
 */

type AppHeaderProps = {
  /** Pengguna yang sedang login. Diisi dari sesi oleh layout dashboard. */
  user?: { name: string; role: string };
  /** Jumlah notifikasi belum dibaca (undangan rapat, tindak lanjut, dsb). */
  unreadCount?: number;
  /**
   * Mode Demo: keluar dari akun demo (lokal). Bila diisi, tombol Keluar TIDAK memanggil Server Action
   * Supabase. Produksi tidak mengisinya sehingga perilakunya tidak berubah.
   */
  onSignOut?: () => void;
  /**
   * Penyedia saran pencarian global. Harus sudah menerapkan otorisasi (peran dan cakupan) sebelum mengembalikan hasil.
   * Tanpa penyedia: Enter mencari notulen (atau pengguna) lewat halaman terkait.
   */
  searchSuggest?: (query: string) => SearchSuggestion[];
  /**
   * Mode Demo: akun tanpa alur kerja (Super Admin tanpa keterlibatan). Logo menuju halaman awal administrasi, dan pencarian
   * berfokus pada pengguna (bukan notulen). Produksi tidak mengisinya: perilaku lama tidak berubah.
   */
  workflowHidden?: boolean;
  /** Dipanggil saat kolom cari difokuskan (produksi memuat indeks pencariannya di sini). */
  onSearchFocus?: () => void;
  /** Peran pengguna: menentukan halaman yang disarankan (sama dengan menu sidebar). */
  role: AppRole;
  /** Mode Demo (menampilkan menu khusus Demo pada saran halaman). */
  demo?: boolean;
  /** Menu yang dibuka penugasan khusus (mis. Auditor untuk Audit Log). */
  granted?: readonly string[];
  /** Indeks saran rekaman sedang dimuat / gagal dimuat. */
  searchLoading?: boolean;
  searchFailed?: boolean;
  /** Produksi: isi popup lonceng dibaca saat dibuka, dan tombol tujuannya menandai dibaca. */
  loadPreview?: () => Promise<NotificationPreview | null>;
  /** Ada navigasi bawah di ponsel: menu samping dan menu akun tidak ditampilkan di header. */
  bottomNav?: boolean;
  /** Tombol "?" yang membuka panel bantuan mengambang (hanya kerangka yang memasang panelnya). */
  helpButton?: boolean;
  onRead?: (ids: string[], read: boolean) => Promise<unknown>;
};

const noSubscribe = () => () => {};

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);

  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();

  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function AppHeader({
  user = { name: "Administrator", role: "Super Admin" },
  unreadCount = 0,
  onSignOut,
  searchSuggest,
  workflowHidden = false,
  onSearchFocus,
  role,
  demo = false,
  granted,
  searchLoading = false,
  searchFailed = false,
  loadPreview,
  onRead,
  bottomNav = false,
  helpButton = false,
}: AppHeaderProps) {
  const pathname = useAppPathname();
  const href = useAppHref();
  const searchLabel = workflowHidden ? "Cari pengguna" : "Cari rapat, notulen, tugas";
  const sidebar = useSidebar();
  const { state } = sidebar;
  // Header ini dipasang belakangan (di dalam Suspense), saat penyedia menu sudah tahu layarnya ponsel. Sampai header sendiri
  // terpasang, ikuti tampilan yang dikirim server; tanpa ini React menolak HTML-nya di ponsel (galat hidrasi).
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  const isMobile = hydrated && sidebar.isMobile;

  // Simpan halaman tempat dropdown dibuka. Dropdown dianggap terbuka hanya
  // selama pathname masih sama, jadi otomatis tertutup saat pindah halaman
  // tanpa perlu setState di dalam effect.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const isProfileOpen = openedAt === pathname;

  const closeProfile = () => setOpenedAt(null);
  const toggleProfile = () =>
    setOpenedAt((current) => (current === pathname ? null : pathname));

  const profileRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const initials = getInitials(user.name);

  const isNotificationsActive = pathname.startsWith("/notifications");
  const bell = (
    <>
      {/* GOLD BELL */}
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        className="h-5 w-5 sm:h-6 sm:w-6"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id="gold-bell-gradient"
            x1="3"
            y1="3"
            x2="21"
            y2="21"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#FFF176" />
            <stop offset="35%" stopColor="#FFD700" />
            <stop offset="70%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#B8860B" />
          </linearGradient>
        </defs>

        <path
          d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"
          fill="url(#gold-bell-gradient)"
          stroke="#CA8A04"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <path
          d="M10 21h4"
          stroke="#B8860B"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>

      {/* NOTIFICATION BADGE: hanya tampil jika ada yang belum dibaca */}
      {unreadCount > 0 && (
        <span className="absolute right-1.5 top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#EF4444]" />
      )}
    </>
  );
  const isAccountActive = pathname.startsWith("/account");

  // Tutup dropdown saat klik di luar atau menekan Escape (fokus kembali ke tombol profil)
  useEffect(() => {
    if (!isProfileOpen) return;

    function handlePointerDown(event: MouseEvent) {
      if (!profileRef.current?.contains(event.target as Node)) {
        setOpenedAt(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenedAt(null);
        profileButtonRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isProfileOpen]);

  return (
    <>
      {/* HEADER UTAMA */}
      {/* Di desktop header mulai di sebelah kanan menu samping dan mengikuti lebarnya (lebar atau ciut). */}
      <header className="fixed right-0 top-0 left-0 z-[60] flex h-16 items-center justify-between border-b border-slate-200 bg-white px-3 transition-[left] duration-200 ease-linear sm:px-4 lg:left-(--sidebar-width) lg:data-[rail=true]:left-(--sidebar-width-icon)" data-rail={state === "collapsed"}>

        {/* LEFT SECTION */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          {/* SIDEBAR TOGGLE - DESKTOP */}
          {!isMobile && (
            <SidebarTrigger className="rounded-lg text-[#1E3A8A] transition-colors hover:bg-[#EFF6FF] hover:text-[#0865ed]" />
          )}

          {/* BRAND: hanya di ponsel; di desktop ada di puncak menu samping. */}
          <Link
            prefetch={false}
            href={href(workflowHidden ? "/organization" : "/dashboard")}
            className="flex min-w-0 items-center gap-2.5 rounded-lg py-1 pr-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0865ed]/40 sm:gap-3 lg:hidden"
          >
            <BrandLogo className="h-9 sm:h-10" />

            <Separator
              orientation="vertical"
              className="h-8 bg-[#DBEAFE]"
            />

            <div className="min-w-0">
              <p className="text-sm font-extrabold leading-none tracking-wide text-[#101b3a]">
                YP-MMS
              </p>

              <p className="mt-1 hidden text-[11px] leading-none text-[#64748B] sm:block">
                Meeting Management System
              </p>
            </div>
          </Link>
        </div>

        {/* RIGHT SECTION */}
        {/* Desktop: area ini mengisi sisa header supaya pencarian menempel di sebelah tombol menu samping; posisinya tidak bergeser oleh panjang nama akun. */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3 lg:min-w-0 lg:flex-1 lg:justify-end lg:pl-3">
          {/* PENCARIAN: satu komponen untuk Desktop (kolom) dan ponsel/tablet (lembar pencarian) */}
          <div className="flex items-center lg:mr-auto">
            <GlobalSearch role={role} workflowHidden={workflowHidden} granted={granted} demo={demo} records={searchSuggest} loading={searchLoading} failed={searchFailed} onActivate={onSearchFocus} label={searchLabel} />
          </div>

          {helpButton && (
            <button
              type="button"
              aria-label="Bantuan"
              title="Bantuan (bisa dibaca sambil mengerjakan)"
              onClick={() => window.dispatchEvent(new Event(HELP_TOGGLE_EVENT))}
              className="flex size-10 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-[#EFF6FF] hover:text-[#0865ed] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0865ed]/40"
            >
              <CircleHelp className="h-5 w-5" aria-hidden="true" />
            </button>
          )}

          {/* NOTIFICATION: popup ringkas bila sumbernya ada (Produksi); Mode Demo tetap langsung ke halaman. */}
          {loadPreview && onRead ? (
            <NotificationMenu unreadCount={unreadCount} active={isNotificationsActive} load={loadPreview} onRead={onRead} allHref={href("/notifications")} toHref={href}>
              {bell}
            </NotificationMenu>
          ) : (
          <Link
            prefetch={false}
            href={href("/notifications")}
            aria-label={
              unreadCount > 0
                ? `Notifikasi, ${unreadCount} belum dibaca`
                : "Notifikasi"
            }
            aria-current={isNotificationsActive ? "page" : undefined}
            className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition-all hover:bg-[#FFFBEB] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ffca55] sm:h-10 sm:w-10 ${
              isNotificationsActive ? "bg-[#FFF7DB]" : "bg-transparent"
            }`}
          >
            {bell}
          </Link>
          )}

          {/* PROFILE DROPDOWN */}
          <div ref={profileRef} className={`relative ${bottomNav ? "max-lg:hidden" : ""}`}>
            <button
              ref={profileButtonRef}
              type="button"
              aria-expanded={isProfileOpen}
              aria-controls="profile-menu"
              onClick={toggleProfile}
              className={`flex items-center gap-2 rounded-xl border px-1.5 py-1.5 transition-all hover:border-card-edge hover:bg-[#EFF6FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0865ed]/40 sm:px-2 ${
                isProfileOpen
                  ? "border-card-edge bg-[#EFF6FF]"
                  : "border-transparent"
              }`}
            >
              <div aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#075bea] to-[#168af2] text-xs font-bold text-white shadow-sm shadow-blue-600/20 sm:h-9 sm:w-9 sm:text-sm">
                {initials}
              </div>

              <span className="sr-only">Menu akun {user.name}</span>
              <div className="hidden text-left sm:block">
                <p className="max-w-[140px] truncate text-xs font-semibold leading-none text-[#101b3a]">
                  {user.name}
                </p>

                <p className="mt-1 text-[11px] leading-none text-[#64748B]">
                  {user.role}
                </p>
              </div>

              <ChevronDown
                className={`hidden h-4 w-4 text-[#64748B] transition-transform sm:block ${
                  isProfileOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {/*
              DROPDOWN: pola "disclosure" (tombol + panel berisi tautan/tombol biasa).
              Tidak memakai role="menu" karena itu mewajibkan navigasi panah
              (Home/End/panah) yang tidak diimplementasikan di sini.
            */}
            {isProfileOpen && (
              <div
                id="profile-menu"
                className="absolute right-0 top-full z-[70] mt-2 w-60 overflow-hidden rounded-2xl border border-card-edge bg-white p-1.5 shadow-[0_16px_40px_rgba(37,99,235,0.15)]"
              >
                {/* PROFILE INFO */}
                <div className="mb-1 flex items-center gap-3 rounded-xl bg-[#F4F8FF] px-3 py-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#075bea] to-[#168af2] text-sm font-bold text-white">
                    {initials}
                  </div>

                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#101b3a]">
                      {user.name}
                    </p>

                    <p className="text-xs text-[#64748B]">{user.role}</p>
                  </div>
                </div>

                {/* ACCOUNT */}
                <Link
                  prefetch={false}
                  href={href("/account")}
                  aria-current={isAccountActive ? "page" : undefined}
                  onClick={closeProfile}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors hover:bg-[#EFF6FF] hover:text-[#0865ed] focus:outline-none focus-visible:bg-[#EFF6FF] ${
                    isAccountActive
                      ? "bg-[#EFF6FF] font-semibold text-[#0865ed]"
                      : "text-[#475569]"
                  }`}
                >
                  <UserRound className="h-4 w-4" />
                  Akun saya
                </Link>

                <Separator className="my-1 bg-[#E2E8F0]" />

                {bottomNav && (
                  <Link prefetch={false} href={href("/bantuan")} onClick={closeProfile} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-[#475569] transition-colors hover:bg-[#EFF6FF] hover:text-[#0865ed]">
                    <CircleHelp className="h-4 w-4" />
                    Bantuan
                  </Link>
                )}

                <ThemeSwitcher />

                <Separator className="my-1 bg-[#E2E8F0]" />

                {/* LOGOUT: Server Action menghapus sesi Supabase lalu mengarahkan ke login */}
                <form
                  action={onSignOut ? undefined : signOutAction}
                  onSubmit={
                    onSignOut
                      ? (event) => {
                          event.preventDefault();
                          onSignOut();
                        }
                      : undefined
                  }
                >
                  <button
                    type="submit"
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-red-600 transition-colors hover:bg-red-50 focus:outline-none focus-visible:bg-red-50"
                  >
                    <LogOut className="h-4 w-4" />
                    Keluar
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* MOBILE SIDEBAR TOGGLE AREA */}
      {isMobile && !bottomNav && (
        <div className="fixed left-0 top-16 z-[100] flex h-10 items-start">
          <div className="flex size-10 items-center justify-center rounded-br-lg border-b border-r border-card-edge bg-white shadow-sm">
            <SidebarTrigger className="!size-9 rounded-md text-[#1E3A8A] hover:bg-[#EFF6FF] hover:text-[#0865ed]" />
          </div>
        </div>
      )}
    </>
  );
}
