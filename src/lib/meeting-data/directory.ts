/**
 * Direktori produksi untuk formulir rapat: struktur organisasi (ID node), jenis rapat (kode), dan orang (ID pengguna),
 * semuanya dari database. TANPA Mode Demo, tanpa data dummy, tanpa nama sebagai identitas.
 *
 *  - Struktur organisasi dan jenis rapat dibaca langsung lewat RLS (org_nodes dan meeting_types dapat dibaca pengguna masuk).
 *  - Orang dibaca lewat `assignable_people()`: hanya pengelola rapat, hanya id/nama/jabatan, tanpa batas unit (PD-10
 *    belum diputuskan). Penempatannya (`assignable_people_nodes()`) hanya dipakai untuk mengelompokkan pilihan.
 *
 * Logika murni dan pemuat dipisahkan agar dapat diuji tanpa jaringan. Klien dimasukkan dari pemanggil (server).
 */
import { accountLabel } from "@/lib/account-label";

export type DirectoryOrgRow = { id: string; parent_id: string | null; kind: "grup" | "unit" | "departemen" | "divisi"; name: string; code: string | null; is_active: boolean; sort_order: number | null };
export type DirectoryTypeRow = { code: string; name: string; is_active: boolean; sort_order: number | null };
export type DirectoryPersonRow = { id: string; full_name: string; position_label: string | null };

export type DirectoryUnit = { id: string; name: string; /** Induk unit (grup), untuk menghitung kewajiban pengguna induk pada rapat (Tahap F). Tidak dapat dipilih sebagai penyelenggara. */ parent?: { id: string; name: string }; sub: { id: string; name: string; kind: "departemen" | "divisi"; parentId?: string | null }[] };
export type DirectoryPerson = { id: string; name: string; position: string; orgNodeIds?: string[]; /** CEO: sudah otomatis melihat semua rapat, jadi tidak masuk daftar wajib diundang. */ isCeo?: boolean };
/** Tim/komite (PRD §6): kelompok orang untuk mengundang peserta sekaligus. Tidak memberi hak akses. */
export type DirectoryTeam = { id: string; name: string; memberIds: string[] };
export type MeetingDirectory = { units: DirectoryUnit[]; /** Node (unit, departemen, divisi) yang boleh menjadi penyelenggara rapat bagi pengguna ini (cakupan role pengelolanya). Kosong/undefined = tidak disaring; basis data tetap menegakkan. */ creatableNodes?: string[]; /** Grup induk, hanya bila pengguna boleh membuat rapat tingkat grup (can_create_meeting_at). */ group?: { id: string; name: string }; types: { code: string; name: string }[]; people: DirectoryPerson[]; teams?: DirectoryTeam[] };

/**
 * Pilihan penyelenggara pada formulir rapat, dibatasi pada yang boleh dipakai pengguna: unit yang dirinya atau salah satu turunannya boleh jadi penyelenggara, dan di dalam
 * unit hanya node yang boleh. `keep` (mis. penyelenggara rapat yang sedang diubah) selalu ikut. Tanpa `creatableNodes` tidak ada penyaringan (basis data tetap menegakkan).
 * `unitSelectable` = unit itu sendiri boleh jadi penyelenggara ("Seluruh unit"); bila tidak, pengguna wajib memilih departemen/divisi.
 */
export function organizerChoices(directory: MeetingDirectory, keep: readonly string[] = []) {
  const allowed = directory.creatableNodes ? new Set([...directory.creatableNodes, ...keep.filter(Boolean)]) : null;

  return {
    units: directory.units.filter((u) => !allowed || allowed.has(u.id) || u.sub.some((x) => allowed.has(x.id))),
    subsOf: (unitId: string) => (directory.units.find((u) => u.id === unitId)?.sub ?? []).filter((x) => !allowed || allowed.has(x.id)),
    unitSelectable: (unitId: string) => !allowed || allowed.has(unitId),
  };
}

/** Gabungkan tim dengan anggotanya; anggota yang tidak dapat dipilih pembuat rapat diabaikan (database tetap memeriksa ulang). */
export function buildTeams(teams: readonly { id: string; name: string }[], members: readonly { team_id: string; user_id: string }[], selectable: ReadonlySet<string>): DirectoryTeam[] {
  return teams
    .map((t) => ({ id: t.id, name: t.name, memberIds: members.filter((m) => m.team_id === t.id && selectable.has(m.user_id)).map((m) => m.user_id) }))
    .filter((t) => t.memberIds.length > 0);
}

/** Susun direktori. Node nonaktif dan node grup tidak dapat dipilih; sub-node dikelompokkan ke unit terdekat di atasnya. */
export function buildDirectory(orgRows: readonly DirectoryOrgRow[], typeRows: readonly DirectoryTypeRow[], peopleRows: readonly DirectoryPersonRow[], placements: readonly { user_id: string; org_node_id: string }[] = []): MeetingDirectory {
  const byId = new Map(orgRows.map((n) => [n.id, n]));
  const order = (a: { sort_order: number | null; name: string }, b: { sort_order: number | null; name: string }) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, "id");

  const unitOf = (node: DirectoryOrgRow): string | null => {
    const seen = new Set<string>();

    for (let cur: DirectoryOrgRow | undefined = node; cur && !seen.has(cur.id); cur = cur.parent_id ? byId.get(cur.parent_id) : undefined) {
      if (cur.kind === "unit") return cur.id;
      seen.add(cur.id);
    }

    return null;
  };

  const units = orgRows.filter((n) => n.kind === "unit" && n.is_active).sort(order);

  return {
    units: units.map((u) => ({
      id: u.id,
      name: u.name,
      ...(u.parent_id && byId.get(u.parent_id) ? { parent: { id: u.parent_id, name: byId.get(u.parent_id)!.name } } : {}),
      sub: orgRows
        .filter((n) => (n.kind === "departemen" || n.kind === "divisi") && n.is_active && unitOf(n) === u.id)
        .sort(order)
        .map((n) => ({ id: n.id, name: n.name, kind: n.kind as "departemen" | "divisi", parentId: n.parent_id })),
    })),
    types: typeRows.filter((t) => t.is_active).sort(order as never).map((t) => ({ code: t.code, name: t.name })),
    people: peopleRows.map((p) => ({ id: p.id, name: p.full_name, position: p.position_label ?? "", orgNodeIds: placements.filter((x) => x.user_id === p.id).map((x) => x.org_node_id) })),
  };
}

/** Nama yang sama untuk beberapa orang dibedakan lewat jabatan (identitas tetap ID, bukan nama). */
export function labelPeople(people: readonly DirectoryPerson[]): { id: string; label: string }[] {
  // Setiap pilihan menyebut jabatan dan penempatan (keputusan pemilik 2026-12-10).
  return people.map((p) => ({ id: p.id, label: accountLabel(p.name, p.position) }));
}

export type DirectoryFailure = "not_enabled" | "forbidden" | "error";

type DbError = { code?: string; message?: string } | null | undefined;

/** "Belum diaktifkan" = objek database modul rapat belum ada (migrasi belum diterapkan); BUKAN kegagalan sementara. */
export function classifyDirectoryError(error: DbError): DirectoryFailure {
  switch (error?.code) {
    case "42P01": // undefined_table
    case "42883": // undefined_function
    case "PGRST202": // PostgREST: fungsi tidak ditemukan
    case "PGRST205": // PostgREST: tabel tidak ditemukan
      return "not_enabled";
    case "42501":
      return "forbidden";
    default:
      return "error";
  }
}

export const DIRECTORY_FAILURE_MESSAGE: Record<DirectoryFailure, string> = {
  not_enabled: "Modul rapat database belum diaktifkan di lingkungan ini.",
  forbidden: "Anda tidak berwenang membuat rapat.",
  error: "Direktori tidak dapat dimuat. Coba lagi.",
};

export type DirectoryResult = { ok: true; directory: MeetingDirectory } | { ok: false; reason: DirectoryFailure };

type Res<T> = { data: T | null; error: DbError };

/** Bentuk minimal klien Supabase yang dipakai; klien sungguhan dan tiruan uji sama-sama memenuhinya. */
export interface DirectoryClient {
  from(table: string): { select(columns: string): PromiseLike<Res<unknown[]>> };
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Res<unknown>>;
}

export async function loadMeetingDirectory(client: DirectoryClient): Promise<DirectoryResult> {
  const [org, types, people, placements, teams, members, scope] = await Promise.all([
    client.from("org_nodes").select("id, parent_id, kind, name, code, is_active, sort_order"),
    client.from("meeting_types").select("code, name, is_active, sort_order"),
    client.rpc("assignable_people"),
    client.rpc("assignable_people_nodes"),
    client.from("teams").select("id, name"),
    client.from("team_members").select("team_id, user_id"),
    // Cakupan role pengelola pengguna: hanya node ini yang dapat menjadi penyelenggara rapat (can_create_meeting_at memakai cakupan yang sama).
    client.rpc("my_role_scope", { p_roles: ["direktur_unit", "manager", "kepala_divisi"] }),
  ]);

  // Prioritas galat: "belum diaktifkan" mengalahkan yang lain; lalu "tidak berwenang"; lalu galat umum.
  const failures = [org.error, types.error, people.error].filter(Boolean).map(classifyDirectoryError);

  for (const reason of ["not_enabled", "forbidden", "error"] as const) if (failures.includes(reason)) return { ok: false, reason };

  // Penempatan hanya untuk pengelompokan: bila belum tersedia, orang tetap dapat dipilih tanpa kelompok.
  const nodes = placements.error ? [] : ((placements.data ?? []) as { user_id: string; org_node_id: string }[]);

  // Akun CEO: bila fungsinya belum ada (migrasi belum diterapkan) tidak ada yang ditandai.
  const ceo = await Promise.resolve(client.rpc("meeting_ceo_ids")).then((r) => r, () => null);
  const ceoIds = new Set(ceo && !ceo.error && Array.isArray(ceo.data) ? (ceo.data as unknown[]).filter((id): id is string => typeof id === "string") : []);
  const built = buildDirectory((org.data ?? []) as DirectoryOrgRow[], (types.data ?? []) as DirectoryTypeRow[], (people.data ?? []) as DirectoryPersonRow[], nodes);
  const directory = ceoIds.size ? { ...built, people: built.people.map((p) => (ceoIds.has(p.id) ? { ...p, isCeo: true } : p)) } : built;
  // Tim hanya kemudahan memilih: bila belum tersedia (migrasi belum diterapkan), formulir tetap berjalan tanpa tim.
  const teamList = teams.error || members.error ? [] : buildTeams((teams.data ?? []) as { id: string; name: string }[], (members.data ?? []) as { team_id: string; user_id: string }[], new Set(directory.people.map((p) => p.id)));

  // Rapat tingkat grup: hanya ditawarkan bila pengguna berwenang membuatnya (role pengelola yang bertugas di grup). Basis data tetap memeriksa ulang.
  const groupRow = ((org.data ?? []) as DirectoryOrgRow[]).find((n) => n.kind === "grup" && n.is_active);
  const groupAllowed = groupRow ? await client.rpc("can_create_meeting_at", { p_node: groupRow.id }) : null;
  const known = new Set(((org.data ?? []) as DirectoryOrgRow[]).filter((n) => n.kind !== "grup" && n.is_active).map((n) => n.id));
  const creatable = !scope.error && Array.isArray(scope.data) ? (scope.data as unknown[]).filter((id): id is string => typeof id === "string" && known.has(id)) : undefined;
  const withScope = creatable ? { ...directory, creatableNodes: creatable } : directory;
  const withGroup = groupRow && groupAllowed && !groupAllowed.error && groupAllowed.data === true ? { ...withScope, group: { id: groupRow.id, name: groupRow.name } } : withScope;

  return { ok: true, directory: teamList.length ? { ...withGroup, teams: teamList } : withGroup };
}
