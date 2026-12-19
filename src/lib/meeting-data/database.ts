/**
 * Pembaca rapat produksi berbasis database (PostgreSQL). Baris yang boleh dilihat ditentukan RLS (`can_view_meeting`,
 * migrasi 20261116000000), bukan kode ini: pembaca hanya meminta tabel lewat klien yang membawa sesi pengguna.
 * Nama orang diambil lewat `visible_people()` (migrasi 20261118000000) yang hanya memuat orang pada rapat yang boleh dilihat.
 *
 * Bergantung pada migrasi 8 dan 10 (BELUM diterapkan). Klien dimasukkan dari pemanggil (server.ts) sehingga modul ini
 * tidak mengimpor pustaka Supabase apa pun: yang dibutuhkan hanya antarmuka kecil `ReaderClient` (portabilitas).
 *
 * Tidak memakai dan tidak meniru struktur state Mode Demo. Tidak mengimpor modul prototipe atau data dummy.
 */

import type { Classification, Meeting, MeetingMode, MeetingStatus } from "@/lib/meeting-data/model";
import type { MeetingDetail, MeetingQueries } from "@/lib/meeting-data/types";
import { LIST_MAX, listWindowStart } from "@/lib/meeting-data/window";

type DbError = { code?: string; message?: string } | null | undefined;
type Res<T> = { data: T | null; error: DbError };

export interface ReaderClient {
  from(table: string): {
    select(columns: string): PromiseLike<Res<unknown[]>> & {
      order(column: string, options?: { ascending?: boolean }): PromiseLike<Res<unknown[]>>;
      eq(column: string, value: string): { maybeSingle(): PromiseLike<Res<unknown>> };
      in(column: string, values: string[]): PromiseLike<Res<unknown[]>>;
      gte(column: string, value: string): { order(column: string, options?: { ascending?: boolean }): { limit(count: number): PromiseLike<Res<unknown[]>> } };
    };
  };
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Res<unknown>>;
}

export const MEETING_SELECT =
  "id, meeting_number, title, purpose, org_node_id, classification, status, mode, location, meeting_url, starts_at, ends_at, leader_id, notetaker_id, moderator_id, created_by, row_version, " +
  "meeting_types(code, name), meeting_participants(user_id, attendance_status, absence_note, attendance_confirmed_at), meeting_agendas(position, topic, owner_id, duration_minutes)";

export type MeetingRow = {
  id: string;
  meeting_number: string | null;
  title: string;
  purpose: string | null;
  org_node_id: string;
  classification: "umum" | "internal" | "rahasia";
  status: "dijadwalkan" | "berlangsung" | "selesai" | "dibatalkan";
  mode: "luring" | "daring" | "hibrida";
  location: string | null;
  meeting_url: string | null;
  starts_at: string;
  /** null = "Sampai Selesai". */
  ends_at: string | null;
  leader_id: string;
  notetaker_id: string | null;
  moderator_id: string | null;
  created_by?: string | null;
  row_version: number;
  meeting_types: { code: string; name?: string } | null;
  meeting_participants: { user_id: string; attendance_status: string; absence_note?: string | null; attendance_confirmed_at?: string | null }[];
  meeting_agendas: { position: number; topic: string; owner_id: string | null; duration_minutes: number | null }[];
};

export type OrgRow = { id: string; parent_id: string | null; kind: string; name?: string; code?: string | null };
export type PersonName = { id: string; full_name: string; position_label: string | null };

const STATUS: Record<MeetingRow["status"], MeetingStatus> = { dijadwalkan: "Dijadwalkan", berlangsung: "Berlangsung", selesai: "Selesai", dibatalkan: "Dibatalkan" };
const CLASS: Record<MeetingRow["classification"], Classification> = { umum: "Umum", internal: "Internal", rahasia: "Rahasia" };
const MODE: Record<MeetingRow["mode"], MeetingMode> = { luring: "Luring", daring: "Daring", hibrida: "Hibrida" };
const UNKNOWN_NAME = "(nama tidak tersedia)";

/** Tanggal dan jam dinding WIB dari waktu tersimpan (timestamptz). Tidak pernah memakai zona perangkat atau server. */
export function wibDateTime(iso: string): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );

  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Unit terdekat di atas (atau pada) node; departemen/divisi menjadi `departmentId`. */
export function unitAndDepartment(orgNodeId: string, orgRows: readonly OrgRow[]): { unitId: string; departmentId?: string } {
  const byId = new Map(orgRows.map((n) => [n.id, n]));
  const start = byId.get(orgNodeId);

  if (!start) return { unitId: orgNodeId };
  if (start.kind === "unit") return { unitId: start.id };

  const seen = new Set<string>();

  for (let cur = start.parent_id ? byId.get(start.parent_id) : undefined; cur && !seen.has(cur.id); cur = cur.parent_id ? byId.get(cur.parent_id) : undefined) {
    if (cur.kind === "unit") return { unitId: cur.id, departmentId: start.id };
    seen.add(cur.id);
  }

  return { unitId: orgNodeId };
}

/**
 * Petakan satu baris database ke model UI. Modul notulen dan tindak lanjut belum ada di database sehingga status notulen
 * "Belum dibuat" dan jumlah 0 adalah keadaan sebenarnya, bukan data karangan.
 */
export function mapMeetingRow(row: MeetingRow, names: ReadonlyMap<string, PersonName>, orgRows: readonly OrgRow[]): Meeting {
  const name = (id: string | null) => (id ? (names.get(id)?.full_name ?? UNKNOWN_NAME) : "");
  const start = wibDateTime(row.starts_at);
  const end = row.ends_at ? wibDateTime(row.ends_at).time : "";
  const unit = unitAndDepartment(row.org_node_id, orgRows);
  const orgName = (id?: string) => orgRows.find((n) => n.id === id)?.name;
  const agenda = [...(row.meeting_agendas ?? [])].sort((a, b) => a.position - b.position);

  return {
    id: row.id,
    number: row.meeting_number ?? "",
    title: row.title,
    purpose: row.purpose ?? "",
    typeId: row.meeting_types?.code ?? "",
    typeName: row.meeting_types?.name,
    unitId: unit.unitId,
    departmentId: unit.departmentId,
    unitName: orgName(unit.unitId),
    unitCode: orgRows.find((n) => n.id === unit.unitId)?.code ?? undefined,
    departmentName: orgName(unit.departmentId),
    date: start.date,
    startTime: start.time,
    endTime: end,
    endMode: end ? "fixed" : "open",
    mode: MODE[row.mode],
    location: row.location ?? "",
    link: row.meeting_url ?? undefined,
    leader: name(row.leader_id),
    notetaker: name(row.notetaker_id),
    moderator: row.moderator_id ? name(row.moderator_id) : undefined,
    classification: CLASS[row.classification],
    status: STATUS[row.status],
    minuteStatus: "Belum dibuat",
    decisionCount: 0,
    actionItemCount: 0,
    agenda: agenda.map((a) => ({ order: a.position, topic: a.topic, owner: name(a.owner_id), durationMinutes: a.duration_minutes ?? undefined })),
    participants: (row.meeting_participants ?? []).map((p) => ({
      name: name(p.user_id),
      position: names.get(p.user_id)?.position_label ?? "",
      attendance: p.attendance_status as Meeting["participants"][number]["attendance"],
      note: p.absence_note ?? undefined,
      confirmed: p.attendance_confirmed_at !== undefined ? p.attendance_confirmed_at !== null : undefined,
    })),
    leaderId: row.leader_id,
    notetakerId: row.notetaker_id ?? undefined,
    moderatorId: row.moderator_id ?? undefined,
    createdById: row.created_by ?? undefined,
    participantIds: (row.meeting_participants ?? []).map((p) => p.user_id),
    agendaOwnerIds: agenda.map((a) => a.owner_id ?? ""),
    orgNodeId: row.org_node_id,
    version: row.row_version,
    source: "database",
  };
}

const idsOf = (rows: readonly MeetingRow[]) => [...new Set(rows.flatMap((r) => [r.leader_id, r.notetaker_id, r.moderator_id, ...r.meeting_participants.map((p) => p.user_id), ...r.meeting_agendas.map((a) => a.owner_id)].filter((x): x is string => !!x)))];

/** Galat infrastruktur dilempar (ditangani error.tsx); tidak pernah diubah menjadi "kosong" atau data lain. */
function must<T>(res: Res<T>, what: string): T {
  if (res.error) throw new Error(`Gagal membaca ${what}: ${res.error.code ?? "?"}`);

  return (res.data ?? null) as T;
}

export function createDatabaseMeetingQueries(client: ReaderClient): MeetingQueries {
  async function hydrate(rows: MeetingRow[]): Promise<Meeting[]> {
    if (rows.length === 0) return [];

    const [people, org] = await Promise.all([client.rpc("visible_people", { p_ids: idsOf(rows) }), client.from("org_nodes").select("id, parent_id, kind, name, code")]);
    const names = new Map((must(people, "daftar orang") as PersonName[] | null ?? []).map((p) => [p.id, p]));

    return rows.map((r) => mapMeetingRow(r, names, (must(org, "struktur organisasi") as OrgRow[] | null) ?? []));
  }

  return {
    async listVisible() {
      // Berjendela (lihat window.ts): disaring dan dibatasi di basis data, bukan di peramban.
      const rows = must(await client.from("meetings").select(MEETING_SELECT).gte("starts_at", listWindowStart()).order("starts_at", { ascending: false }).limit(LIST_MAX), "rapat") as MeetingRow[] | null;

      return hydrate(rows ?? []);
    },

    async listByIds(ids) {
      const clean = ids.filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));

      if (clean.length === 0) return [];

      const rows = (must(await client.from("meetings").select(MEETING_SELECT).in("id", clean), "rapat") as MeetingRow[] | null) ?? [];
      const meetings = await hydrate(rows);
      const order = new Map(clean.map((id, i) => [id, i]));

      return meetings.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    },

    async getById(id): Promise<MeetingDetail | null> {
      // Id yang bukan UUID tidak pernah dikirim ke database; hasilnya sama dengan "tidak ada atau tidak boleh dilihat".
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;

      const row = must(await client.from("meetings").select(MEETING_SELECT).eq("id", id).maybeSingle(), "rapat") as MeetingRow | null;

      if (!row) return null;

      // Tiga pembacaan ini tidak saling bergantung: satu putaran jaringan, bukan tiga berurutan.
      const [[meeting], manage, access] = await Promise.all([hydrate([row]), client.rpc("can_manage_meeting", { p_meeting: id }), client.rpc("can_manage_access", { p_meeting: id })]);
      const canManage = manage.error ? false : manage.data === true;
      // Sebelum migrasi penanggung jawab diterapkan fungsi itu belum ada: berlaku aturan lama (pengelola mengatur akses).
      const missing = access.error && ["PGRST202", "42883"].includes((access.error as { code?: string }).code ?? "");

      // Keduanya hanya petunjuk tampilan; setiap aksi tetap diotorisasi ulang oleh fungsi database.
      return { meeting, canManage, canManageAccess: missing ? canManage : !access.error && access.data === true };
    },
  };
}
