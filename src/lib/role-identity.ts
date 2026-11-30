import { APP_ROLES, ROLE_LABELS, isAppRole, type AppRole } from "@/lib/auth/roles";

/**
 * Identitas warna role. Warna ada di globals.css ([data-role="..."]); di sini hanya pemetaan role -> kunci token.
 * Warna adalah PENGENAL, bukan indikator hak akses: tidak pernah dipakai untuk memutuskan atau menyiratkan kewenangan.
 */
export type RoleKey = AppRole | "unknown";

/** Urutan tampilan akordeon dan daftar: mengikuti PRD bagian 5. */
export const ROLE_DISPLAY_ORDER: readonly AppRole[] = ["super_admin", "ceo", "direktur_unit", "manager", "kepala_divisi", "notulis", "pimpinan_rapat", "staff"];

/** Role tak dikenal (mis. nilai baru di database) memakai warna cadangan, bukan warna role lain. */
export function roleKey(role: unknown): RoleKey {
  return isAppRole(role) ? role : "unknown";
}

export function roleLabel(role: unknown): string {
  if (role === "unknown") return "Tanpa peran tercatat (sistem)";

  return isAppRole(role) ? ROLE_LABELS[role] : typeof role === "string" && role ? role : "Tidak diketahui";
}

/** Semua role aplikasi tercakup oleh urutan tampilan (dijaga tes agar tidak ada role yang terlewat). */
export const ALL_ROLES_COVERED = ROLE_DISPLAY_ORDER.length === APP_ROLES.length && APP_ROLES.every((r) => ROLE_DISPLAY_ORDER.includes(r));
