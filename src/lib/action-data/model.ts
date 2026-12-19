/**
 * Tindak lanjut produksi (logika murni): baris database -> bentuk yang dipakai layar bersama, dan pemetaan galat.
 * Tidak mengimpor Mode Demo atau data dummy.
 */
import type { ActionItem, ActionStatus, Priority } from "@/lib/actions";
import { wibDateTime } from "@/lib/meeting-data/database";

export type { Priority };

export type DbActionStatus = "belum_dimulai" | "berjalan" | "menunggu_verifikasi" | "selesai" | "dibatalkan";

export const ACTION_STATUS_FROM_DB: Record<DbActionStatus, ActionStatus> = {
  belum_dimulai: "Belum dimulai",
  berjalan: "Berjalan",
  menunggu_verifikasi: "Menunggu verifikasi",
  selesai: "Selesai",
  dibatalkan: "Dibatalkan",
};

export const DB_PRIORITY: Record<Priority, string> = { Rendah: "rendah", Normal: "normal", Tinggi: "tinggi", Mendesak: "mendesak" };
const PRIORITY_FROM_DB: Record<string, Priority> = { rendah: "Rendah", normal: "Normal", tinggi: "Tinggi", mendesak: "Mendesak" };

export type ActionRow = {
  id: string;
  seq: number | string;
  title: string;
  meeting_id: string | null;
  decision_id: string | null;
  pic_id: string;
  deadline_at: string;
  priority: string;
  status: DbActionStatus;
  progress: number;
  expected_result: string;
  verifier_id: string;
  completed_at: string | null;
  created_by: string;
  row_version: number;
  action_supporters: { user_id: string }[];
  action_updates: { id: number | string; at: string; actor_id: string; action: string; status: DbActionStatus; progress: number; note: string | null; obstacle: string | null; evidence: string | null }[];
};

export const ACTION_SELECT =
  "id, seq, title, meeting_id, decision_id, pic_id, deadline_at, priority, status, progress, expected_result, verifier_id, completed_at, created_by, row_version, " +
  "action_supporters(user_id), action_updates(id, at, actor_id, action, status, progress, note, obstacle, evidence)";

export const actionNumber = (seq: number | string) => `AI-${String(seq).padStart(3, "0")}`;

/** `nameOf` harus sama dengan label pada daftar pilihan orang, agar layar yang mencocokkan nama tetap benar. */
export function toActionItem(row: ActionRow, nameOf: (id: string) => string): ActionItem {
  const deadline = wibDateTime(row.deadline_at);
  const completed = row.completed_at ? wibDateTime(row.completed_at) : null;

  return {
    id: row.id,
    number: actionNumber(row.seq),
    title: row.title,
    meetingId: row.meeting_id ?? undefined,
    decisionId: row.decision_id ?? undefined,
    pic: nameOf(row.pic_id),
    supporters: (row.action_supporters ?? []).map((s) => nameOf(s.user_id)),
    deadline: deadline.date,
    deadlineTime: deadline.time,
    priority: PRIORITY_FROM_DB[row.priority] ?? "Normal",
    status: ACTION_STATUS_FROM_DB[row.status],
    progress: row.progress,
    expectedResult: row.expected_result,
    verifier: nameOf(row.verifier_id),
    completedAt: completed ? `${completed.date}T${completed.time}:00+07:00` : undefined,
    version: row.row_version,
    picId: row.pic_id,
    verifierId: row.verifier_id,
    supporterIds: (row.action_supporters ?? []).map((s) => s.user_id),
    createdById: row.created_by,
    updates: [...(row.action_updates ?? [])]
      .sort((a, b) => Number(b.id) - Number(a.id))
      .map((u) => ({
        id: String(u.id),
        at: u.at,
        actor: nameOf(u.actor_id),
        action: u.action,
        status: ACTION_STATUS_FROM_DB[u.status],
        progress: u.progress,
        note: u.note ?? undefined,
        obstacle: u.obstacle ?? undefined,
        evidence: u.evidence ?? undefined,
      })),
  };
}

/** Tanggal + jam WIB dari formulir menjadi waktu untuk database; null bila tidak lengkap atau tidak valid. */
export function deadlineToDb(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;

  const iso = `${date}T${time}:00+07:00`;

  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

/**
 * Label unik per orang: nama, ditambah jabatan (atau potongan ID) hanya bila ada nama kembar. Layar bersama memilih
 * orang berdasarkan nama, jadi dua orang bernama sama tidak boleh berlabel sama.
 */
export function uniqueLabels(people: readonly { id: string; full_name: string; position_label: string | null }[]): Map<string, string> {
  const count = new Map<string, number>();

  for (const p of people) count.set(p.full_name, (count.get(p.full_name) ?? 0) + 1);

  const labels = new Map<string, string>();
  const used = new Set<string>();

  for (const p of people) {
    let label = p.full_name;

    if ((count.get(p.full_name) ?? 0) > 1) label = `${p.full_name} (${p.position_label || p.id.slice(0, 8)})`;
    if (used.has(label)) label = `${p.full_name} (${p.id.slice(0, 8)})`;

    used.add(label);
    labels.set(p.id, label);
  }

  return labels;
}

export function mapActionDbError(error: { code?: string; message?: string } | null | undefined): string {
  switch (error?.code) {
    case "42501":
      return "Anda tidak berwenang melakukan ini.";
    case "P0002":
      return error.message || "Data tidak ditemukan.";
    case "YP001":
      return "Data sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.";
    case "22023":
    case "55000":
      return error.message || "Data tidak valid.";
    case "42883":
    case "PGRST202":
      return "Penyimpanan tindak lanjut belum diaktifkan di lingkungan ini.";
    default:
      return "Perubahan belum tersimpan. Coba lagi.";
  }
}
