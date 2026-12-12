import { ROLE_LABELS, type AppRole } from "@/lib/auth/roles";

/**
 * Jabatan per node organisasi (Tahap A, rancangan docs/production/DESIGN_POSITIONS_PER_NODE_AND_SCOPED_ADMIN.md).
 * Harus sama dengan fungsi database default_position_role dan position_role_matches (migrasi 20270103000000).
 */
export const POSITION_ROLES = ["ceo", "direktur_unit", "manager", "kepala_divisi", "staff"] as const satisfies readonly AppRole[];

export type PositionRole = (typeof POSITION_ROLES)[number];

/** Role bawaan menurut nama jabatan baku; null untuk nama bebas. */
export function defaultPositionRole(name: string): PositionRole | null {
  switch (name.trim().toLowerCase()) {
    case "ceo": return "ceo";
    case "direktur":
    case "mudir": return "direktur_unit";
    case "manager": return "manager";
    case "kepala divisi":
    case "koordinator": return "kepala_divisi";
    case "staff":
    case "notulis": return "staff"; // Notulis: jabatan dengan hak akses Staff; penunjukan notulis tetap per rapat
    default: return null;
  }
}

/** Role akun cocok dengan role jabatan: sama, atau Notulis/Pimpinan Rapat (peran per rapat) memegang jabatan setara Staff. Super Admin tidak diikat. */
export function positionRoleMatches(account: AppRole, position: AppRole): boolean {
  return account === "super_admin" || account === position || ((account === "notulis" || account === "pimpinan_rapat") && position === "staff");
}

export const roleLabel = (role: AppRole): string => ROLE_LABELS[role];

export type NodePositionRow = { nodeId: string; positionId: string; role: PositionRole };

/** Jabatan yang boleh dipilih untuk sebuah node. Tanpa data (tabel belum ada) semua jabatan boleh, seperti sebelumnya. */
export function positionsForNode<T extends { id: string }>(positions: T[], rows: NodePositionRow[] | null, nodeId: string): T[] {
  if (!rows) return positions;
  if (!nodeId) return [];

  const allowed = new Set(rows.filter((r) => r.nodeId === nodeId).map((r) => r.positionId));

  return positions.filter((p) => allowed.has(p.id));
}
