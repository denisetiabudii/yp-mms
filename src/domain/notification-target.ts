/**
 * Pemeriksaan tujuan notifikasi (Mode Demo) terhadap data dan hak akses terkini pengguna. Memakai kebijakan yang sudah ada
 * (`canViewMeeting`, `canViewAction`); tidak ada aturan baru. Rincian hanya dikembalikan bila pengguna berwenang.
 */

import { canViewAction, canViewMeeting } from "@/domain/policy";
import type { Actor, DemoDb } from "@/domain/types";
import { TARGET_TYPE_LABEL, parseNotificationHref, targetFailure, type NotificationTarget } from "@/lib/notification-target";

export function resolveDemoTarget(db: DemoDb, actor: Actor, href: string): NotificationTarget {
  const parsed = parseNotificationHref(href);

  if (!parsed) return targetFailure("invalid");

  if (parsed.type === "action") {
    const action = db.actions.find((a) => a.id === parsed.id);

    if (!action) return targetFailure("missing");
    if (!canViewAction(db, actor, action)) return targetFailure("forbidden");

    return { ok: true, href, typeLabel: TARGET_TYPE_LABEL.action, label: `${action.number} — ${action.title}`, context: `Batas waktu ${action.deadline}` };
  }

  // Rapat dan notulen: notulen mengikuti keterlihatan rapatnya.
  const meeting = db.meetings.find((m) => m.id === parsed.id);

  if (!meeting || (parsed.type === "minute" && !db.minutes.some((m) => m.meetingId === parsed.id))) return targetFailure("missing");
  if (!canViewMeeting(db, actor, meeting)) return targetFailure("forbidden");

  return {
    ok: true,
    href,
    typeLabel: TARGET_TYPE_LABEL[parsed.type],
    label: meeting.title,
    context: `${meeting.startsAt.slice(0, 10)} ${meeting.startsAt.slice(11, 16)}${meeting.location ? ` · ${meeting.location}` : ""}`,
  };
}
