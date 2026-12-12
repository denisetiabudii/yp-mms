export type ScopeNodeOption = { id: string; name: string; depth: number; kindLabel: string };

type ScopeSourceNode = { id: string; name: string; kind: string; parentId: string | null; isActive?: boolean; sortOrder?: number };

const KIND_LABEL: Record<string, string> = { unit: "Unit", departemen: "Departemen", divisi: "Divisi", grup: "Grup" };

/**
 * Node di bawah pemilik rapat (departemen/divisi turunan, berurutan dan berjenjang) yang dapat disertakan pada cakupan rapat (Tahap E).
 * Node pemilik sendiri tidak ikut; node nonaktif dilewati.
 */
export function scopeOptionsBelow(nodes: readonly ScopeSourceNode[], ownerId: string): ScopeNodeOption[] {
  const options: ScopeNodeOption[] = [];
  const seen = new Set<string>([ownerId]);
  const walk = (parent: string, depth: number) =>
    nodes
      .filter((n) => n.parentId === parent && n.isActive !== false)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name, "id"))
      .forEach((n) => {
        if (seen.has(n.id)) return;

        seen.add(n.id);
        options.push({ id: n.id, name: n.name, depth, kindLabel: KIND_LABEL[n.kind] ?? n.kind });
        walk(n.id, depth + 1);
      });

  if (ownerId) walk(ownerId, 0);

  return options;
}
