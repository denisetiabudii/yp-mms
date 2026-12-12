/**
 * Pemilihan orang berdasarkan struktur organisasi (fungsi murni, adapter-netral).
 *
 * Struktur: Unit -> Departemen -> Divisi -> Pengguna (PRD bagian 6: penugasan melalui tabel keanggotaan, satu
 * pengguna dapat memiliki beberapa penugasan). Sebuah rapat dimiliki SATU node (PRD bagian 7 "memilih
 * unit/departemen"; tabel meetings.org_node_id tunggal), sehingga rapat lintas unit TIDAK didukung.
 *
 * Aturan yang dipakai (hanya yang terdokumentasi): orang yang dapat dipilih untuk sebuah rapat adalah pengguna
 * yang ditugaskan pada unit rapat atau turunannya (departemen/divisi). PRD tidak membatasi pimpinan/notulis
 * berdasarkan role, jadi tidak ada penyaringan role di sini (lihat laporan: keputusan yang menunggu persetujuan).
 *
 * Ini bantuan tampilan dan validasi domain; penegakan produksi tetap di Server Action dan RLS.
 */

export type OrgNodeLite = { id: string; name: string; kind: string; parentId: string | null };
export type PersonLite = { id: string; name: string; position: string; orgNodeIds: readonly string[] };

export type OrgGroup = {
  nodeId: string;
  /** Nama node (mis. "Fundraising"). Node unit sendiri dilabeli "Langsung di unit". */
  label: string;
  kind: string;
  depth: number;
  people: PersonLite[];
};

/** Node + seluruh turunannya. Aman terhadap siklus. */
export function subtreeIds(nodes: readonly OrgNodeLite[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let grew = true;

  while (grew) {
    grew = false;

    for (const node of nodes) {
      if (node.parentId && ids.has(node.parentId) && !ids.has(node.id)) {
        ids.add(node.id);
        grew = true;
      }
    }
  }

  return ids;
}

/** Pengguna yang ditugaskan pada unit atau turunannya. Unit kosong = tidak ada (tidak ada daftar global). */
export function eligiblePeople(nodes: readonly OrgNodeLite[], people: readonly PersonLite[], unitId: string): PersonLite[] {
  if (!unitId) return [];

  const scope = subtreeIds(nodes, unitId);

  return people.filter((p) => p.orgNodeIds.some((id) => scope.has(id)));
}

/**
 * Kelompok untuk akordeon: unit (penugasan langsung), lalu tiap departemen/divisi menurut urutan pohon.
 * Seorang pengguna muncul tepat satu kali (pada penugasan pertamanya dalam urutan pohon) agar tidak dobel.
 * Kelompok kosong dibuang.
 */
export function groupPeopleByOrg(nodes: readonly OrgNodeLite[], people: readonly PersonLite[], unitId: string): OrgGroup[] {
  if (!unitId) return [];

  const scope = subtreeIds(nodes, unitId);
  const placed = new Set<string>();
  const groups: OrgGroup[] = [];

  const visit = (nodeId: string, depth: number) => {
    const node = nodes.find((n) => n.id === nodeId);

    if (!node) return;

    const members = people.filter((p) => !placed.has(p.id) && p.orgNodeIds.includes(nodeId));

    members.forEach((p) => placed.add(p.id));

    if (members.length > 0) {
      groups.push({ nodeId, label: nodeId === unitId ? "Langsung di unit" : node.name, kind: node.kind, depth, people: members.sort((a, b) => a.name.localeCompare(b.name, "id")) });
    }

    for (const child of nodes.filter((n) => n.parentId === nodeId && scope.has(n.id))) visit(child.id, depth + 1);
  };

  visit(unitId, 0);

  return groups;
}

/**
 * Semua pengguna dikelompokkan menurut organisasi: unit yang dipilih lebih dulu, lalu unit lain, lalu orang tanpa
 * penugasan di bawah unit mana pun (mis. pimpinan grup). Dipakai karena PRD tidak membatasi peserta pada unit rapat.
 * Seorang pengguna muncul tepat satu kali.
 */
export function groupAllPeopleByOrg(nodes: readonly OrgNodeLite[], people: readonly PersonLite[], preferredUnitId: string): OrgGroup[] {
  const units = nodes.filter((n) => n.kind === "unit");
  const ordered = [...units.filter((u) => u.id === preferredUnitId), ...units.filter((u) => u.id !== preferredUnitId)];
  const groups: OrgGroup[] = [];
  const placed = new Set<string>();

  for (const unit of ordered) {
    const remaining = people.filter((p) => !placed.has(p.id));

    for (const group of groupPeopleByOrg(nodes, remaining, unit.id)) {
      group.people.forEach((p) => placed.add(p.id));
      groups.push(unit.id === preferredUnitId ? group : { ...group, label: `${unit.name} · ${group.label}` });
    }
  }

  const rest = people.filter((p) => !placed.has(p.id));

  if (rest.length > 0) {
    // Rapat tingkat grup (penyelenggara bukan unit mana pun): orang yang bertugas di grup tampil PERTAMA, bukan di ujung daftar.
    const groupLevel = !!preferredUnitId && !units.some((u) => u.id === preferredUnitId);
    const bucket: OrgGroup = { nodeId: "tanpa-unit", label: groupLevel ? "Tingkat grup (pimpinan grup)" : "Di luar unit (mis. pimpinan grup)", kind: "", depth: 0, people: [...rest].sort((a, b) => a.name.localeCompare(b.name, "id")) };

    if (groupLevel) groups.unshift(bucket);
    else groups.push(bucket);
  }

  return groups;
}

/** Pilihan yang masih sah dan yang gugur setelah unit berubah. Menjaga urutan dan membuang duplikat. */
export function reconcileSelection(ids: readonly string[], eligibleIds: ReadonlySet<string>): { kept: string[]; removed: string[] } {
  const kept: string[] = [];
  const removed: string[] = [];

  for (const id of new Set(ids)) (eligibleIds.has(id) ? kept : removed).push(id);

  return { kept, removed };
}

/**
 * Kewajiban menyertakan pengguna dari INDUK node pemilik rapat (Tahap F; padanan meeting_parent_quorum di database): minimal tiga, atau semua yang ada
 * bila kurang dari tiga. null bila tidak ada kewajiban (rapat tanpa induk, atau induk tanpa pengguna). Hanya bantuan tampilan; database dan perintah domain
 * menegakkannya. `involvedIds` = peserta, pimpinan, notulis, dan moderator.
 */
export function parentQuorumFor(
  nodes: readonly OrgNodeLite[],
  people: readonly PersonLite[],
  ownerNodeId: string,
  involvedIds: readonly string[],
): { parentName: string; required: number; included: number; missingIds: string[] } | null {
  const owner = nodes.find((n) => n.id === ownerNodeId);
  const parent = owner?.parentId ? nodes.find((n) => n.id === owner.parentId) : undefined;

  if (!parent) return null;

  const users = people.filter((p) => p.orgNodeIds.includes(parent.id));

  if (users.length === 0) return null;

  const have = new Set(involvedIds);

  return {
    parentName: parent.name,
    required: Math.min(3, users.length),
    included: users.filter((p) => have.has(p.id)).length,
    missingIds: users.filter((p) => !have.has(p.id)).map((p) => p.id),
  };
}
