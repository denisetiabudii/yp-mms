/** Hitungan untuk Dasbor Admin. Murni: hanya akun dan struktur, tidak pernah isi rapat. */
import { buildAccessTree, type TreeInput } from "@/lib/access-tree";
import { deriveUserStatus, type UserRow } from "@/lib/users-db";

export type AccountSummary = { total: number; active: number; invited: number; inactive: number; unassigned: number };

type Account = Pick<UserRow, "id" | "role" | "is_active" | "invited_at" | "password_set">;

export function summarizeAccounts(accounts: readonly Account[], assigned: ReadonlySet<string>): AccountSummary {
  const summary: AccountSummary = { total: accounts.length, active: 0, invited: 0, inactive: 0, unassigned: 0 };

  for (const account of accounts) {
    const status = deriveUserStatus(account);

    if (!account.is_active) summary.inactive += 1;
    else if (status === "Diundang") summary.invited += 1;
    else summary.active += 1;

    // Super Admin memang tidak memegang jabatan, jadi tidak dihitung "tanpa penugasan".
    if (account.is_active && account.role !== "super_admin" && !assigned.has(account.id)) summary.unassigned += 1;
  }

  return summary;
}

export type NodeWarning = { id: string; name: string; warnings: string[] };

/** Unit aktif yang susunan hak aksesnya perlu dibereskan (peringatan yang sama dengan Pohon Hak Akses). */
export function nodesWithWarnings(input: TreeInput): NodeWarning[] {
  const tree = buildAccessTree(input);

  return input.nodes
    .filter((node) => node.isActive)
    .map((node) => ({ id: node.id, name: node.name, warnings: tree.detail(node.id)?.warnings ?? [] }))
    .filter((node) => node.warnings.length > 0);
}
