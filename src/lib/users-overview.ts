/**
 * Tampilan awal Pengguna dan Hak Akses: admin memilih SATU unit (atau Grup, Super Admin, belum ditugaskan), lalu daftar pengguna hanya memuat isi pilihan itu supaya
 * tidak tercampur. Murni (tanpa akses data) agar dipakai Produksi dan Demo dan mudah diuji. Daftar kartu dibangun dari data organisasi yang HIDUP, jadi unit baru
 * otomatis mendapat kartu.
 */
export type OverviewNode = { id: string; parentId: string | null; kind: "grup" | "unit" | "departemen" | "divisi"; name: string; code: string | null; isActive: boolean };
export type OverviewUser = {
  id: string;
  name: string;
  role: string;
  /** "Aktif", "Nonaktif", "Diundang", dan sejenisnya. */
  status: string;
  assignments: { orgNodeId: string; positionId: string }[];
};

export type OverviewInput = {
  nodes: OverviewNode[];
  users: OverviewUser[];
  positionNames: ReadonlyMap<string, string>;
  /** Super Admin Unit/turunan dan node cakupannya (admin_scopes). */
  scopes: { userId: string; nodeId: string }[];
};

export type OverviewCard = {
  /** Nilai parameter ?unit=: id node, "super-admin", atau "belum-ditugaskan". */
  key: string;
  kind: "grup" | "unit" | "super_admin" | "belum";
  name: string;
  code: string | null;
  isActive: boolean;
  total: number;
  active: number;
  /** Pimpinan yang bertugas langsung di node: nama dan jabatan (paling banyak 3). */
  leaders: { name: string; position: string }[];
  /** Nama Super Admin Unit yang mengurus unit ini; null = diurus Super Admin Grup. */
  unitAdmin: string | null;
  warning: string | null;
};

export const SCOPE_SUPER_ADMIN = "super-admin";
export const SCOPE_UNASSIGNED = "belum-ditugaskan";

const LEADER_ROLES = ["ceo", "direktur_unit"];

function subtree(nodes: readonly OverviewNode[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let grew = true;

  while (grew) {
    grew = false;

    for (const n of nodes) {
      if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) {
        ids.add(n.id);
        grew = true;
      }
    }
  }

  return ids;
}

/** Pengguna yang masuk pilihan. Grup = yang bertugas LANGSUNG di grup (bukan seluruh pohon); unit = unit itu beserta turunannya. */
export function usersInScope(input: OverviewInput, key: string): OverviewUser[] {
  if (key === SCOPE_SUPER_ADMIN) return input.users.filter((u) => u.role === "super_admin");
  if (key === SCOPE_UNASSIGNED) return input.users.filter((u) => u.role !== "super_admin" && u.assignments.length === 0);

  const node = input.nodes.find((n) => n.id === key);

  if (!node) return [];

  const ids = node.kind === "grup" ? new Set([node.id]) : subtree(input.nodes, node.id);

  return input.users.filter((u) => u.role !== "super_admin" && u.assignments.some((a) => ids.has(a.orgNodeId)));
}

/** Kartu pilihan: Grup, setiap unit (urut nama), lalu Super Admin dan Belum ditugaskan bila ada isinya. */
export function buildUnitOverview(input: OverviewInput): OverviewCard[] {
  const scopeAdmin = new Map<string, OverviewUser>();

  for (const s of input.scopes) {
    const admin = input.users.find((u) => u.id === s.userId);

    if (admin && admin.status === "Aktif") scopeAdmin.set(s.nodeId, admin);
  }

  const nodeCard = (node: OverviewNode): OverviewCard => {
    const members = usersInScope(input, node.id);
    const direct = input.users.filter((u) => u.role !== "super_admin" && u.assignments.some((a) => a.orgNodeId === node.id));
    const leaders = direct
      .filter((u) => LEADER_ROLES.includes(u.role) && u.status === "Aktif")
      .slice(0, 3)
      .map((u) => ({ name: u.name, position: u.assignments.filter((a) => a.orgNodeId === node.id).map((a) => input.positionNames.get(a.positionId) ?? "").filter(Boolean).join(", ") }));
    const admin = scopeAdmin.get(node.id);

    return {
      key: node.id,
      kind: node.kind === "grup" ? "grup" : "unit",
      name: node.name,
      code: node.code,
      isActive: node.isActive,
      total: members.length,
      active: members.filter((u) => u.status === "Aktif").length,
      leaders,
      unitAdmin: admin?.name ?? null,
      warning: node.kind !== "grup" && node.isActive && leaders.length === 0 ? "Belum ada Direktur/Mudir aktif di unit ini." : null,
    };
  };

  const group = input.nodes.filter((n) => n.kind === "grup").map(nodeCard);
  const units = input.nodes.filter((n) => n.kind === "unit").map(nodeCard).sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name, "id"));
  const extra: OverviewCard[] = [];
  const admins = usersInScope(input, SCOPE_SUPER_ADMIN);
  const none = usersInScope(input, SCOPE_UNASSIGNED);

  if (admins.length > 0) extra.push({ key: SCOPE_SUPER_ADMIN, kind: "super_admin", name: "Super Admin", code: null, isActive: true, total: admins.length, active: admins.filter((u) => u.status === "Aktif").length, leaders: [], unitAdmin: null, warning: null });
  if (none.length > 0) extra.push({ key: SCOPE_UNASSIGNED, kind: "belum", name: "Belum ditugaskan", code: null, isActive: true, total: none.length, active: none.filter((u) => u.status === "Aktif").length, leaders: [], unitAdmin: null, warning: "Akun tanpa penugasan tidak melihat data apa pun sampai ditugaskan." });

  return [...group, ...units, ...extra];
}

/** Judul tampilan untuk kunci pilihan; null bila kunci tidak dikenal. */
export function scopeTitle(input: OverviewInput, key: string): string | null {
  if (key === SCOPE_SUPER_ADMIN) return "Super Admin";
  if (key === SCOPE_UNASSIGNED) return "Belum ditugaskan";

  const node = input.nodes.find((n) => n.id === key);

  return node ? (node.kind === "grup" ? `${node.name} (tingkat grup)` : node.name) : null;
}
