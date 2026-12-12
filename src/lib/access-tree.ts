import { ROLE_LABELS, type AppRole } from "@/lib/auth/roles";

/**
 * Pohon Hak Akses: ringkasan visual per node organisasi (grup sampai divisi) untuk Super Admin. Murni (tanpa akses data) agar dipakai Produksi dan Demo
 * dan mudah diuji. Aturan di sini MENJELASKAN aturan yang ditegakkan database; bukan sumber hak akses.
 */
export type TreeNode = { id: string; parentId: string | null; kind: "grup" | "unit" | "departemen" | "divisi"; name: string; code: string | null; isActive: boolean; adminDepth?: "unit" | "divisi" };
export type TreePerson = { id: string; name: string; role: AppRole; isActive: boolean };
export type TreePosition = { id: string; name: string };
/** Jabatan yang tersedia di sebuah node beserta role yang diberikannya (node_positions). */
export type TreeNodePosition = { nodeId: string; positionId: string; role: AppRole };
export type TreeAssignment = { userId: string; nodeId: string; positionId: string };
/** Super Admin Unit/turunan dan node cakupannya (admin_scopes). */
export type TreeScope = { userId: string; nodeId: string };

export type TreeInput = {
  nodes: TreeNode[];
  people: TreePerson[];
  positions: TreePosition[];
  nodePositions: TreeNodePosition[];
  assignments: TreeAssignment[];
  scopes: TreeScope[];
};

export const KIND_LABEL: Record<TreeNode["kind"], string> = { grup: "Grup", unit: "Unit", departemen: "Departemen", divisi: "Divisi" };

/** Role yang berwenang atas node dan turunannya (hak turun ke anak). */
const AUTHORITY: readonly AppRole[] = ["ceo", "direktur_unit", "manager", "kepala_divisi"];
const MANAGE: readonly AppRole[] = ["direktur_unit", "manager", "kepala_divisi"];

export type Holder = { person: TreePerson; positionName: string; role: AppRole; fromNode?: string };

export type NodeDetail = {
  node: TreeNode;
  path: string[];
  /** Jabatan di node ini beserta pemegangnya. */
  positions: { positionId: string; positionName: string; role: AppRole; holders: TreePerson[] }[];
  /** Penugasan langsung di node ini. */
  direct: Holder[];
  /** Pemegang wewenang di node induk yang haknya turun ke node ini. */
  inherited: Holder[];
  /** Yang dapat melihat rapat Internal di node ini (langsung dan turunan wewenang). */
  canViewInternal: Holder[];
  /** Yang layak mengelola rapat di node ini. */
  canManage: Holder[];
  /** Pengurus administrasi: Super Admin terdekat ke atas; null = Super Admin Grup. */
  admin: { kind: "unit" | "grup"; name: string; node: string | null };
  /** Penyetuju perubahan hak akses di node ini menurut kewenangan: Direktur/Mudir yang cakupannya meliputi node; selain itu CEO atau wakilnya. */
  approvers: { directors: TreePerson[]; escalatesToCeo: boolean };
  warnings: string[];
};

export function buildAccessTree(input: TreeInput) {
  const byId = new Map(input.nodes.map((n) => [n.id, n]));
  const people = new Map(input.people.map((p) => [p.id, p]));
  const positionName = new Map(input.positions.map((p) => [p.id, p.name]));
  const roleAt = new Map(input.nodePositions.map((r) => [`${r.nodeId}|${r.positionId}`, r.role]));

  const children = new Map<string | null, TreeNode[]>();

  for (const n of input.nodes) children.set(n.parentId, [...(children.get(n.parentId) ?? []), n]);

  const ancestors = (id: string): TreeNode[] => {
    const out: TreeNode[] = [];
    const seen = new Set<string>();
    let cur = byId.get(id);

    while (cur && cur.parentId && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.parentId);
      if (cur) out.push(cur);
    }

    return out;
  };

  const holder = (a: TreeAssignment, fromNode?: string): Holder | null => {
    const person = people.get(a.userId);

    if (!person) return null;

    // Role penugasan: jabatan node bila ada; bila belum ada (data lama) role akun.
    const role = roleAt.get(`${a.nodeId}|${a.positionId}`) ?? person.role;

    return { person, positionName: positionName.get(a.positionId) ?? "—", role, fromNode };
  };

  const activeFirst = (list: Holder[]) => [...list].sort((a, b) => Number(b.person.isActive) - Number(a.person.isActive) || a.person.name.localeCompare(b.person.name, "id"));

  function detail(nodeId: string): NodeDetail | null {
    const node = byId.get(nodeId);

    if (!node) return null;

    const up = ancestors(nodeId);
    const direct = activeFirst(input.assignments.filter((a) => a.nodeId === nodeId).map((a) => holder(a)).filter((h): h is Holder => !!h));
    const inherited = activeFirst(
      up.flatMap((anc) => input.assignments.filter((a) => a.nodeId === anc.id).map((a) => holder(a, anc.name))).filter((h): h is Holder => !!h && AUTHORITY.includes(h.role)),
    );

    const positions = input.nodePositions
      .filter((r) => r.nodeId === nodeId)
      .map((r) => ({
        positionId: r.positionId,
        positionName: positionName.get(r.positionId) ?? "—",
        role: r.role,
        holders: input.assignments.filter((a) => a.nodeId === nodeId && a.positionId === r.positionId).map((a) => people.get(a.userId)).filter((p): p is TreePerson => !!p),
      }))
      .sort((a, b) => a.positionName.localeCompare(b.positionName, "id"));

    const reach = [...direct, ...inherited];
    const canViewInternal = reach.filter((h) => h.person.isActive && AUTHORITY.includes(h.role));
    const canManage = reach.filter((h) => h.person.isActive && MANAGE.includes(h.role));

    // Pengurus administrasi: Super Admin Unit aktif terdekat ke atas (node ini atau induknya).
    const scopeByNode = new Map(input.scopes.filter((s) => people.get(s.userId)?.isActive).map((s) => [s.nodeId, s]));
    const chain = [node, ...up];
    const owner = chain.find((n) => scopeByNode.has(n.id));
    const admin: NodeDetail["admin"] = owner ? { kind: "unit", name: people.get(scopeByNode.get(owner.id)!.userId)?.name ?? "Super Admin Unit", node: owner.name } : { kind: "grup", name: "Super Admin Grup", node: null };

    const directors = [
      ...new Map(
        [...direct, ...inherited]
          .filter((h) => h.person.isActive && h.role === "direktur_unit")
          .map((h) => [h.person.id, h.person]),
      ).values(),
    ];
    const escalatesToCeo = node.kind === "grup" || directors.length === 0;

    const warnings: string[] = [];

    if (!node.isActive) warnings.push("Node ini nonaktif.");
    if (node.kind !== "grup" && directors.length === 0) warnings.push("Belum ada Direktur/Mudir aktif yang berwenang di sini: persetujuan perubahan hak akses naik ke CEO atau wakilnya.");
    if (node.kind !== "grup" && canManage.length === 0) warnings.push("Belum ada pengelola rapat aktif yang berwenang di node ini.");
    if (positions.length === 0 && node.kind !== "grup") warnings.push("Node ini belum punya jabatan; atur di kartu Jabatan per Unit.");
    for (const h of direct) if (!h.person.isActive) warnings.push(`${h.person.name} nonaktif tetapi masih tercatat bertugas di sini.`);

    return {
      node,
      path: [...up.map((n) => n.name).reverse(), node.name],
      positions,
      direct,
      inherited,
      canViewInternal,
      canManage,
      admin,
      approvers: { directors, escalatesToCeo },
      warnings,
    };
  }

  /** Jumlah akun aktif yang bertugas langsung di node dan di seluruh turunannya. */
  function counts(nodeId: string): { direct: number; total: number } {
    const directCount = new Set(input.assignments.filter((a) => a.nodeId === nodeId && people.get(a.userId)?.isActive).map((a) => a.userId));
    const all = new Set(directCount);
    const stack = [...(children.get(nodeId) ?? [])];

    while (stack.length > 0) {
      const n = stack.pop()!;

      for (const a of input.assignments) if (a.nodeId === n.id && people.get(a.userId)?.isActive) all.add(a.userId);
      stack.push(...(children.get(n.id) ?? []));
    }

    return { direct: directCount.size, total: all.size };
  }

  const roots = (children.get(null) ?? []).concat(input.nodes.filter((n) => n.parentId && !byId.has(n.parentId)));

  return { roots, children: (id: string) => (children.get(id) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name, "id")), detail, counts, roleLabel: (r: AppRole) => ROLE_LABELS[r] };
}

/* ------------------------------ Tata letak diagram ------------------------------ */

export const DIAGRAM_BOX = { w: 208, h: 94, gapX: 22, gapY: 54 } as const;

export type DiagramNode = { node: TreeNode; x: number; y: number; w: number; h: number; depth: number; hasChildren: boolean; expanded: boolean };
export type DiagramEdge = { from: string; to: string; x1: number; y1: number; x2: number; y2: number };
export type DiagramLayout = { nodes: DiagramNode[]; edges: DiagramEdge[]; width: number; height: number };

/**
 * Tata letak diagram pohon dari data organisasi yang HIDUP: setiap node anak otomatis mendapat tempat, induk berada di tengah anak-anaknya, dan lebar diagram
 * mengikuti jumlah node. Node yang diciutkan (tidak ada di \`expanded\`) menyembunyikan turunannya. Murni, dipakai Produksi dan Demo, dan mudah diuji.
 */
export function layoutDiagram(model: Pick<ReturnType<typeof buildAccessTree>, "roots" | "children">, expanded: ReadonlySet<string>): DiagramLayout {
  const { w, h, gapX, gapY } = DIAGRAM_BOX;
  const nodes: DiagramNode[] = [];
  const edges: DiagramEdge[] = [];
  const seen = new Set<string>();

  const visible = (n: TreeNode) => (expanded.has(n.id) ? model.children(n.id) : []);
  const widthOf = (n: TreeNode, guard: Set<string>): number => {
    if (guard.has(n.id)) return w;

    const kids = visible(n);

    if (kids.length === 0) return w;

    const next = new Set(guard).add(n.id);

    return Math.max(w, kids.reduce((sum, k) => sum + widthOf(k, next), 0) + gapX * (kids.length - 1));
  };

  const place = (n: TreeNode, left: number, depth: number): { cx: number } => {
    seen.add(n.id);

    const span = widthOf(n, new Set());
    const kids = visible(n).filter((k) => !seen.has(k.id));
    let cursor = left + (span - (kids.length === 0 ? w : kids.reduce((s, k) => s + widthOf(k, new Set([n.id])), 0) + gapX * (kids.length - 1))) / 2;
    const centers: { id: string; cx: number }[] = [];

    for (const k of kids) {
      const kidSpan = widthOf(k, new Set([n.id]));
      const placed = place(k, cursor, depth + 1);

      centers.push({ id: k.id, cx: placed.cx });
      cursor += kidSpan + gapX;
    }

    const cx = centers.length > 0 ? (centers[0].cx + centers[centers.length - 1].cx) / 2 : left + span / 2;
    const y = depth * (h + gapY);

    nodes.push({ node: n, x: cx - w / 2, y, w, h, depth, hasChildren: model.children(n.id).length > 0, expanded: expanded.has(n.id) });

    for (const c of centers) edges.push({ from: n.id, to: c.id, x1: cx, y1: y + h, x2: c.cx, y2: (depth + 1) * (h + gapY) });

    return { cx };
  };

  let left = 0;

  for (const r of model.roots) {
    const span = widthOf(r, new Set());

    place(r, left, 0);
    left += span + gapX;
  }

  const width = Math.max(w, ...nodes.map((n) => n.x + n.w));
  const height = Math.max(h, ...nodes.map((n) => n.y + n.h));

  return { nodes, edges, width, height };
}

/**
 * Keadaan awal diagram: bila pohon besar (lebih dari \`limit\` node), hanya grup dan unit yang terbuka supaya seluruh pohon muat dan terbaca; departemen dan divisi
 * dibuka dengan tombol +. Pohon kecil terbuka seluruhnya. Mengembalikan id node yang DICIUTKAN.
 */
export function defaultCollapsed(model: Pick<ReturnType<typeof buildAccessTree>, "roots" | "children">, total: number, limit = 12): Set<string> {
  const collapsed = new Set<string>();

  if (total <= limit) return collapsed;

  for (const root of model.roots) for (const unit of model.children(root.id)) if (model.children(unit.id).length > 0) collapsed.add(unit.id);

  return collapsed;
}
