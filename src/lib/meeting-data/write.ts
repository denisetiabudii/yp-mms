/**
 * Jalur TULIS rapat produksi (logika murni, tanpa Supabase dan tanpa React): validasi masukan di sisi server, pembentukan
 * parameter RPC, dan pemetaan galat database. Fungsi database (migrasi 20261117000000, DISIAPKAN LOKAL, BELUM DITERAPKAN)
 * tetap memeriksa ulang SEMUA aturan dan hak akses; validasi di sini hanya mencegah permintaan yang jelas salah.
 *
 * Identitas pemanggil TIDAK pernah menjadi masukan: database memakai auth.uid() dari sesi. Semua orang dirujuk dengan ID
 * pengguna (UUID), tidak pernah dengan nama tampilan. Modul ini bebas dari Mode Demo (tidak mengimpor `src/domain`,
 * `src/data/demo`, atau data dummy), dan Mode Demo tidak mengimpornya.
 */

import { z } from "zod";

import { UUID_PATTERN } from "@/lib/org-validation";

export const MEETING_CLASSIFICATIONS = ["umum", "internal", "rahasia"] as const;
export const MEETING_MODES_DB = ["luring", "daring", "hibrida"] as const;
export type DbClassification = (typeof MEETING_CLASSIFICATIONS)[number];
export type DbMode = (typeof MEETING_MODES_DB)[number];

export type AgendaWrite = { topic: string; ownerId?: string | null; durationMinutes?: number | null };

export type MeetingWrite = {
  title: string;
  purpose?: string | null;
  typeCode: string;
  orgNodeId: string;
  classification: DbClassification;
  mode: DbMode;
  location?: string | null;
  meetingUrl?: string | null;
  /** ISO 8601 dengan zona waktu eksplisit (mis. 2026-12-10T09:00:00+07:00). */
  startsAt: string;
  /** null = "Sampai Selesai": tidak ada jam selesai terjadwal. */
  endsAt: string | null;
  leaderId: string;
  notetakerId?: string | null;
  moderatorId?: string | null;
  participantIds: string[];
  agenda: AgendaWrite[];
};

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_PATTERN.test(v);

/** Gabungkan tanggal (YYYY-MM-DD) dan jam (HH:mm) sebagai waktu WIB eksplisit. Tidak pernah memakai zona perangkat. */
export function toWibIso(date: string, time: string): string {
  return `${date}T${time}:00+07:00`;
}

const optUuidField = (message: string) => z.union([z.literal(""), z.string().regex(UUID_PATTERN, message)], { error: message }).nullish();

/**
 * Skema Zod masukan rapat (PRD §11: validasi dengan Zod). Bentuk saja; aturan bisnis ditegakkan database.
 * Urutan kunci menentukan pesan pertama yang ditampilkan.
 */
export const meetingWriteSchema = z
  .object({
    title: z.string({ error: "Judul rapat harus 3-200 karakter." }).trim().min(3, "Judul rapat harus 3-200 karakter.").max(200, "Judul rapat harus 3-200 karakter."),
    typeCode: z.string({ error: "Jenis rapat tidak valid." }).regex(/^[a-z0-9_]{2,30}$/, "Jenis rapat tidak valid."),
    orgNodeId: z.string({ error: "Pilih unit penyelenggara." }).regex(UUID_PATTERN, "Pilih unit penyelenggara."),
    classification: z.enum(MEETING_CLASSIFICATIONS, { error: "Klasifikasi tidak valid." }),
    mode: z.enum(MEETING_MODES_DB, { error: "Mode rapat tidak valid." }),
    startsAt: z.string({ error: "Waktu rapat tidak valid." }).regex(ISO_WITH_ZONE, "Waktu rapat tidak valid.").refine((v) => !Number.isNaN(Date.parse(v)), "Waktu rapat tidak valid."),
    endsAt: z.union([z.null(), z.string().regex(ISO_WITH_ZONE, "Waktu rapat tidak valid.").refine((v) => !Number.isNaN(Date.parse(v)), "Waktu rapat tidak valid.")], { error: "Waktu rapat tidak valid." }),
    purpose: z.string().max(2000, "Tujuan rapat maksimal 2000 karakter.").nullish(),
    location: z.string().max(200, "Lokasi maksimal 200 karakter.").nullish(),
    meetingUrl: z.string().max(500, "Tautan maksimal 500 karakter.").nullish(),
    leaderId: z.string({ error: "Pimpinan rapat wajib dipilih." }).regex(UUID_PATTERN, "Pimpinan rapat wajib dipilih."),
    notetakerId: optUuidField("Data peserta tidak valid."),
    moderatorId: optUuidField("Data peserta tidak valid."),
    participantIds: z.array(z.string().regex(UUID_PATTERN, "Data peserta tidak valid."), { error: "Data peserta tidak valid." }).max(500, "Data peserta tidak valid."),
    agenda: z
      .array(
        z.object({
          topic: z.string({ error: "Topik agenda harus 2-200 karakter." }).trim().min(2, "Topik agenda harus 2-200 karakter.").max(200, "Topik agenda harus 2-200 karakter."),
          ownerId: optUuidField("Pemilik agenda tidak valid."),
          durationMinutes: z.number().int("Durasi agenda tidak valid.").min(1, "Durasi agenda tidak valid.").max(1440, "Durasi agenda tidak valid.").nullish(),
        }),
        { error: "Minimal satu agenda harus diisi." },
      )
      .min(1, "Minimal satu agenda harus diisi.")
      .max(100, "Minimal satu agenda harus diisi."),
  })
  .refine((i) => i.endsAt === null || Date.parse(i.endsAt) > Date.parse(i.startsAt), { message: "Waktu selesai harus setelah waktu mulai.", path: ["endsAt"] });

/** Galat validasi pertama (Indonesia) atau null. Bentuk saja; aturan bisnis ditegakkan database. */
export function validateMeetingWrite(i: MeetingWrite): string | null {
  const result = meetingWriteSchema.safeParse(i ?? {});

  return result.success ? null : (result.error.issues[0]?.message ?? "Data tidak valid.");
}

const blank = (v: string | null | undefined) => (v ?? "").trim() || null;

/** Isian rapat yang sama pada pembuatan dan perubahan. */
function meetingFields(i: MeetingWrite) {
  return {
    p_title: i.title.trim(),
    p_purpose: blank(i.purpose),
    p_type_code: i.typeCode,
    p_org_node: i.orgNodeId,
    p_classification: i.classification,
    p_mode: i.mode,
    p_location: blank(i.location),
    p_url: blank(i.meetingUrl),
    p_starts: i.startsAt,
    p_ends: i.endsAt,
    p_leader: i.leaderId,
    p_notetaker: i.notetakerId || null,
    p_moderator: i.moderatorId || null,
  };
}

/** Argumen untuk `public.meeting_create` (nama parameter harus sama dengan fungsi database). */
export function toCreateArgs(requestId: string, i: MeetingWrite) {
  return {
    p_request_id: requestId,
    ...meetingFields(i),
    p_participants: [...new Set(i.participantIds)],
    p_agendas: i.agenda.map((a) => ({ topic: a.topic.trim(), owner_id: a.ownerId || null, duration_minutes: a.durationMinutes ?? null })),
  };
}

export function toUpdateArgs(meetingId: string, expectedVersion: number, reason: string | null, i: MeetingWrite) {
  return {
    p_meeting: meetingId,
    p_expected_version: expectedVersion,
    p_reason: blank(reason),
    ...meetingFields(i),
  };
}

/** Argumen untuk `public.meeting_save` (ubah rapat + peserta + agenda dalam satu transaksi). */
export function toSaveArgs(meetingId: string, expectedVersion: number, reason: string | null, i: MeetingWrite) {
  const { p_participants, p_agendas } = toCreateArgs("", i);

  return { ...toUpdateArgs(meetingId, expectedVersion, reason, i), p_participants, p_agendas };
}

/** `absenceNote` hanya dikirim bila database mendukungnya; tanpa kunci itu catatan lama dipertahankan. */
export type RosterWriteRow = { userId: string; attendanceStatus: string; absenceNote?: string };

/** Galat bentuk daftar peserta (Indonesia) atau null. Aturan bisnis ditegakkan database. */
export function validateRosterWrite(rows: readonly RosterWriteRow[]): string | null {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 500) return "Daftar peserta tidak valid.";
  if (!rows.every((r) => isUuid(r?.userId) && typeof r.attendanceStatus === "string" && r.attendanceStatus.length >= 1 && r.attendanceStatus.length <= 40)) return "Daftar peserta tidak valid.";
  if (new Set(rows.map((r) => r.userId)).size !== rows.length) return "Peserta tidak boleh ganda.";

  return null;
}

/** Argumen untuk `public.meeting_save_roster`. */
export function toRosterArgs(meetingId: string, expectedVersion: number, rows: readonly RosterWriteRow[]) {
  return { p_meeting: meetingId, p_expected_version: expectedVersion, p_rows: rows.map((r) => ({ user_id: r.userId, attendance_status: r.attendanceStatus, ...(r.absenceNote === undefined ? {} : { absence_note: r.absenceNote }) })) };
}

export type DbError = { code?: string; message?: string } | null | undefined;

/**
 * Pesan galat untuk pengguna. Hanya pesan yang DITULIS fungsi database kita (22023 validasi, 55000 status terkunci) yang
 * diteruskan; galat lain diganti pesan umum agar detail internal (nama tabel, SQL) tidak bocor.
 */
export function mapMeetingDbError(error: DbError): string {
  const message = error?.message ?? "";

  switch (error?.code) {
    case "YP003":
      return "Perubahan ini perlu persetujuan penanggung jawab utama.";
    case "42501":
      // Pesan kehadiran dari database jelas dan aman ditampilkan (20270227000000); selebihnya tetap umum.
      return /^(Hanya penanggung jawab|Kehadiran Anda sudah|Rapat ini terkunci)/.test(message) ? message : "Anda tidak berwenang melakukan ini.";
    case "P0002":
      return "Rapat tidak ditemukan.";
    // YP001: konflik versi dari fungsi rapat (20261121000000). 40001: fungsi sebelum migrasi itu, atau konflik serialisasi asli.
    case "YP001":
    case "40001":
      return "Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.";
    // YP002: rapat Rahasia akan kehilangan penanggung jawab terakhirnya.
    case "YP002":
    case "22023":
    case "55000":
      return message || "Data tidak valid.";
    case "23503":
      return "Data terkait tidak ditemukan.";
    case "23505":
      return "Rapat dengan permintaan yang sama sudah ada.";
    case "42883":
    case "PGRST202":
      return "Modul rapat database belum diaktifkan di lingkungan ini.";
    case "22P02":
      return "Data tidak valid.";
    default:
      return "Terjadi kesalahan. Coba lagi.";
  }
}
