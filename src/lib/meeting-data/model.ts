/**
 * Model rapat bersama (YP-MMS): kosakata label dan tipe yang dipakai UI, TANPA data apa pun.
 *
 * File ini sengaja tidak mengimpor data dummy, fungsi prototipe, maupun Supabase, sehingga aman
 * dipakai oleh sumber data mana pun (dummy sekarang, database nanti). Data dummy dan fungsi
 * pencarian-nya tetap di src/lib/meetings.ts, yang meneruskan (re-export) semuanya dari sini
 * agar impor yang sudah ada tetap berfungsi.
 *
 * Catatan identitas: kolom `leader`, `notetaker`, dan `participants[].name` adalah NAMA TAMPILAN.
 * Nama tampilan tidak boleh dipakai sebagai identitas atau dasar otorisasi pada data langsung
 * (database memakai id pengguna). Kolom id pengguna akan ditambahkan saat sumber data database
 * disetujui; sampai saat itu hanya data dummy yang memakai nama.
 *
 * Sumber: PRD v1.0 bagian 6, 8 (FR-004..FR-006), 10, 15.1, 20.2.
 */

export const CLASSIFICATIONS = ["Umum", "Internal", "Rahasia"] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];

export const MEETING_STATUSES = ["Dijadwalkan", "Berlangsung", "Selesai", "Dibatalkan"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const MINUTE_STATUSES = [
  "Belum dibuat",
  "Draf",
  "Menunggu Tinjauan",
  "Revisi",
  "Disetujui",
  "Ditolak",
] as const;
export type MinuteStatus = (typeof MINUTE_STATUSES)[number];

/** Keputusan terbuka no. 5 di PRD: daftar status kehadiran. */
export const ATTENDANCE_STATUSES = [
  "Belum konfirmasi",
  "Hadir",
  "Online",
  "Terlambat",
  "Izin",
  "Sakit",
  "Tidak hadir",
] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const MEETING_MODES = ["Luring", "Daring", "Hibrida"] as const;
export type MeetingMode = (typeof MEETING_MODES)[number];

export type AgendaItem = {
  order: number;
  topic: string;
  owner: string;
  durationMinutes?: number;
};

export type MeetingParticipant = {
  name: string;
  position: string;
  attendance: AttendanceStatus;
  note?: string;
  /** Hanya rapat database: kehadiran yang diisi sendiri baru dihitung setelah divalidasi penanggung jawab. */
  confirmed?: boolean;
};

export type Meeting = {
  id: string;
  /** Penanggung jawab rapat (utama lebih dulu), terlihat oleh semua yang boleh melihat rapat. */
  responsible?: { name: string; primary: boolean }[];
  /** Nomor rapat yang dapat dibaca manusia (format masih keputusan terbuka #4). */
  number: string;
  title: string;
  purpose: string;
  /** Kode jenis rapat (data dummy: "rutin", "koordinasi", ...). Bukan nilai terbatas di tingkat tipe. */
  typeId: string;
  /** Id unit. Data dummy memakai slug ("laz"); data database akan memakai id node organisasi. */
  unitId: string;
  /** Id departemen (opsional), dengan catatan yang sama seperti `unitId`. */
  departmentId?: string;
  /** Hanya sumber data database: nama unit/departemen (id database tidak ada di daftar unit prototipe). */
  unitName?: string;
  unitCode?: string;
  departmentName?: string;
  /** Format YYYY-MM-DD, zona waktu Asia/Jakarta. */
  date: string;
  /** Format HH:mm. */
  startTime: string;
  /** Kosong bila endMode "open" (Sampai Selesai): tidak ada jam selesai terjadwal. */
  endTime: string;
  /** Mode jam selesai. Tanpa nilai = "fixed" (data lama). */
  endMode?: "fixed" | "open";
  /** Nama jenis rapat dari sumber data (jenis dapat ditambah Super Admin). */
  typeName?: string;
  mode: MeetingMode;
  location: string;
  link?: string;
  leader: string;
  notetaker: string;
  /** Moderator opsional (PRD 8.1). Kosong = tanpa moderator. */
  moderator?: string;
  classification: Classification;
  status: MeetingStatus;
  minuteStatus: MinuteStatus;
  decisionCount: number;
  actionItemCount: number;
  agenda: AgendaItem[];
  participants: MeetingParticipant[];
  /**
   * Identitas stabil (opsional, hanya terisi oleh sumber data yang punya ID pengguna, mis. Mode Demo).
   * Nama di atas hanya untuk tampilan; pencocokan dan otorisasi memakai ID ini.
   */
  leaderId?: string;
  notetakerId?: string;
  moderatorId?: string;
  /** Pembuat rapat (hanya dari database); di formulir ubah ia tetap ikut sebagai peserta seperti di formulir buat. */
  createdById?: string;
  participantIds?: string[];
  /** Pemilik tiap agenda berurutan sesuai `agenda` ("" bila tanpa pemilik). */
  agendaOwnerIds?: string[];
  /** Node organisasi pemilik rapat (unit, departemen, atau divisi). */
  orgNodeId?: string;
  /** Hanya sumber data database: versi baris untuk mencegah ubah berdasarkan data lama (row_version). */
  version?: number;
  /** Penanda sumber: "database" = dibaca dari database (RLS); kosong = dummy atau demo. */
  source?: "database";
};
