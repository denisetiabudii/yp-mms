/**
 * Lingkup peserta sebuah rapat (murni): orang di node penyelenggara dan bagian di bawahnya, ditambah orang di SEMUA tingkat di
 * atasnya sampai grup (wajib diundang). Rapat tingkat grup mencakup semua unit. Rapat bersama unit lain diajukan ke tingkat grup.
 */
import { subtreeIds, type OrgNodeLite } from "@/domain/org-selection";
import type { MeetingDirectory } from "@/lib/meeting-data/directory";

/** Struktur dari direktori; node atasan diambil dari unit karena tidak semua pembuat rapat melihat node grup. */
export function directoryTree(directory: MeetingDirectory): OrgNodeLite[] {
  const parents = new Map(directory.units.flatMap((u) => (u.parent ? [[u.parent.id, u.parent.name] as const] : [])));

  if (directory.group) parents.set(directory.group.id, directory.group.name);

  return [
    ...[...parents].map(([id, name]) => ({ id, name, kind: "grup", parentId: null })),
    ...directory.units.flatMap((u) => [
      { id: u.id, name: u.name, kind: "unit", parentId: u.parent?.id ?? directory.group?.id ?? null },
      ...u.sub.map((x) => ({ id: x.id, name: x.name, kind: x.kind, parentId: x.parentId ?? u.id })),
    ]),
  ];
}

/** ID orang yang boleh dipilih sebagai peserta. Penyelenggara belum dipilih = semua orang. */
export function participantScope(directory: MeetingDirectory, ownerNodeId: string): Set<string> {
  if (!ownerNodeId) return new Set(directory.people.map((p) => p.id));

  const tree = directoryTree(directory);
  const inside = subtreeIds(tree, ownerNodeId);
  const above = new Set<string>();

  for (let cur = tree.find((n) => n.id === ownerNodeId)?.parentId; cur && !above.has(cur); cur = tree.find((n) => n.id === cur)?.parentId) above.add(cur);

  return new Set(directory.people.filter((p) => (p.orgNodeIds ?? []).some((id) => inside.has(id) || above.has(id))).map((p) => p.id));
}

/**
 * Orang dalam cakupan sebuah rapat (unit penyelenggara beserta turunannya dan tingkat di atasnya), untuk pilihan PIC, pendukung, dan
 * verifikator tindak lanjut. Tanpa rapat, atau bila data penempatan tidak tersedia, daftar tidak disaring.
 */
export function peopleInMeetingScope<T extends { orgNodeIds?: readonly string[] }>(people: readonly T[], nodes: readonly { id: string; parentId?: string | null }[], meetingNodeId: string | undefined): readonly T[] {
  if (!meetingNodeId || !people.some((p) => p.orgNodeIds?.length)) return people;

  const allowed = new Set<string>([meetingNodeId]);

  // Turunan: tambahkan anak sampai tidak ada yang baru.
  for (let grew = true; grew; ) {
    grew = false;
    for (const n of nodes) {
      if (!n.parentId || !allowed.has(n.parentId) || allowed.has(n.id)) continue;
      allowed.add(n.id);
      grew = true;
    }
  }
  // Tingkat di atasnya sampai grup.
  for (let cur = nodes.find((n) => n.id === meetingNodeId)?.parentId; cur; cur = nodes.find((n) => n.id === cur)?.parentId) {
    if (allowed.has(cur)) break;
    allowed.add(cur);
  }

  return people.filter((p) => p.orgNodeIds?.some((id) => allowed.has(id)));
}
