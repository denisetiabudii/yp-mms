import { AUDIT_SINCE_OPTIONS } from "@/lib/audit";
import { ROLE_DISPLAY_ORDER, roleKey, type RoleKey } from "@/lib/role-identity";

/**
 * Penyaringan rentang waktu relatif dan pengelompokan per role aktor (fungsi murni; dipakai Log Aktivitas Mode Demo
 * dan diuji). Role yang dipakai adalah SNAPSHOT role aktor saat aksi dicatat (AuditRec.actorRole), bukan role
 * aktor sekarang. Entri tanpa snapshot dikelompokkan sebagai "unknown", tidak ditebak dari role saat ini.
 */
export type AuditEntryLike = { at: string; actorRole: string | null };

/** Entri dalam `hours` jam terakhir dihitung dari `now` (milidetik). Perbandingan memakai waktu absolut, bukan hari kalender. */
export function withinLastHours<T extends AuditEntryLike>(entries: readonly T[], now: number, hours: number | null): T[] {
  if (hours === null) return [...entries];

  const from = now - hours * 3_600_000;

  return entries.filter((e) => {
    const t = Date.parse(e.at);

    return Number.isFinite(t) && t >= from && t <= now;
  });
}

export function hoursOfRange(value: string): number | null {
  return AUDIT_SINCE_OPTIONS.find((o) => o.value === value)?.hours ?? null;
}

/** Kelompok per role dengan urutan PRD; kelompok kosong dibuang. Role tak dikenal/tanpa snapshot masuk "unknown". */
export function groupByActorRole<T extends AuditEntryLike>(entries: readonly T[]): { role: RoleKey; entries: T[] }[] {
  const buckets = new Map<RoleKey, T[]>();

  for (const entry of entries) {
    const key = roleKey(entry.actorRole);

    buckets.set(key, [...(buckets.get(key) ?? []), entry]);
  }

  return ([...ROLE_DISPLAY_ORDER, "unknown"] as RoleKey[]).filter((r) => buckets.has(r)).map((role) => ({ role, entries: buckets.get(role)! }));
}
