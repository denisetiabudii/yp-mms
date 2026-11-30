import type {
  ActionStatus,
  Classification,
  MeetingMode,
  MeetingStatus,
  MinuteStatus,
  Priority,
} from "@/domain/types";

/**
 * Satu-satunya pemetaan antara nilai enum domain (bentuk database) dan label Indonesia yang dipakai
 * UI. Label SAMA PERSIS dengan union string yang sudah ada di src/lib/meetings.ts, minutes, actions.
 */
export const CLASSIFICATION_LABEL = { umum: "Umum", internal: "Internal", rahasia: "Rahasia" } as const satisfies Record<Classification, string>;

export const MEETING_STATUS_LABEL = {
  dijadwalkan: "Dijadwalkan",
  berlangsung: "Berlangsung",
  selesai: "Selesai",
  dibatalkan: "Dibatalkan",
} as const satisfies Record<MeetingStatus, string>;

export const MEETING_MODE_LABEL = { luring: "Luring", daring: "Daring", hibrida: "Hibrida" } as const satisfies Record<MeetingMode, string>;

export const MINUTE_STATUS_LABEL = {
  belum_dibuat: "Belum dibuat",
  draft: "Draf",
  menunggu_review: "Menunggu Tinjauan",
  revisi: "Revisi",
  disetujui: "Disetujui",
  ditolak: "Ditolak",
} as const satisfies Record<MinuteStatus, string>;

export const ACTION_STATUS_LABEL = {
  belum_dimulai: "Belum dimulai",
  berjalan: "Berjalan",
  menunggu_verifikasi: "Menunggu verifikasi",
  selesai: "Selesai",
  dibatalkan: "Dibatalkan",
} as const satisfies Record<ActionStatus, string>;

export const PRIORITY_LABEL = { rendah: "Rendah", normal: "Normal", tinggi: "Tinggi", mendesak: "Mendesak" } as const satisfies Record<Priority, string>;

function invert<K extends string, V extends string>(map: Record<K, V>): Record<V, K> {
  return Object.fromEntries(Object.entries(map).map(([key, value]) => [value, key])) as Record<V, K>;
}

export const CLASSIFICATION_FROM_LABEL = invert<Classification, string>(CLASSIFICATION_LABEL);
export const MEETING_STATUS_FROM_LABEL = invert<MeetingStatus, string>(MEETING_STATUS_LABEL);
export const MEETING_MODE_FROM_LABEL = invert<MeetingMode, string>(MEETING_MODE_LABEL);
export const MINUTE_STATUS_FROM_LABEL = invert<MinuteStatus, string>(MINUTE_STATUS_LABEL);
export const ACTION_STATUS_FROM_LABEL = invert<ActionStatus, string>(ACTION_STATUS_LABEL);
export const PRIORITY_FROM_LABEL = invert<Priority, string>(PRIORITY_LABEL);
