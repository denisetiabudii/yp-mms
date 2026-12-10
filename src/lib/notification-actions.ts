/**
 * Tindakan pada notifikasi menurut JENIS dan KEADAAN SAAT INI (logika murni, dipakai Mode Demo dan Produksi).
 *
 * Aturan:
 *  - Notifikasi yang hanya memberi tahu tidak memiliki tombol tindakan.
 *  - Tombol hanya muncul bila penerima BENAR-BENAR dapat melakukannya sekarang (peran atau keterlibatan dan status rekaman
 *    terkini), dengan label yang menyebut tindakannya.
 *  - Setiap tindakan di sini hanya MEMBUKA halaman yang tepat; keputusan dan perubahan dilakukan di halaman itu dengan
 *    konfirmasinya sendiri. Karena itu tidak ada tindakan di sini yang mengubah data langsung.
 */
import type { NotificationKind } from "@/lib/notifications";

export type ActionFlags = {
  /** Notulen menunggu tinjauan dan penerima adalah pimpinan rapat. */
  reviewNow?: boolean;
  /** Notulen dikembalikan atau ditolak dan penerima adalah notulis. */
  reviseNow?: boolean;
  /** Tugas menunggu verifikasi dan penerima adalah verifikatornya. */
  verifyNow?: boolean;
  /** Tugas masih terbuka dan penerima adalah PIC-nya. */
  updateTaskNow?: boolean;
  /** Rapat masih dijadwalkan dan penerima adalah pesertanya. */
  confirmNow?: boolean;
};

/** Matriks jenis -> tindakan (juga dipakai dokumentasi dan uji). `label: null` = hanya informasi. */
export const NOTIFICATION_ACTION_MATRIX: readonly { kind: NotificationKind; flag: keyof ActionFlags | null; label: string | null; who: string; destination: string }[] = [
  { kind: "undangan", flag: "confirmNow", label: "Konfirmasi Kehadiran", who: "Peserta rapat yang masih dijadwalkan", destination: "Halaman rapat (kehadiran Anda)" },
  { kind: "pengingat", flag: null, label: null, who: "Peserta (informasi)", destination: "-" },
  { kind: "dibatalkan", flag: null, label: null, who: "Peserta (informasi)", destination: "-" },
  { kind: "notulen-review", flag: "reviewNow", label: "Tinjau Notulen", who: "Pimpinan rapat, selama notulen menunggu tinjauan", destination: "Halaman notulen" },
  { kind: "notulen-revisi", flag: "reviseNow", label: "Perbarui Notulen", who: "Notulis, selama notulen perlu revisi atau ditolak", destination: "Halaman notulen" },
  { kind: "notulen-disetujui", flag: null, label: null, who: "Pihak terkait (informasi)", destination: "-" },
  { kind: "tugas-baru", flag: "updateTaskNow", label: "Perbarui Tugas", who: "PIC, selama tugas terbuka", destination: "Halaman tugas" },
  { kind: "deadline", flag: "updateTaskNow", label: "Perbarui Tugas", who: "PIC, selama tugas terbuka", destination: "Halaman tugas" },
  { kind: "terlambat", flag: "updateTaskNow", label: "Perbarui Tugas", who: "PIC, selama tugas terbuka", destination: "Halaman tugas" },
  { kind: "verifikasi", flag: "verifyNow", label: "Verifikasi Tugas", who: "Verifikator, selama tugas menunggu verifikasi", destination: "Halaman tugas" },
  { kind: "tugas-selesai", flag: null, label: null, who: "Pihak terkait (informasi)", destination: "-" },
  { kind: "tindak-lanjut-kosong", flag: null, label: null, who: "Pimpinan dan notulis rapat (informasi; PRD §10 r6)", destination: "-" },
  { kind: "permintaan", flag: null, label: null, who: "Pihak terkait pengajuan akses atau penyerahan draf (informasi)", destination: "-" },
  { kind: "keamanan", flag: null, label: null, who: "Super Admin (simulasi, informasi)", destination: "-" },
];

/** Label tombol, atau null bila notifikasi ini hanya informasi atau penerima tidak (lagi) dapat melakukannya. */
export function actionLabel(kind: NotificationKind, flags: ActionFlags): string | null {
  const row = NOTIFICATION_ACTION_MATRIX.find((r) => r.kind === kind);

  if (!row?.flag || !row.label) return null;

  return flags[row.flag] ? row.label : null;
}
