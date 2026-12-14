/**
 * Penjelasan untuk notifikasi yang pekerjaannya sudah tidak perlu dilakukan (murni, tanpa React). Tombol tindakannya sudah
 * hilang dari notification-actions; penjelasan ini membuat pengguna tahu sebabnya ketika membuka tujuannya.
 */
import { NOTIFICATION_ACTION_MATRIX, type ActionFlags } from "@/lib/notification-actions";
import { parseNotificationHref } from "@/lib/notification-target";
import type { Notification } from "@/lib/notifications";

export type DoneState = {
  meetingStatus?: string;
  /** Hanya terisi selama notulen masih menunggu tinjauan atau revisi. */
  minuteStatus?: string;
  actionStatus: (href: string) => string | undefined;
  missing: boolean;
};

const FINISHED = ["selesai", "dibatalkan"];

export function doneNote(item: Pick<Notification, "kind" | "href" | "links">, flags: ActionFlags, state: DoneState): string | undefined {
  // Pengajuan dan serah terima membawa tombol ke tiap pekerjaan: dijelaskan bila SEMUA pekerjaan itu sudah selesai.
  if (item.links?.length) {
    return item.links.every((l) => FINISHED.includes(state.actionStatus(l.href) ?? "")) ? "Pekerjaan yang diminta sudah selesai atau dibatalkan." : undefined;
  }

  const row = NOTIFICATION_ACTION_MATRIX.find((r) => r.kind === item.kind);

  if (!row?.flag || flags[row.flag]) return undefined;

  const target = parseNotificationHref(item.href);

  if (!target) return undefined;
  if (state.missing) return "Data ini sudah tidak tersedia bagi Anda, jadi yang dibuka daftarnya.";

  if (target.type === "meeting") {
    if (state.meetingStatus === "dibatalkan") return "Rapat ini sudah dibatalkan.";
    if (state.meetingStatus === "selesai") return "Rapat ini sudah selesai.";

    return "Kehadiran untuk rapat ini tidak perlu dikonfirmasi lagi.";
  }

  if (target.type === "minute") {
    if (state.minuteStatus === "menunggu_review") return item.kind === "notulen-revisi" ? "Notulen sudah dikirim ulang dan sedang ditinjau." : "Notulen ini bukan lagi tugas tinjauan Anda.";

    return "Notulen ini sudah ditinjau; tidak ada lagi yang perlu Anda lakukan.";
  }

  const status = state.actionStatus(item.href);

  if (status === "selesai") return "Tugas ini sudah selesai.";
  if (status === "dibatalkan") return "Tugas ini sudah dibatalkan.";
  if (status === "menunggu_verifikasi") return "Tugas ini sudah diajukan dan menunggu verifikasi.";
  if (item.kind === "verifikasi") return "Tugas ini sudah diperiksa.";

  return "Tindakan ini sudah dikerjakan atau bukan lagi tugas Anda.";
}

const LISTS = { meeting: { label: "Buka daftar Rapat", href: "/meetings" }, minute: { label: "Buka daftar Notulen", href: "/minutes" }, action: { label: "Buka daftar Tindak Lanjut", href: "/action-items" } } as const;

/** Halaman daftar untuk tujuan yang rekamannya sudah tidak tersedia. */
export function listPage(href: string): { label: string; href: string } | null {
  const target = parseNotificationHref(href);

  return target ? LISTS[target.type] : null;
}
