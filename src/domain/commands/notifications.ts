/**
 * Status baca notifikasi. Notifikasi tersimpan (id "ntf-...") memakai readAt; notifikasi turunan
 * (pengingat dan item tertunda, kunci "jenis:objek") dicatat di notificationReads. Hanya milik pengguna sendiri.
 * Membaca notifikasi bukan peristiwa bisnis, jadi tidak masuk audit.
 */

import { begin, ok } from "@/domain/core";
import { getProfile, isAdmin } from "@/domain/policy";
import { SECURITY_KIND_PREFIX } from "@/domain/security/notifications";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

export function setNotificationsRead(db: DemoDb, actor: Actor, keys: string[], read: boolean): CommandResult<{ changed: number }> {
  if (!getProfile(db, actor.id)) return ok(db, { changed: 0 });

  const work = begin(db);
  const next = work.db;
  let changed = 0;

  next.notificationReads ??= [];

  for (const key of keys) {
    const stored = key.startsWith("ntf-") ? next.notifications.find((n) => n.id === key && n.recipientId === actor.id) : undefined;

    if (stored) {
      const before = stored.readAt;

      stored.readAt = read ? (stored.readAt ?? work.now) : null;
      if (before !== stored.readAt) changed += 1;
      continue;
    }

    // Notifikasi keamanan: hanya Super Admin; peran lain diabaikan (tidak menyimpan status baca apa pun).
    if (key.startsWith(SECURITY_KIND_PREFIX) && !isAdmin(next, actor)) continue;

    // Milik orang lain atau tidak ada: diabaikan.
    if (key.startsWith("ntf-")) continue;

    const index = next.notificationReads.findIndex((r) => r.userId === actor.id && r.key === key);

    if (read && index < 0) {
      next.notificationReads.push({ userId: actor.id, key, at: work.now });
      changed += 1;
    } else if (!read && index >= 0) {
      next.notificationReads.splice(index, 1);
      changed += 1;
    }
  }

  return ok(next, { changed });
}
