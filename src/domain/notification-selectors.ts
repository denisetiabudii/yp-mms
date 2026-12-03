/**
 * Notifikasi milik satu pengguna pada tanggal simulasi `today`:
 *  1. Peristiwa tersimpan yang dibuat oleh perintah bisnis (undangan, perubahan jadwal, pembatalan, tugas baru, dst.).
 *  2. Item tertunda yang diturunkan dari keadaan data: notulen menunggu tinjauan, menunggu verifikasi, tugas
 *     terlambat atau mendekati deadline, rapat hari ini/besok. Dilewati bila peristiwa tersimpan sejenis sudah ada.
 * Hanya memuat objek yang masih boleh dilihat pengguna.
 */

import { clockIso, deadlineMoment } from "@/domain/core";
import { selectSecurityNotifications } from "@/domain/security/notifications";
import { canViewAction, canViewMeeting, getProfile } from "@/domain/policy";
import type { Actor, DemoDb } from "@/domain/types";
import { KIND_CATEGORY, type Notification, type NotificationKind as UiKind } from "@/lib/notifications";

export type DemoNotification = Notification & { read: boolean };

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);

  d.setUTCDate(d.getUTCDate() + days);

  return d.toISOString().slice(0, 10);
};

const diffDays = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const nameOf = (db: DemoDb, id: string | null) => (id ? (getProfile(db, id)?.fullName ?? "") : "");

const KIND_TITLE: Record<UiKind, string> = {
  undangan: "Undangan rapat",
  pengingat: "Pengingat rapat",
  dibatalkan: "Rapat dibatalkan",
  "notulen-review": "Notulen menunggu tinjauan Anda",
  "notulen-revisi": "Notulen perlu perhatian",
  "notulen-disetujui": "Notulen disetujui",
  "tugas-baru": "Tugas",
  deadline: "Batas waktu mendekat",
  terlambat: "Tugas terlambat",
  verifikasi: "Menunggu verifikasi Anda",
  "tugas-selesai": "Tugas selesai",
  keamanan: "Insiden keamanan",
};

type EntityType = "meeting" | "minute" | "action";

const hrefOf = (type: EntityType, id: string) => (type === "meeting" ? `/meetings/${id}` : type === "minute" ? `/minutes/${id}` : `/action-items/${id}`);

export function selectNotifications(db: DemoDb, actor: Actor, today: string): DemoNotification[] {
  // Momen "sekarang" untuk tenggat berwaktu (PRD 14.3). Pada tanggal simulasi yang sama dengan jam data, jam data dipakai
  // (tenggat hari ini bisa sudah lewat jamnya); pada tanggal lain yang diminta pemanggil, awal hari itu.
  const dataClock = clockIso(db);
  const nowIso = today === dataClock.slice(0, 10) ? dataClock : `${today}T00:00:00+07:00`;
  const readKeys = new Set((db.notificationReads ?? []).filter((r) => r.userId === actor.id).map((r) => r.key));
  const list: DemoNotification[] = [];
  const seen = new Set<string>();

  const meetingVisible = (id: string) => {
    const rec = db.meetings.find((m) => m.id === id);

    return !!rec && canViewMeeting(db, actor, rec);
  };

  for (const n of db.notifications.filter((x) => x.recipientId === actor.id)) {
    const allowed = n.entityType === "action" ? !!db.actions.find((a) => a.id === n.entityId && canViewAction(db, actor, a)) : meetingVisible(n.entityId);

    if (!allowed) continue;

    seen.add(`${n.kind}:${n.entityId}`);
    list.push({
      id: n.id,
      kind: n.kind,
      category: KIND_CATEGORY[n.kind],
      title: KIND_TITLE[n.kind],
      body: n.message,
      at: n.createdAt,
      href: hrefOf(n.entityType, n.entityId),
      urgent: n.kind === "terlambat" || n.kind === "dibatalkan",
      read: !!n.readAt,
    });
  }

  const add = (kind: UiKind, entityType: EntityType, entityId: string, title: string, body: string, at: string, urgent = false) => {
    const key = `${kind}:${entityId}`;

    if (seen.has(key)) return;

    seen.add(key);
    list.push({ id: key, kind, category: KIND_CATEGORY[kind], title, body, at, href: hrefOf(entityType, entityId), urgent, read: readKeys.has(key) });
  };

  for (const m of db.minutes) {
    const meeting = db.meetings.find((x) => x.id === m.meetingId);

    if (!meeting || !meetingVisible(meeting.id)) continue;

    if (m.status === "menunggu_review" && meeting.leaderId === actor.id) {
      add("notulen-review", "minute", meeting.id, KIND_TITLE["notulen-review"], `${meeting.title} — diajukan ${nameOf(db, meeting.notetakerId) || "notulis"}.`, m.updatedAt);
    }

    if ((m.status === "revisi" || m.status === "ditolak") && meeting.notetakerId === actor.id) {
      add("notulen-revisi", "minute", meeting.id, m.status === "revisi" ? "Notulen dikembalikan untuk revisi" : "Notulen ditolak", meeting.title, m.updatedAt);
    }
  }

  for (const a of db.actions) {
    if (!canViewAction(db, actor, a)) continue;

    if (a.picId === actor.id && (a.status === "belum_dimulai" || a.status === "berjalan")) {
      const days = diffDays(today, a.deadline);

      if (deadlineMoment(a.deadline, a.deadlineTime) < nowIso) {
        add("terlambat", "action", a.id, `Tugas terlambat: ${a.title}`, `${a.number} — batas waktu ${a.deadline}${a.deadlineTime ? ` ${a.deadlineTime}` : ""} sudah lewat.`, `${addDays(a.deadline, 1)}T08:00:00+07:00`, true);
      } else if (days <= 3) {
        add("deadline", "action", a.id, `Batas waktu mendekat: ${a.title}`, `${a.number} — ${days === 0 ? "jatuh tempo hari ini" : `${days} hari lagi`} (${a.deadline}${a.deadlineTime ? ` ${a.deadlineTime}` : ""}).`, `${today}T07:00:00+07:00`);
      }
    }

    if (a.verifierId === actor.id && a.status === "menunggu_verifikasi") {
      add("verifikasi", "action", a.id, `Menunggu verifikasi Anda: ${a.title}`, `${a.number} — diajukan ${nameOf(db, a.picId)}.`, a.updatedAt);
    }
  }

  for (const m of db.meetings) {
    if (m.status !== "dijadwalkan" || !meetingVisible(m.id)) continue;
    if (!db.participants.some((p) => p.meetingId === m.id && p.userId === actor.id)) continue;

    const days = diffDays(today, m.startsAt.slice(0, 10));

    if (days >= 0 && days <= 1) {
      add("pengingat", "meeting", m.id, days === 0 ? `Rapat hari ini: ${m.title}` : `Rapat besok: ${m.title}`, `${m.startsAt.slice(0, 10)} ${m.startsAt.slice(11, 16)}${m.location ? ` · ${m.location}` : ""}`, `${today}T07:00:00+07:00`);
    }
  }

  // Insiden keamanan (simulasi): hanya Super Admin; status baca memakai mekanisme yang sama, terpisah dari status insiden.
  list.push(...selectSecurityNotifications(db, actor));

  return list.sort((a, b) => b.at.localeCompare(a.at));
}
