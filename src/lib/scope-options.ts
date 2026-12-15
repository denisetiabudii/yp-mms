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

/** Pilihan di bawah opsi ke-index: yang berurutan sesudahnya dengan kedalaman lebih besar (urutan pilihan berjenjang). */
function descendantsOf(options: readonly ScopeNodeOption[], index: number): ScopeNodeOption[] {
  const out: ScopeNodeOption[] = [];

  for (let i = index + 1; i < options.length && options[i].depth > options[index].depth; i++) out.push(options[i]);

  return out;
}

/** Mencentang sebuah bagian ikut mencentang semua turunannya; melepasnya melepas semua turunannya juga. */
export function toggleScope(options: readonly ScopeNodeOption[], chosen: readonly string[], id: string): string[] {
  const index = options.findIndex((o) => o.id === id);

  if (index < 0) return [...chosen];

  const group = [options[index].id, ...descendantsOf(options, index).map((o) => o.id)];

  return chosen.includes(id) ? chosen.filter((x) => !group.includes(x)) : [...new Set([...chosen, ...group])];
}

/** Semua pilihan sekaligus, atau tidak satu pun bila semuanya sudah terpilih. */
export function toggleAllScope(options: readonly ScopeNodeOption[], chosen: readonly string[]): string[] {
  return options.every((o) => chosen.includes(o.id)) ? [] : options.map((o) => o.id);
}

/** Tulisan pilihan "seluruh": mengikuti jenis tingkat pertama di bawah pemilik (mis. "Seluruh unit dan semua turunannya"). */
export function wholeScopeLabel(options: readonly ScopeNodeOption[]): string {
  const kinds = [...new Set(options.filter((o) => o.depth === 0).map((o) => o.kindLabel.toLowerCase()))];

  return `Seluruh ${kinds.length === 1 ? kinds[0] : "bagian di bawahnya"} dan semua turunannya`;
}
