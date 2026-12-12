/**
 * Jabatan per node organisasi di Demo (Tahap A); padanan tabel node_positions di Produksi (migrasi 20270103000000).
 * Tanpa data tersimpan, turunkan dari struktur dan penugasan yang ada (seperti pengisian awal migrasi); setelah Super Admin
 * mengubah sesuatu, daftar disimpan utuh di db.nodePositions.
 */

import type { AppRole, DemoDb, NodePositionRec, OrgKind } from "@/domain/types";
import { defaultPositionRole, positionRoleMatches, POSITION_ROLES, type PositionRole } from "@/lib/node-positions";

const BY_KIND: Record<OrgKind, string[]> = {
  grup: ["ceo", "direktur", "manager", "kepala divisi", "koordinator", "staff", "notulis"],
  unit: ["direktur", "mudir", "manager", "kepala divisi", "koordinator", "staff", "notulis"],
  departemen: ["manager", "kepala divisi", "koordinator", "staff", "notulis"],
  divisi: ["kepala divisi", "koordinator", "staff", "notulis"],
};

const RANK: Record<PositionRole, number> = { ceo: 1, direktur_unit: 2, manager: 3, kepala_divisi: 4, staff: 5 };

/** Jabatan bawaan sebuah node menurut tingkatnya. */
export function defaultsForNode(db: DemoDb, nodeId: string): NodePositionRec[] {
  const node = db.orgNodes.find((n) => n.id === nodeId);

  if (!node) return [];

  return db.positions
    .filter((p) => BY_KIND[node.kind].includes(p.name.trim().toLowerCase()))
    .flatMap((p) => {
      const role = defaultPositionRole(p.name);

      return role ? [{ orgNodeId: node.id, positionId: p.id, role }] : [];
    });
}

/** Daftar jabatan per node yang berlaku: tersimpan, atau turunan dari bawaan + pasangan (node, jabatan) yang sudah dipegang. */
export function nodePositionsOf(db: DemoDb): NodePositionRec[] {
  if (db.nodePositions) return db.nodePositions;

  const rows = new Map<string, NodePositionRec>();

  for (const node of db.orgNodes) for (const r of defaultsForNode(db, node.id)) rows.set(`${r.orgNodeId}|${r.positionId}`, r);

  const held = new Map<string, number>();

  for (const a of db.assignments) {
    const profile = db.profiles.find((p) => p.id === a.userId);

    if (!profile || profile.role === "super_admin") continue;

    const role: PositionRole = (POSITION_ROLES as readonly string[]).includes(profile.role) ? (profile.role as PositionRole) : "staff";
    const key = `${a.orgNodeId}|${a.positionId}`;

    held.set(key, Math.min(held.get(key) ?? 9, RANK[role]));
  }

  for (const [key, rank] of held) {
    if (rows.has(key)) continue;

    const [orgNodeId, positionId] = key.split("|");

    rows.set(key, { orgNodeId, positionId, role: POSITION_ROLES.find((r) => RANK[r] === rank)! });
  }

  return [...rows.values()];
}

export type AssignmentMismatch = { userId: string; accountRole: AppRole; orgNodeId: string; positionId: string; positionRole: AppRole };

/** Penugasan yang role akunnya tidak cocok dengan role jabatannya (padanan admin_assignment_mismatches). */
export function assignmentMismatches(db: DemoDb): AssignmentMismatch[] {
  const rows = nodePositionsOf(db);

  return db.assignments.flatMap((a) => {
    const profile = db.profiles.find((p) => p.id === a.userId);
    const row = rows.find((r) => r.orgNodeId === a.orgNodeId && r.positionId === a.positionId);

    return profile && row && !positionRoleMatches(profile.role, row.role)
      ? [{ userId: profile.id, accountRole: profile.role, orgNodeId: a.orgNodeId, positionId: a.positionId, positionRole: row.role }]
      : [];
  });
}

/** Role akun menurut jabatannya (padanan derived_account_role): yang tertinggi di antara jabatan yang dipegang; null tanpa penugasan. */
export function derivedAccountRole(db: DemoDb, userId: string): PositionRole | null {
  const rows = nodePositionsOf(db);
  const roles = db.assignments
    .filter((a) => a.userId === userId)
    .flatMap((a) => rows.filter((r) => r.orgNodeId === a.orgNodeId && r.positionId === a.positionId).map((r) => r.role));

  return POSITION_ROLES.find((r) => roles.includes(r)) ?? null;
}

/** Perlu diselaraskan (padanan resync_account_role)? Super Admin tidak diturunkan; Notulis/Pimpinan Rapat lama pada jabatan setara Staff dibiarkan. */
export function roleToAlign(db: DemoDb, userId: string): PositionRole | null {
  const profile = db.profiles.find((p) => p.id === userId);
  const derived = derivedAccountRole(db, userId);

  if (!profile || !derived || profile.role === "super_admin" || profile.role === derived) return null;
  if ((profile.role === "notulis" || profile.role === "pimpinan_rapat") && derived === "staff") return null;

  return derived;
}
