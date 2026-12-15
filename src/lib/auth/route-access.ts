import { ADMIN_ROLES, APPROVAL_PAGE_ROLES } from "@/lib/auth/capabilities";
import type { AppRole } from "@/lib/auth/roles";

/**
 * Peta akses rute (murni; satu sumber untuk proxy dan uji). Proxy memakainya untuk menjawab HTTP 403 SEBELUM kode halaman
 * apa pun berjalan; setiap halaman tetap memeriksa sendiri (lib/auth/guards) dan basis data tetap penegak akhir.
 *  - Halaman administrasi: hanya role administrator (Super Admin).
 *  - Halaman alur kerja rapat: semua role kecuali Super Admin (murni administrasi dan keamanan).
 *  - `/dashboard` dikecualikan: Super Admin dialihkan ke Administrasi oleh layout, bukan ditolak.
 *  - Laporan, pembuatan rapat, dan sejenisnya bergantung pada peran/keterlibatan dan diputuskan di halaman (lihat guards).
 *  - `/audit-log`: Super Admin ATAU penugasan Auditor (PRD §13). Penugasan bukan role, jadi proxy tidak dapat memutuskannya;
 *    halaman dan rute ekspor memeriksa lewat requireAuditReader, dan RLS audit_logs tetap penegak akhir.
 */
export const ADMIN_ROUTE_PREFIXES = ["/pemasangan-awal", "/dasbor-admin", "/users", "/organization", "/shared-meetings", "/mutasi-personel"] as const;
export const AUDIT_ROUTE_PREFIX = "/audit-log";
/** Persetujuan Administrasi: Super Admin (pemohon), CEO dan Direktur/Mudir (penyetuju), serta Manager/Kepala Divisi (hanya bila ditunjuk wakil penyetuju unit; halaman memeriksa); role lain ditolak. */
export const APPROVAL_ROUTE_PREFIX = "/persetujuan-admin";
export const WORKFLOW_ROUTE_PREFIXES = ["/calendar", "/meetings", "/minutes", "/decisions", "/action-items", "/approvals", "/archive", "/participants", "/reports", "/pengajuan-rapat"] as const;

const within = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export function routeAccess(pathname: string, role: AppRole): "allow" | "forbidden" {
  if (ADMIN_ROUTE_PREFIXES.some((p) => within(pathname, p))) return ADMIN_ROLES.includes(role) ? "allow" : "forbidden";
  if (within(pathname, APPROVAL_ROUTE_PREFIX)) return APPROVAL_PAGE_ROLES.includes(role) ? "allow" : "forbidden";
  if (WORKFLOW_ROUTE_PREFIXES.some((p) => within(pathname, p))) return role === "super_admin" ? "forbidden" : "allow";

  return "allow";
}
