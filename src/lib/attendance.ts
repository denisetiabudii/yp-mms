import { ATTENDANCE_STATUSES, type AttendanceStatus, type Meeting } from "@/lib/meeting-data/model";

/**
 * Satu aturan kehadiran untuk semua layar. Penegakannya ada di database (20261207000000) dan perintah Demo
 * (`saveRoster`); di sini agar layar tidak menawarkan pilihan yang pasti ditolak.
 */

/** Status yang wajib disertai alasan. */
export const NEEDS_REASON: readonly AttendanceStatus[] = ["Izin", "Sakit"];
/** Status yang menampilkan isian catatan. */
export const SHOWS_NOTE: readonly AttendanceStatus[] = ["Izin", "Sakit", "Tidak hadir"];

/** Rapat yang belum berlangsung belum bisa berstatus Terlambat. */
export function allowedStatuses(meeting: Pick<Meeting, "status">): AttendanceStatus[] {
  return meeting.status === "Dijadwalkan" ? ATTENDANCE_STATUSES.filter((s) => s !== "Terlambat") : [...ATTENDANCE_STATUSES];
}

/** Alasan daftar hadir terkunci, atau null bila boleh diubah. */
export function attendanceLockReason(meeting: Pick<Meeting, "status" | "minuteStatus">): string | null {
  if (meeting.status === "Dibatalkan") return "Rapat dibatalkan; kehadiran tidak dapat diubah.";
  if (meeting.minuteStatus === "Disetujui") {
    return "Notulen sudah disetujui sehingga daftar hadir terkunci. Perubahan dilakukan lewat amandemen notulen.";
  }

  return null;
}
