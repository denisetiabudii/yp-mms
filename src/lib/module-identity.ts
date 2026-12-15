/**
 * Identitas warna per modul (satu sumber untuk produksi dan Mode Demo).
 * Nilai warna ada di globals.css ([data-module="..."]); di sini hanya pemetaan rute -> modul.
 * Menambah modul baru: tambah baris di MODULE_BY_PREFIX dan satu aturan [data-module] di globals.css.
 *
 * Identitas hanya untuk header/badan kartu, judul, indikator navigasi, dan tab. TIDAK dipakai untuk tombol
 * aksi (.btn-*) atau status semantik.
 */
export type ModuleId =
  | "dashboard"
  | "meetings"
  | "calendar"
  | "minutes"
  | "actions"
  | "approvals"
  | "archive"
  | "reports"
  | "notifications"
  | "organization"
  | "users"
  | "audit"
  | "account";

/** Awalan rute (tanpa /demo) -> modul. Halaman detail, buat, dan ubah mewarisi modul induknya. */
export const MODULE_BY_PREFIX: readonly [string, ModuleId][] = [
  ["/dashboard", "dashboard"],
  ["/dasbor-admin", "dashboard"],
  ["/calendar", "calendar"],
  ["/meetings", "meetings"],
  ["/participants", "meetings"],
  ["/pengajuan-rapat", "meetings"],
  ["/minutes", "minutes"],
  ["/decisions", "minutes"],
  ["/action-items", "actions"],
  ["/approvals", "approvals"],
  ["/archive", "archive"],
  ["/reports", "reports"],
  ["/notifications", "notifications"],
  ["/organization", "organization"],
  ["/users", "users"],
  ["/persetujuan-admin", "users"],
  ["/mutasi-personel", "users"],
  ["/shared-meetings", "organization"],
  ["/audit-log", "audit"],
  ["/security", "audit"], // Simulasi Keamanan (hanya Mode Demo)
  ["/account", "account"],
];

/** Modul untuk sebuah rute; null bila tidak dikenal (memakai identitas biru bawaan). */
export function moduleOf(pathname: string): ModuleId | null {
  const path = pathname.replace(/^\/demo(?=\/|$)/, "") || "/";

  for (const [prefix, id] of MODULE_BY_PREFIX) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return id;
  }

  return null;
}
