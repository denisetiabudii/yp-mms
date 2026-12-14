/**
 * Notifikasi dalam aplikasi (FR-014, PRD 16.1).
 *
 * Pada fase frontend, notifikasi DITURUNKAN dari data rapat, notulen, dan
 * tindak lanjut. Di produksi, tiap kejadian menulis baris ke tabel
 * `notifications` (penerima, jenis, tautan, read_at) dari Server Action/trigger,
 * dan fungsi ini digantikan query ke tabel tersebut.
 */

import { addDays, diffDays } from "@/lib/dates";
import { ACTION_ITEMS, isOpen, isOverdue } from "@/lib/actions";
import { MEETINGS, formatDate, formatTimeRange } from "@/lib/meetings";
import { MINUTES } from "@/lib/minutes";

export type NotificationKind =
  | "undangan"
  | "pengingat"
  | "permintaan"
  | "dibatalkan"
  | "notulen-review"
  | "notulen-revisi"
  | "notulen-disetujui"
  | "tugas-baru"
  | "deadline"
  | "terlambat"
  | "verifikasi"
  | "tugas-selesai"
  /** Notulen disetujui dengan keputusan yang memerlukan tindak lanjut tetapi belum punya satu pun (dibuat penjadwal). */
  | "tindak-lanjut-kosong"
  /** Insiden keamanan simulasi (hanya Super Admin pada Mode Demo). */
  | "keamanan";

/** Judul per jenis notifikasi; dipakai Mode Demo dan Produksi. */
export const NOTIFICATION_TITLE: Record<NotificationKind, string> = {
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
  "tindak-lanjut-kosong": "Keputusan belum punya tindak lanjut",
  keamanan: "Insiden keamanan",
  permintaan: "Pengajuan dan penyerahan",
};

/**
 * Judul yang sesuai ISI pesan. Beberapa peristiwa berbeda memakai jenis yang sama di database (mis. pemberian akses dan
 * penunjukan penanggung jawab berjenis "undangan"), sehingga judul per jenis saja menyesatkan.
 */
const TITLE_BY_MESSAGE: readonly [NotificationKind, RegExp, string][] = [
  ["undangan", /^Anda diberi akses edit /, "Akses edit rapat diberikan"],
  ["undangan", /^Anda diberi akses /, "Akses rapat diberikan"],
  ["undangan", /^Anda ditetapkan sebagai penanggung jawab utama /, "Anda menjadi penanggung jawab utama"],
  ["undangan", /^Anda ditetapkan sebagai penanggung jawab /, "Anda menjadi penanggung jawab rapat"],
  ["undangan", /^Anda ditetapkan sebagai notulis /, "Anda ditetapkan sebagai notulis"],
  ["pengingat", /^Jadwal rapat .* berubah /, "Jadwal rapat berubah"],
  ["permintaan", /^Ada permintaan akses sementara/, "Permintaan akses sementara"],
  ["permintaan", /^Permintaan akses sementara Anda disetujui/, "Akses sementara disetujui"],
  ["permintaan", /^Permintaan akses sementara Anda ditolak/, "Akses sementara ditolak"],
  ["permintaan", /^Akses sementara Anda sudah dicabut/, "Akses sementara dicabut"],
  ["permintaan", /^Ada penyerahan draf/, "Penyerahan draf menunggu Anda"],
  ["permintaan", /^Penyerahan draf Anda diterima/, "Penyerahan draf diterima"],
  ["permintaan", /^Penyerahan draf Anda ditolak/, "Penyerahan draf ditolak"],
  ["permintaan", /^Penyerahan draf perubahan rapat .* ditarik/, "Penyerahan draf ditarik"],
  ["permintaan", /^Penanggung jawab utama /, "Rapat perlu koordinasi akses"],
  // Persetujuan tindakan administrasi (M61, M62, M73): tanpa ini semua berjudul sama dan hanya dapat dibedakan dengan membuka satu per satu.
  ["permintaan", /^Ada permintaan persetujuan yang menunggu/, "Permintaan persetujuan menunggu Anda"],
  ["permintaan", /^Permintaan persetujuan disetujui/, "Permintaan persetujuan disetujui"],
  ["permintaan", /^Permintaan persetujuan ditolak/, "Permintaan persetujuan ditolak"],
  ["permintaan", /^Anda ditunjuk sebagai wakil penyetuju/, "Anda menjadi wakil penyetuju unit"],
  ["permintaan", /^Penunjukan Anda sebagai wakil pengusul/, "Penunjukan wakil pengusul dicabut"],
  ["permintaan", /^Penunjukan Anda sebagai wakil penyetuju/, "Penunjukan wakil penyetuju dicabut"],
];

export function notificationTitle(kind: NotificationKind, message: string): string {
  return TITLE_BY_MESSAGE.find(([k, pattern]) => k === kind && pattern.test(message))?.[2] ?? NOTIFICATION_TITLE[kind];
}

export type NotificationCategory = "Rapat" | "Notulen" | "Tugas" | "Keamanan";

export const KIND_CATEGORY: Record<NotificationKind, NotificationCategory> = {
  undangan: "Rapat",
  pengingat: "Rapat",
  dibatalkan: "Rapat",
  "notulen-review": "Notulen",
  "notulen-revisi": "Notulen",
  "notulen-disetujui": "Notulen",
  "tugas-baru": "Tugas",
  deadline: "Tugas",
  terlambat: "Tugas",
  verifikasi: "Tugas",
  "tugas-selesai": "Tugas",
  "tindak-lanjut-kosong": "Notulen",
  keamanan: "Keamanan",
  permintaan: "Rapat",
};

export type Notification = {
  /** Deterministik (jenis + objek) agar status baca bisa disimpan per pengguna. */
  id: string;
  kind: NotificationKind;
  category: NotificationCategory;
  title: string;
  body: string;
  /** ISO 8601. */
  at: string;
  href: string;
  urgent?: boolean;
  /** Label tombol tindakan (lihat notification-actions); kosong = hanya informasi, tanpa tombol. */
  action?: string | null;
  /** Penjelasan bila pekerjaan yang diminta sudah tidak perlu dilakukan (lihat notification-done); ditampilkan saat tujuannya dibuka. */
  note?: string;
  /** Tombol langsung ke tiap tindakan (satu tombol per tindakan); tampil di kartu tanpa perlu dibuka. */
  links?: NotificationLink[];
};

export type NotificationLink = { label: string; href: string };

const at = (date: string, time = "09:00") => `${date}T${time}:00+07:00`;

/** Tanggal (YYYY-MM-DD, Asia/Jakarta) dari waktu ISO. */
export function dateOf(iso: string) {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
}

export function buildNotifications(user: string, today: string): Notification[] {
  const list: Notification[] = [];

  const add = (kind: NotificationKind, id: string, title: string, body: string, when: string, href: string, urgent = false) =>
    list.push({ id: `${kind}:${id}`, kind, category: KIND_CATEGORY[kind], title, body, at: when, href, urgent });

  /* ------------------------------- Rapat ------------------------------- */
  MEETINGS.forEach((m) => {
    const participant = m.participants.find((p) => p.name === user);

    if (!participant) return;

    const detail = `${formatDate(m.date)}, ${formatTimeRange(m.startTime, m.endTime)} · ${m.location}`;

    if (m.status === "Dijadwalkan") {
      add(
        "undangan",
        m.id,
        `Undangan rapat: ${m.title}`,
        participant.attendance === "Belum konfirmasi" ? `${detail}. Mohon konfirmasi kehadiran.` : detail,
        at(addDays(m.date, -3)),
        `/meetings/${m.id}`,
      );

      const days = diffDays(today, m.date);

      if (days >= 0 && days <= 1) {
        add("pengingat", m.id, days === 0 ? `Rapat hari ini: ${m.title}` : `Rapat besok: ${m.title}`, detail, at(today, "07:00"), `/meetings/${m.id}`, days === 0);
      }
    }

    if (m.status === "Dibatalkan") {
      add("dibatalkan", m.id, `Rapat dibatalkan: ${m.title}`, `Rapat yang dijadwalkan ${formatDate(m.date)} tidak jadi dilaksanakan.`, at(m.date, "18:00"), `/meetings/${m.id}`);
    }
  });

  /* ------------------------------ Notulen ------------------------------ */
  MINUTES.forEach((minute) => {
    const meeting = MEETINGS.find((m) => m.id === minute.meetingId);

    if (!meeting) return;

    const latest = (action: string) => minute.events.find((e) => e.action === action)?.at;
    const href = `/minutes/${meeting.id}`;

    if (minute.status === "Menunggu Tinjauan" && meeting.leader === user) {
      add("notulen-review", meeting.id, `Notulen menunggu tinjauan Anda`, `${meeting.title} — diajukan ${meeting.notetaker || "notulis"}.`, latest("Diajukan untuk tinjauan") ?? at(meeting.date), href, true);
    }

    if ((minute.status === "Revisi" || minute.status === "Ditolak") && meeting.notetaker === user) {
      const when = latest("Revisi diminta") ?? latest("Ditolak") ?? at(meeting.date);

      add("notulen-revisi", meeting.id, minute.status === "Revisi" ? "Notulen dikembalikan untuk revisi" : "Notulen ditolak", meeting.title, when, href, true);
    }

    if (minute.status === "Disetujui" && meeting.notetaker === user) {
      add("notulen-disetujui", meeting.id, "Notulen disetujui", `${meeting.title} — disetujui ${minute.approvedBy ?? meeting.leader}.`, minute.approvedAt ?? latest("Disetujui") ?? at(meeting.date), href);
    }
  });

  /* ---------------------------- Tindak lanjut ---------------------------- */
  ACTION_ITEMS.forEach((item) => {
    const href = `/action-items/${item.id}`;
    const isPic = item.pic === user;
    const update = (action: string) => item.updates.find((u) => u.action === action)?.at;

    if (isPic || item.supporters.includes(user)) {
      const created = item.updates.find((u) => u.action.startsWith("Tindak lanjut dibuat"))?.at;

      if (created) {
        add("tugas-baru", item.id, `Tugas baru: ${item.title}`, `${isPic ? "Anda PIC" : "Anda pendukung"} · batas waktu ${formatDate(item.deadline)}.`, created, href);
      }
    }

    if (isPic && isOpen(item.status)) {
      const days = diffDays(today, item.deadline);

      if (isOverdue(item, today)) {
        add("terlambat", item.id, `Tugas terlambat: ${item.title}`, `Batas Waktu ${formatDate(item.deadline)} sudah lewat.`, at(addDays(item.deadline, 1), "08:00"), href, true);
      } else if (days <= 3) {
        add("deadline", item.id, `Batas waktu mendekat: ${item.title}`, `${days === 0 ? "Jatuh tempo hari ini" : `${days} hari lagi`} (${formatDate(item.deadline)}).`, at(today, "08:00"), href, days <= 1);
      }
    }

    if (item.verifier === user && item.status === "Menunggu verifikasi") {
      add("verifikasi", item.id, `Menunggu verifikasi Anda: ${item.title}`, `Diajukan ${item.pic}.`, update("Diajukan untuk verifikasi") ?? at(today), href, true);
    }

    if (isPic && item.status === "Selesai") {
      add("tugas-selesai", item.id, `Tugas diverifikasi selesai: ${item.title}`, `Diverifikasi ${item.verifier}.`, update("Diverifikasi selesai") ?? at(today), href);
    }
  });

  return list.sort((a, b) => b.at.localeCompare(a.at));
}
