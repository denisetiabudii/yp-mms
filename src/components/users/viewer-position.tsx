type Node = { id: string; parentId: string | null; kind: string; name: string; isActive: boolean };

/** Menjelaskan posisi admin yang sedang melihat pohon: unit mana dan apa saja cakupannya. */
export function ViewerPosition({ nodes, scopeNodeId, unitAdmins }: {
  nodes: readonly Node[];
  /** null = Super Admin Grup. */
  scopeNodeId: string | null;
  /** Node yang diurus Super Admin Unit sendiri. */
  unitAdmins: readonly string[];
}) {
  const under = (root: string): Node[] => {
    const out: Node[] = [];
    const queue = [root];

    while (queue.length) {
      const id = queue.shift()!;

      for (const n of nodes) if (n.parentId === id && n.isActive) { out.push(n); queue.push(n.id); }
    }

    return out;
  };
  const scope = nodes.find((n) => n.id === scopeNodeId);
  const below = scope ? under(scope.id) : [];
  const delegated = nodes.filter((n) => unitAdmins.includes(n.id)).map((n) => n.name);

  return (
    <div role="note" className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
      {scopeNodeId ? (
        <>
          <p><strong>Posisi Anda: Super Admin Unit · {scope?.name ?? "unit Anda"}</strong></p>
          <p className="mt-0.5 text-xs">
            Cakupan Anda: {scope?.name ?? "unit Anda"}{below.length ? ` beserta ${below.length} bagian di bawahnya (${below.map((n) => n.name).join(", ")})` : " (tanpa bagian di bawahnya)"}. Di luar itu bukan wewenang Anda.
          </p>
        </>
      ) : (
        <>
          <p><strong>Posisi Anda: Super Admin Grup</strong></p>
          <p className="mt-0.5 text-xs">Cakupan Anda: seluruh organisasi.{delegated.length ? ` Penugasan di ${delegated.join(", ")} diatur Super Admin unitnya sendiri.` : " Belum ada unit yang punya Super Admin sendiri."}</p>
        </>
      )}
    </div>
  );
}
