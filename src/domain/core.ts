/**
 * Perkakas bersama untuk perintah bisnis: hasil seragam, jam simulasi deterministik, ID deterministik,
 * audit, dan notifikasi. Semua fungsi murni (tidak membaca jam sistem, tidak ada efek samping).
 */

import { getProfile } from "@/domain/policy";
import type {
  Actor,
  AuditChange,
  CommandError,
  CommandResult,
  DemoDb,
  Iso,
  NotificationKind,
  NotificationRec,
} from "@/domain/types";

export const SIMULATED_START_TIME = "09:00:00+07:00";

export function fail(code: string, message: string, field?: string): { ok: false; error: CommandError } {
  return { ok: false, error: { code, message, field } };
}

export function ok<T>(db: DemoDb, data: T): CommandResult<T> {
  return { ok: true, db, data };
}

/** Pesan baku untuk pelanggaran kewenangan (padanan "Tidak berwenang." di fungsi database). */
export const NOT_AUTHORIZED = "Anda tidak berwenang melakukan ini.";
export const forbidden = () => fail("forbidden", NOT_AUTHORIZED);
export const notFound = (what: string) => fail("not_found", `${what} tidak ditemukan.`);

/**
 * Jam simulasi: tanggal acuan tetap + 1 menit per peristiwa tercatat. Sengaja BUKAN waktu sistem,
 * supaya hasil demo dan tes deterministik. Ditampilkan sebagai "Tanggal simulasi".
 */
export function clockIso(db: DemoDb): Iso {
  const base = Date.parse(`${db.settings.referenceDate}T${SIMULATED_START_TIME}`);
  const shifted = new Date(base + (db.counters.clock ?? 0) * 60_000 + 7 * 3_600_000);

  return shifted.toISOString().replace("Z", "+07:00").replace(/\.\d{3}/, "");
}

export type Work = { db: DemoDb; now: Iso };

/**
 * Mulai perubahan: salin data (perintah tidak pernah mengubah data lama), majukan jam. Dipanggil
 * HANYA setelah validasi lolos, sehingga perintah yang ditolak tidak memajukan jam atau pencacah.
 */
export function begin(db: DemoDb): Work {
  const next = structuredClone(db);

  next.counters.clock = (next.counters.clock ?? 0) + 1;

  return { db: next, now: clockIso(next) };
}

/** ID baru deterministik: awalan + nomor urut 3 digit dari pencacah tersimpan. */
export function nextId(db: DemoDb, prefix: string): string {
  const n = (db.counters[prefix] ?? 0) + 1;

  db.counters[prefix] = n;

  return `${prefix}-${String(n).padStart(3, "0")}`;
}

export function actorName(db: DemoDb, userId: string) {
  return getProfile(db, userId)?.fullName ?? "Sistem";
}

/** Catat satu peristiwa audit (satu per aksi bisnis). Tidak pernah memuat kata sandi atau rahasia. */
export const CONFIDENTIAL_LABEL = "Rapat Rahasia";

/** Objek audit berupa rapat Rahasia (atau notulennya), atau tindak lanjut yang berasal darinya. */
function isConfidentialObject(db: DemoDb, objectId: string | null | undefined): boolean {
  if (!objectId) return false;

  const meetingId = db.actions.find((a) => a.id === objectId)?.meetingId ?? objectId;

  return db.meetings.some((m) => m.id === meetingId && m.classification === "rahasia");
}

/** Node yang disentuh kejadian: penugasan pelaku, penugasan akun sasaran, node pemilik rapat sasaran, dan node sasaran. Padanan pemicu audit_logs_scope. */
function auditScopeNodes(db: DemoDb, actorId: string, objectId: string | null | undefined): string[] {
  const nodes = new Set<string>(db.assignments.filter((a) => a.userId === actorId).map((a) => a.orgNodeId));

  if (objectId) {
    db.assignments.filter((a) => a.userId === objectId).forEach((a) => nodes.add(a.orgNodeId));

    const meeting = db.meetings.find((m) => m.id === objectId);

    if (meeting) nodes.add(meeting.orgNodeId);
    if (db.orgNodes.some((n) => n.id === objectId)) nodes.add(objectId);
  }

  return [...nodes];
}

export function audit(
  work: Work,
  actor: Actor,
  entry: { action: string; objectType: string; objectId?: string | null; objectLabel: string; summary: string; changes?: AuditChange[] | null },
) {
  const secret = isConfidentialObject(work.db, entry.objectId);

  work.db.audit.push({
    id: nextId(work.db, "aud"),
    at: work.now,
    actorId: actor.id,
    actorName: actorName(work.db, actor.id),
    actorRole: getProfile(work.db, actor.id)?.role ?? actor.role,
    action: entry.action,
    objectType: entry.objectType,
    objectId: entry.objectId ?? null,
    // Sama dengan database (`meeting_label`): rapat Rahasia tanpa judul, alasan, atau isi perubahan di audit (PRD 5.1).
    objectLabel: secret ? CONFIDENTIAL_LABEL : entry.objectLabel,
    summary: secret ? entry.summary.split(/\.?\s*Alasan:/)[0].replace(/\.?$/, ".") : entry.summary,
    changes: secret ? null : (entry.changes ?? null),
    outcome: "berhasil",
    scopeNodes: auditScopeNodes(work.db, actor.id, entry.objectId),
  });
}

/** Buat notifikasi untuk beberapa penerima (tanpa duplikat, tanpa pelaku sendiri). */
export function notify(
  work: Work,
  recipients: readonly (string | null | undefined)[],
  entry: { kind: NotificationKind; entityType: NotificationRec["entityType"]; entityId: string; message: string },
  exceptUserId?: string,
) {
  const unique = [...new Set(recipients.filter((id): id is string => !!id && id !== exceptUserId))];

  for (const recipientId of unique) {
    if (!getProfile(work.db, recipientId)?.isActive) continue;

    work.db.notifications.push({
      id: nextId(work.db, "ntf"),
      recipientId,
      kind: entry.kind,
      entityType: entry.entityType,
      entityId: entry.entityId,
      message: entry.message,
      createdAt: work.now,
      readAt: null,
    });
  }
}

/** Tanggal (YYYY-MM-DD, WIB) dari waktu ISO yang memakai offset +07:00. */
export function dateOfIso(iso: Iso): string {
  return iso.slice(0, 10);
}

/** Jam "HH:mm" dari waktu ISO yang memakai offset +07:00. */
export function timeOfIso(iso: Iso): string {
  return iso.slice(11, 16);
}

/** Cari menurut id; id kosong menghasilkan undefined. */
export const byId = <T extends { id: string }>(list: readonly T[], id: string | null | undefined) => (id ? list.find((item) => item.id === id) : undefined);

/** Waktu ISO WIB dari tanggal dan jam form. */
export function toIso(date: string, time: string): Iso {
  return `${date}T${time}:00+07:00`;
}

// Tenggat berwaktu (PRD 8.2): fungsi murni bersama berada di lib/deadline.ts, dipakai juga oleh layar bersama.
export { LEGACY_DEADLINE_TIME, completionMoment, deadlineMoment, isValidClockTime } from "@/lib/deadline";

export const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

/**
 * Nomor rapat: YP/{unit}/{departemen atau UMUM}/{urut 3 digit}/{bulan romawi}/{tahun}.
 * Urutan per unit dan tahun (asumsi A10, keputusan terbuka D4). Dibuat di dalam perintah supaya aman
 * terhadap pembuatan beruntun dan tidak pernah dihitung dari jumlah baris.
 */
export function nextMeetingNumber(db: DemoDb, unitCode: string, deptCode: string | null, date: string): string {
  const [year, month] = date.split("-");
  const key = `seq:${unitCode}:${year}`;
  const n = (db.counters[key] ?? 0) + 1;

  db.counters[key] = n;

  return ["YP", unitCode, deptCode ?? "UMUM", String(n).padStart(3, "0"), ROMAN[Number(month) - 1] ?? "?", year].join("/");
}
