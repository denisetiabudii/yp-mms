/**
 * Tujuan terkait sebuah notifikasi (logika murni, tanpa React).
 * Notifikasi hanya membawa tautan (`href`). Sebelum pengguna diarahkan ke sana, tautan diperiksa ulang terhadap data
 * dan hak akses TERKINI: rekaman harus masih ada dan boleh dilihat pengguna. Rincian rekaman terbatas tidak pernah
 * dimunculkan: bila tidak boleh diakses, yang tampil hanya penjelasan umum.
 */

export type TargetType = "meeting" | "minute" | "action";

export type NotificationTarget =
  | { ok: true; href: string; typeLabel: string; label: string; context?: string }
  | { ok: false; reason: "missing" | "forbidden" | "invalid"; message: string };

export const TARGET_TYPE_LABEL: Record<TargetType, string> = { meeting: "Rapat", minute: "Notulen", action: "Tindak Lanjut" };

export const TARGET_MESSAGE = {
  missing: "Data terkait sudah tidak tersedia.",
  forbidden: "Anda tidak memiliki akses ke informasi terkait.",
  invalid: "Tujuan notifikasi ini tidak valid.",
} as const;

export function parseNotificationHref(href: string): { type: TargetType; id: string } | null {
  const match = /^\/(meetings|minutes|action-items)\/([A-Za-z0-9_-]+)$/.exec(href);

  if (!match) return null;

  return { type: match[1] === "meetings" ? "meeting" : match[1] === "minutes" ? "minute" : "action", id: match[2] };
}

export const targetFailure = (reason: "missing" | "forbidden" | "invalid"): NotificationTarget => ({ ok: false, reason, message: TARGET_MESSAGE[reason] });

/** Peta tujuan -> hasil pemeriksaan. Pemeriksa dipasok per mode (demo: data + kebijakan; prototipe: tautan dianggap sah). */
export type TargetResolver = (href: string) => NotificationTarget;

/** Prototipe (produksi saat ini): tautan dibentuk dari data contoh sehingga dianggap sah bila polanya benar. */
export const prototypeResolver: TargetResolver = (href) => {
  const parsed = parseNotificationHref(href);

  return parsed ? { ok: true, href, typeLabel: TARGET_TYPE_LABEL[parsed.type], label: TARGET_TYPE_LABEL[parsed.type] } : targetFailure("invalid");
};
