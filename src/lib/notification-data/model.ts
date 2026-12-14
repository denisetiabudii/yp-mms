/**
 * Notifikasi produksi (logika murni): baris database + pengingat turunan -> bentuk yang dipakai layar notifikasi.
 * Aturan mengikuti Mode Demo (`selectNotifications`): judul per jenis, pengingat "rapat hari ini/besok" untuk peserta
 * rapat terjadwal, dan pengingat turunan dilewati bila sudah ada notifikasi tersimpan sejenis untuk rapat itu.
 * Tidak mengimpor Mode Demo; terpisah dari insiden keamanan.
 */
import { addDays, diffDays } from "@/lib/dates";
import { deadlineMoment } from "@/lib/deadline";
import { wibDateTime } from "@/lib/meeting-data/database";
import { TARGET_TYPE_LABEL, parseNotificationHref, targetFailure, type NotificationTarget } from "@/lib/notification-target";
import { actionLabel, type ActionFlags } from "@/lib/notification-actions";
import { doneNote } from "@/lib/notification-done";
import { KIND_CATEGORY, NOTIFICATION_TITLE, notificationTitle, type Notification, type NotificationKind, type NotificationLink } from "@/lib/notifications";

export type StoredNotificationRow = {
  id: string;
  kind: NotificationKind;
  /** "akses" = pengajuan/penyerahan: tidak terikat rekaman (penerimanya bisa tidak berhak melihat rapatnya). */
  entity_type: "meeting" | "minute" | "action" | "akses";
  /** Kosong untuk notifikasi tugas. */
  meeting_id: string | null;
  action_id?: string | null;
  message: string;
  created_at: string;
  read_at: string | null;
  /** Migrasi 20270125000000; belum diterapkan = tidak ada. */
  title?: string | null;
  links?: unknown;
};

/** Hanya tautan dalam aplikasi (bukan alamat luar atau protokol lain). */
const safeLinks = (value: unknown): NotificationLink[] =>
  Array.isArray(value)
    ? value.filter((l): l is NotificationLink => !!l && typeof l.label === "string" && typeof l.href === "string" && /^\/(?![\/\\])/.test(l.href)).slice(0, 12)
    : [];

/** Notifikasi permintaan tanpa tautan tersimpan (dibuat sebelum ada tombol): tujuan menurut isi pesannya. */
function fallbackLinks(message: string): NotificationLink[] {
  if (/^Ada permintaan akses sementara/.test(message)) return [{ label: "Tinjau permintaan akses", href: "/users/access-requests" }];
  if (/\(menu Persetujuan Admin\)/.test(message) || /^(CEO memberi Anda izin|Sebuah izin dari CEO)/.test(message)) return [{ label: "Buka Persetujuan", href: "/persetujuan-admin" }];
  if (/^(Ada permintaan persetujuan |Permintaan persetujuan )/.test(message)) return [{ label: "Buka Persetujuan", href: "/persetujuan-admin" }];
  if (/personel|[Mm]utasi|^Perpindahan/.test(message)) return [{ label: "Buka Mutasi Personel", href: "/mutasi-personel" }];

  return [];
}

export type NotificationMeetingRow = { id: string; title: string; starts_at: string; location: string | null; status: string; meeting_participants?: { user_id: string }[] };

/** Keadaan yang menurunkan pengingat notulen dan tugas (sama dengan Mode Demo). Hanya baris yang boleh dilihat pengguna. */
export type PendingState = {
  now: string;
  minutes: readonly { meeting_id: string; status: string; updated_at: string; meetings: { title: string; leader_id: string; notetaker_id: string | null } | null }[];
  actions: readonly { id: string; number: string; title: string; status: string; pic_id: string; verifier_id: string; picName: string; date: string; time: string; updated_at: string }[];
};

export type NotificationFeed = { items: Notification[]; readIds: string[]; targets: Record<string, NotificationTarget> };

/**
 * Super Admin tidak punya halaman rapat/notulen (bukan pengguna alur kerja): rapat yang dibagikan kepadanya dibaca di
 * "Rapat Dibagikan". Tujuan tombol notifikasinya diarahkan ke sana, supaya tombolnya tidak berujung ditolak.
 */
export function forSharedReader(feed: NotificationFeed): NotificationFeed {
  const shared = (href: string) => (href === "/dashboard" ? "/users/access-requests" : href.replace(/^\/(?:meetings|minutes)\/([^/?#]+).*$/, "/shared-meetings/$1"));
  const targets = Object.fromEntries(Object.entries(feed.targets).map(([key, target]) => [key, target.ok ? { ...target, href: shared(target.href) } : target]));
  const items = feed.items.map((n) => (n.links ? { ...n, links: n.links.map((l) => ({ ...l, href: shared(l.href) })) } : n));

  return { ...feed, items, targets };
}

type EntityType = StoredNotificationRow["entity_type"];

const hrefOf = (type: EntityType, id: string) => (type === "meeting" ? `/meetings/${id}` : type === "minute" ? `/minutes/${id}` : `/action-items/${id}`);

/** `meetings` hanya berisi rapat yang boleh dilihat pengguna (RLS). `today` = tanggal WIB (YYYY-MM-DD). */
export function buildNotificationFeed(
  userId: string,
  stored: readonly StoredNotificationRow[],
  meetings: readonly NotificationMeetingRow[],
  readKeys: readonly string[],
  today: string,
  pending?: PendingState,
): NotificationFeed {
  const byId = new Map(meetings.map((m) => [m.id, m]));
  const items: Notification[] = [];
  const readIds: string[] = [];
  const targets: Record<string, NotificationTarget> = {};
  const seen = new Set<string>();

  const actions = new Map((pending?.actions ?? []).map((a) => [a.id, a]));

  const target = (type: EntityType, entityId: string) => {
    if (type === "akses") {
      targets["/dashboard"] = { ok: true, href: "/dashboard", typeLabel: "Pengajuan", label: "Pengajuan dan penyerahan", context: "Lihat di Dasbor" };

      return "/dashboard";
    }

    const href = hrefOf(type, entityId);

    if (type === "action") {
      const action = actions.get(entityId);

      targets[href] = action ? { ok: true, href, typeLabel: TARGET_TYPE_LABEL.action, label: `${action.number} — ${action.title}`, context: `Batas waktu ${action.date}` } : targetFailure("missing");

      return href;
    }

    const meeting = byId.get(entityId);

    if (!meeting) {
      targets[href] = targetFailure("missing");
    } else {
      const when = wibDateTime(meeting.starts_at);

      targets[href] = { ok: true, href, typeLabel: TARGET_TYPE_LABEL[type], label: meeting.title, context: `${when.date} ${when.time}${meeting.location ? ` · ${meeting.location}` : ""}` };
    }

    return href;
  };

  /** Koordinasi akses (untuk Super Admin) dibuka di daftar pengguna. */
  const coordination = () => {
    targets["/users/coordination"] = { ok: true, href: "/users/coordination", typeLabel: "Koordinasi", label: "Rapat perlu koordinasi", context: "Hubungi pihak terkait" };

    return "/users/coordination";
  };

  /**
   * Persetujuan tindakan administrasi (permintaan, keputusan, penunjukan wakil) dibuka di Persetujuan Admin, bukan Dasbor. Pencabutan penunjukan sengaja tidak:
   * penerimanya sudah tidak berhak membuka halaman itu.
   */
  const approvals = () => {
    targets["/persetujuan-admin"] = { ok: true, href: "/persetujuan-admin", typeLabel: "Persetujuan", label: "Persetujuan Administrasi", context: "Lihat di Persetujuan Admin" };

    return "/persetujuan-admin";
  };
  const isApproval = (message: string) => /^(Ada permintaan persetujuan |Permintaan persetujuan |Anda ditunjuk sebagai wakil (penyetuju|pengusul) )/.test(message);

  for (const row of stored) {
    const entityId = (row.entity_type === "action" ? row.action_id : row.meeting_id) ?? "";

    seen.add(`${row.kind}:${entityId}`);
    items.push({
      id: row.id,
      kind: row.kind,
      category: KIND_CATEGORY[row.kind],
      title: row.title?.trim() || notificationTitle(row.kind, row.message),
      body: row.message,
      at: row.created_at,
      href: row.entity_type !== "akses" ? target(row.entity_type, entityId) : row.message.startsWith("Penanggung jawab utama ") ? coordination() : isApproval(row.message) ? approvals() : target(row.entity_type, entityId),
      urgent: row.kind === "dibatalkan" || row.kind === "terlambat",
      ...(row.entity_type === "akses" ? { links: safeLinks(row.links).length ? safeLinks(row.links) : fallbackLinks(row.message) } : {}),
    });
    if (row.read_at) readIds.push(row.id);
  }

  for (const meeting of meetings) {
    if (meeting.status !== "dijadwalkan" || !meeting.meeting_participants?.some((p) => p.user_id === userId)) continue;

    const when = wibDateTime(meeting.starts_at);
    const days = diffDays(today, when.date);
    const key = `pengingat:${meeting.id}`;

    if (days < 0 || days > 1 || seen.has(key)) continue;

    items.push({
      id: key,
      kind: "pengingat",
      category: KIND_CATEGORY.pengingat,
      title: days === 0 ? `Rapat hari ini: ${meeting.title}` : `Rapat besok: ${meeting.title}`,
      body: `${when.date} ${when.time}${meeting.location ? ` · ${meeting.location}` : ""}`,
      at: `${today}T07:00:00+07:00`,
      href: target("meeting", meeting.id),
      urgent: false,
    });
    if (readKeys.includes(key)) readIds.push(key);
  }

  const add = (kind: NotificationKind, type: EntityType, entityId: string, title: string, body: string, at: string, urgent = false) => {
    const key = `${kind}:${entityId}`;

    if (seen.has(key)) return;

    seen.add(key);
    items.push({ id: key, kind, category: KIND_CATEGORY[kind], title, body, at, href: target(type, entityId), urgent });
    if (readKeys.includes(key)) readIds.push(key);
  };

  for (const m of pending?.minutes ?? []) {
    const meeting = m.meetings;

    if (!meeting) continue;

    if (m.status === "menunggu_review" && meeting.leader_id === userId) add("notulen-review", "minute", m.meeting_id, NOTIFICATION_TITLE["notulen-review"], meeting.title, m.updated_at);
    if ((m.status === "revisi" || m.status === "ditolak") && meeting.notetaker_id === userId) add("notulen-revisi", "minute", m.meeting_id, m.status === "revisi" ? "Notulen dikembalikan untuk revisi" : "Notulen ditolak", meeting.title, m.updated_at);
  }

  for (const a of pending?.actions ?? []) {
    if (a.pic_id === userId && (a.status === "belum_dimulai" || a.status === "berjalan")) {
      const days = diffDays(today, a.date);

      if (deadlineMoment(a.date, a.time) < pending!.now) add("terlambat", "action", a.id, `Tugas terlambat: ${a.title}`, `${a.number} — batas waktu ${a.date} ${a.time} sudah lewat.`, `${addDays(a.date, 1)}T08:00:00+07:00`, true);
      else if (days <= 3) add("deadline", "action", a.id, `Batas waktu mendekat: ${a.title}`, `${a.number} — ${days === 0 ? "jatuh tempo hari ini" : `${days} hari lagi`} (${a.date} ${a.time}).`, `${today}T07:00:00+07:00`);
    }

    if (a.verifier_id === userId && a.status === "menunggu_verifikasi") add("verifikasi", "action", a.id, `Menunggu verifikasi Anda: ${a.title}`, `${a.number} — diajukan ${a.picName}.`, a.updated_at);
  }

  // Tombol tindakan menurut jenis DAN keadaan terkini (bukan keadaan saat notifikasi dibuat).
  const minutes = new Map((pending?.minutes ?? []).map((m) => [m.meeting_id, m]));

  for (const item of items) {
    const parsed = parseNotificationHref(item.href);
    const flags: ActionFlags = {};

    if (parsed?.type === "meeting") {
      const meeting = byId.get(parsed.id);

      flags.confirmNow = !!meeting && meeting.status === "dijadwalkan" && !!meeting.meeting_participants?.some((p) => p.user_id === userId);
    } else if (parsed?.type === "minute") {
      const m = minutes.get(parsed.id);

      flags.reviewNow = m?.status === "menunggu_review" && m.meetings?.leader_id === userId;
      flags.reviseNow = (m?.status === "revisi" || m?.status === "ditolak") && m.meetings?.notetaker_id === userId;
    } else if (parsed?.type === "action") {
      const a = actions.get(parsed.id);

      flags.verifyNow = a?.status === "menunggu_verifikasi" && a.verifier_id === userId;
      flags.updateTaskNow = (a?.status === "belum_dimulai" || a?.status === "berjalan") && a.pic_id === userId;
    }

    item.action = actionLabel(item.kind, flags);

    // Tanpa keadaan tertunda (modul belum ada) kita tidak tahu apakah pekerjaannya sudah selesai: jangan menebak.
    if (pending) {
      item.note = doneNote(item, flags, {
        meetingStatus: parsed?.type === "meeting" ? byId.get(parsed.id)?.status : undefined,
        minuteStatus: parsed?.type === "minute" ? minutes.get(parsed.id)?.status : undefined,
        actionStatus: (href) => {
          const link = parseNotificationHref(href);

          return link?.type === "action" ? actions.get(link.id)?.status : link?.type === "meeting" ? byId.get(link.id)?.status : undefined;
        },
        missing: targets[item.href]?.ok === false,
      });
    }
  }

  items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  return { items, readIds, targets };
}

/** Rentang waktu (ISO, WIB) yang cukup untuk pengingat hari ini dan besok. */
export const reminderWindow = (today: string) => ({ from: `${today}T00:00:00+07:00`, before: `${addDays(today, 2)}T00:00:00+07:00` });

export const unreadCount = (feed: NotificationFeed) => feed.items.filter((n) => !feed.readIds.includes(n.id)).length;
