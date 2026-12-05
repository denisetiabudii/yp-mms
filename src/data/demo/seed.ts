/**
 * Data awal Mode Demo (deterministik: tanpa acak, tanpa jam sistem, tanpa jaringan).
 *
 * Sumber: data contoh yang sudah ada (src/lib/meetings.ts, minutes.ts, actions.ts) dikonversi ke
 * rekaman bentuk-database dengan ID asli dipertahankan (mtg-001..005, act-001..005, u1..u10), ditambah:
 *  - 8 akun demo SINTETIS, satu per role aplikasi (tidak memakai orang nyata dan tidak menebak role dari nama);
 *  - beberapa rekaman berlabel "[DEMO]" agar setiap role punya sesuatu untuk diuji.
 * Asumsi lengkap: docs/demo-mode/feature-inventory.md (A1-A14).
 *
 * CATATAN PEMBERSIHAN: setelah semua halaman produksi dipindahkan, konversi di bawah dibekukan menjadi
 * data literal dan impor dari src/lib/{meetings,minutes,actions} dihapus.
 */

import { ACTION_ITEMS } from "@/lib/actions";
import { ATTENDANCE_STATUSES, DEPARTMENTS, MEETING_TYPES, MEETINGS, PEOPLE, UNITS } from "@/lib/meetings";
import { MINUTES } from "@/lib/minutes";
import { buildRichRecords, positionId, RICH_ORG, richAssignments, richProfiles } from "@/data/demo/seed-rich";
import {
  ACTION_STATUS_FROM_LABEL,
  CLASSIFICATION_FROM_LABEL,
  MEETING_MODE_FROM_LABEL,
  MEETING_STATUS_FROM_LABEL,
  MINUTE_STATUS_FROM_LABEL,
  PRIORITY_FROM_LABEL,
} from "@/domain/labels";
import type {
  ActionRec,
  ActionUpdateRec,
  AppRole,
  Assignment,
  DemoAccount,
  DemoDb,
  MeetingRec,
  MinuteContentRec,
  MinuteRec,
  OrgNode,
  ParticipantRec,
  Profile,
} from "@/domain/types";
import { isEligibleManager } from "@/domain/policy";

export const DEMO_DATASET_ID = "yp-mms-demo";
/** Naikkan saat bentuk atau isi seed berubah; data tersimpan dengan versi lama tidak dihapus otomatis. */
export const DEMO_DATASET_VERSION = 3;
export const DEMO_DATASET_NAME = "Data Demo YP-MMS";
export const DEMO_DATASET_DESCRIPTION =
  "Lingkungan uji lokal: organisasi, 8 akun peran, rapat, notulen, keputusan, dan tindak lanjut. Tersimpan di browser ini saja.";

/** Tanggal simulasi (BUKAN tanggal sistem): minggu tempat data awal disusun. */
export const DEMO_REFERENCE_DATE = "2026-11-10";

const GROUP_ID = "grup";
const SEED_TIME = "2026-11-01T08:00:00+07:00";

const POSITIONS = ["CEO", "Direktur", "Kepala Divisi", "Koordinator", "Manager", "Mudir", "Notulis", "Staff"] as const;

/* ------------------------------ Akun sintetis ------------------------------ */

type Synthetic = { id: string; role: AppRole; name: string; slug: string; node: string | null; position: string | null; description: string };

const SYNTHETIC: Synthetic[] = [
  { id: "demo-super-admin", role: "super_admin", name: "Demo Super Admin", slug: "super-admin", node: null, position: null, description: "Kelola organisasi, pengguna, peran, dan audit. Tidak otomatis melihat isi rapat." },
  { id: "demo-ceo", role: "ceo", name: "Demo CEO", slug: "ceo", node: GROUP_ID, position: "CEO", description: "Dasbor lintas unit. Melihat rapat Umum/Internal; Rahasia hanya dengan izin eksplisit." },
  { id: "demo-direktur", role: "direktur_unit", name: "Demo Direktur Unit", slug: "direktur-unit", node: "laz", position: "Direktur", description: "Mengelola rapat di unit LAZ." },
  { id: "demo-manager", role: "manager", name: "Demo Manager", slug: "manager", node: "laz-program", position: "Manager", description: "Mengelola rapat dan tindak lanjut departemen Program." },
  { id: "demo-kepala-divisi", role: "kepala_divisi", name: "Demo Kepala Divisi", slug: "kepala-divisi", node: "laz-fundraising", position: "Kepala Divisi", description: "Mengelola rapat divisi (departemen Fundraising)." },
  { id: "demo-notulis", role: "notulis", name: "Demo Notulis", slug: "notulis", node: "laz", position: "Notulis", description: "Menyusun draf notulen rapat yang ditugaskan dan mengajukannya." },
  { id: "demo-staff", role: "staff", name: "Demo Staff", slug: "staff", node: "laz-program", position: "Staff", description: "Melihat rapat yang diundang, mengisi kehadiran, memperbarui tugas." },
  { id: "demo-pimpinan", role: "pimpinan_rapat", name: "Demo Pimpinan Rapat", slug: "pimpinan-rapat", node: "laz", position: "Koordinator", description: "Memimpin rapat dan menyetujui atau mengembalikan notulen." },
];

export const DEMO_ACCOUNTS: DemoAccount[] = SYNTHETIC.map((s) => ({
  userId: s.id,
  email: `${s.slug}@demo.invalid`,
  password: `Demo-${s.slug}-2026`,
  description: s.description,
}));

/* -------------------------------- Konversi -------------------------------- */

const instant = (date: string, time: string) => `${date}T${time}:00+07:00`;

function buildOrg(): OrgNode[] {
  return [
    { id: GROUP_ID, parentId: null, kind: "grup", name: "Yuk Peduli Grup", code: null, isActive: true, sortOrder: 0 },
    ...UNITS.map((u, index): OrgNode => ({ id: u.id, parentId: GROUP_ID, kind: "unit", name: u.name, code: u.code, isActive: true, sortOrder: index + 1 })),
    ...DEPARTMENTS.map((d, index): OrgNode => ({ id: d.id, parentId: d.unitId, kind: "departemen", name: d.name, code: d.code, isActive: true, sortOrder: index + 1 })),
    ...RICH_ORG,
  ];
}

/** Nilai terbesar dari bagian numerik ID berawalan tertentu, untuk menyiapkan pencacah. */
function maxSuffix(ids: string[]): number {
  return ids.reduce((max, id) => Math.max(max, Number(id.match(/(\d+)$/)?.[1] ?? 0)), 0);
}

export function buildSeed(): DemoDb {
  const orgNodes = buildOrg();

  const profiles: Profile[] = [
    ...SYNTHETIC.map((s): Profile => ({ id: s.id, fullName: s.name, employeeNo: null, role: s.role, isActive: true, accountStatus: "aktif", createdAt: SEED_TIME, updatedAt: SEED_TIME })),
    // Orang pada data contoh lama: profil direktori TANPA login. Role terendah (staff): role tidak diturunkan dari nama atau jabatan.
    ...PEOPLE.map((p): Profile => ({ id: p.id, fullName: p.name, employeeNo: null, role: "staff", isActive: true, accountStatus: "aktif", createdAt: SEED_TIME, updatedAt: SEED_TIME })),
    // Pengguna fiktif tambahan (role eksplisit) agar setiap role memiliki beberapa pengguna dan tiap unit terwakili.
    ...richProfiles(),
  ];

  const assignments: Assignment[] = [
    ...SYNTHETIC.filter((s) => s.node && s.position).map((s, index): Assignment => ({ id: `asg-${String(index + 1).padStart(3, "0")}`, userId: s.id, orgNodeId: s.node!, positionId: positionId(s.position!) })),
    ...PEOPLE.map((p, index): Assignment => ({ id: `asg-${String(100 + index + 1)}`, userId: p.id, orgNodeId: p.unitId, positionId: positionId("Staff"), positionLabel: p.position })),
    ...richAssignments(),
  ];

  const idByName = new Map(profiles.map((p) => [p.fullName, p.id]));
  const uid = (name: string | undefined): string => {
    const id = name ? idByName.get(name) : undefined;

    if (!id) throw new Error(`Seed demo: pengguna "${name}" tidak ditemukan.`);

    return id;
  };

  const meetings: MeetingRec[] = [];
  const participants: ParticipantRec[] = [];
  const agendas: DemoDb["agendas"] = [];

  for (const m of MEETINGS) {
    const status = MEETING_STATUS_FROM_LABEL[m.status] as MeetingRec["status"];

    meetings.push({
      id: m.id,
      number: m.number,
      title: m.title,
      purpose: m.purpose || null,
      meetingTypeId: m.typeId,
      orgNodeId: m.departmentId ?? m.unitId,
      classification: CLASSIFICATION_FROM_LABEL[m.classification] as MeetingRec["classification"],
      status,
      mode: MEETING_MODE_FROM_LABEL[m.mode] as MeetingRec["mode"],
      location: m.location || null,
      meetingUrl: m.link ?? null,
      startsAt: instant(m.date, m.startTime),
      endsAt: instant(m.date, m.endTime),
      endMode: "fixed",
      leaderId: uid(m.leader),
      notetakerId: m.notetaker ? uid(m.notetaker) : null,
      createdBy: uid(m.leader),
      cancelledAt: status === "dibatalkan" ? instant(m.date, m.startTime) : null,
      cancelReason: status === "dibatalkan" ? "Dibatalkan (data awal)" : null,
      deletedAt: null,
      createdAt: SEED_TIME,
      updatedAt: SEED_TIME,
    });

    m.participants.forEach((p, index) => {
      participants.push({ id: `mtp-${m.id}-${index + 1}`, meetingId: m.id, userId: uid(p.name), attendanceStatus: p.attendance, absenceNote: p.note ?? null, respondedAt: p.attendance === "Belum konfirmasi" ? null : SEED_TIME, positionLabel: p.position });
    });

    m.agenda.forEach((a) => {
      agendas.push({ id: `agd-${m.id}-${a.order}`, meetingId: m.id, position: a.order, topic: a.topic, ownerId: a.owner ? uid(a.owner) : null, durationMinutes: a.durationMinutes ?? null });
    });
  }

  const minutes: MinuteRec[] = [];
  const minuteVersions: DemoDb["minuteVersions"] = [];
  const minuteEvents: DemoDb["minuteEvents"] = [];

  for (const mn of MINUTES) {
    minutes.push({
      meetingId: mn.meetingId,
      status: MINUTE_STATUS_FROM_LABEL[mn.status] as MinuteRec["status"],
      content: structuredClone(mn.content) as MinuteContentRec,
      approvedById: mn.approvedBy ? uid(mn.approvedBy) : null,
      approvedAt: mn.approvedAt ?? null,
      updatedAt: mn.versions.at(-1)?.savedAt ?? SEED_TIME,
      updatedBy: mn.versions.at(-1) ? uid(mn.versions.at(-1)!.savedBy) : null,
    });

    mn.versions.forEach((v) => minuteVersions.push({ meetingId: mn.meetingId, version: v.version, savedAt: v.savedAt, savedById: uid(v.savedBy), reason: v.reason, content: structuredClone(v.content) as MinuteContentRec }));
    [...mn.events].reverse().forEach((e, index) => minuteEvents.push({ id: `mev-${mn.meetingId}-${index + 1}`, meetingId: mn.meetingId, at: e.at, actorId: uid(e.actor), action: e.action, note: e.note ?? null }));
  }

  const actions: ActionRec[] = [];
  const actionUpdates: ActionUpdateRec[] = [];

  for (const a of ACTION_ITEMS) {
    actions.push({
      id: a.id,
      number: a.number,
      title: a.title,
      meetingId: a.meetingId ?? null,
      decisionId: a.decisionId ?? null,
      picId: uid(a.pic),
      supporterIds: a.supporters.map(uid),
      deadline: a.deadline,
      priority: PRIORITY_FROM_LABEL[a.priority] as ActionRec["priority"],
      status: ACTION_STATUS_FROM_LABEL[a.status] as ActionRec["status"],
      progress: a.progress,
      expectedResult: a.expectedResult,
      verifierId: uid(a.verifier),
      completedAt: a.completedAt ?? null,
      createdBy: uid(a.verifier),
      createdAt: SEED_TIME,
      updatedAt: a.updates[0]?.at ?? SEED_TIME,
    });

    [...a.updates].reverse().forEach((u, index) => {
      actionUpdates.push({ id: `upd-${a.id}-${index + 1}`, actionId: a.id, at: u.at, actorId: uid(u.actor), action: u.action, status: ACTION_STATUS_FROM_LABEL[u.status] as ActionUpdateRec["status"], progress: u.progress, note: u.note ?? null, obstacle: u.obstacle ?? null, evidence: u.evidence ?? null });
    });
  }

  /* ------------------------- Rekaman tambahan [DEMO] ------------------------- */

  const demoMeetings: MeetingRec[] = [
    { id: "mtg-101", number: "YP/LAZ/PRG/005/XI/2026", title: "[DEMO] Koordinasi Departemen Program", purpose: "Contoh rapat Internal yang dijadwalkan: belum ada notulen.", meetingTypeId: "koordinasi", orgNodeId: "laz-program", classification: "internal", status: "dijadwalkan", mode: "luring", location: "Ruang Program", meetingUrl: null, startsAt: instant("2026-11-12", "10:00"), endsAt: instant("2026-11-12", "11:00"), endMode: "fixed", leaderId: "demo-pimpinan", notetakerId: "demo-notulis", createdBy: "demo-manager", cancelledAt: null, cancelReason: null, deletedAt: null, createdAt: SEED_TIME, updatedAt: SEED_TIME },
    { id: "mtg-102", number: "YP/LAZ/UMUM/006/XI/2026", title: "[DEMO] Evaluasi Bulanan Unit LAZ", purpose: "Contoh rapat Umum yang sudah selesai: notulen menunggu tinjauan pimpinan rapat.", meetingTypeId: "evaluasi", orgNodeId: "laz", classification: "umum", status: "selesai", mode: "luring", location: "Ruang Rapat Utama", meetingUrl: null, startsAt: instant("2026-11-09", "09:00"), endsAt: instant("2026-11-09", "10:00"), endMode: "fixed", leaderId: "demo-pimpinan", notetakerId: "demo-notulis", createdBy: "demo-direktur", cancelledAt: null, cancelReason: null, deletedAt: null, createdAt: SEED_TIME, updatedAt: SEED_TIME },
    { id: "mtg-103", number: "YP/LAZ/UMUM/007/XI/2026", title: "[DEMO] Rapat Rahasia Direksi LAZ", purpose: "Contoh rapat Rahasia: hanya terlibat dan pemegang izin eksplisit (CEO diberi izin) yang dapat melihat.", meetingTypeId: "keputusan", orgNodeId: "laz", classification: "rahasia", status: "dijadwalkan", mode: "luring", location: "Ruang Direksi", meetingUrl: null, startsAt: instant("2026-11-13", "13:00"), endsAt: instant("2026-11-13", "14:00"), endMode: "fixed", leaderId: "demo-direktur", notetakerId: "demo-notulis", createdBy: "demo-direktur", cancelledAt: null, cancelReason: null, deletedAt: null, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  ];

  const demoRoster: Record<string, { userId: string; status: string }[]> = {
    "mtg-101": [{ userId: "demo-pimpinan", status: "Hadir" }, { userId: "demo-notulis", status: "Hadir" }, { userId: "demo-manager", status: "Belum konfirmasi" }, { userId: "demo-staff", status: "Belum konfirmasi" }],
    "mtg-102": [{ userId: "demo-pimpinan", status: "Hadir" }, { userId: "demo-notulis", status: "Hadir" }, { userId: "demo-manager", status: "Hadir" }, { userId: "demo-kepala-divisi", status: "Hadir" }, { userId: "demo-staff", status: "Izin" }],
    "mtg-103": [{ userId: "demo-direktur", status: "Hadir" }, { userId: "demo-notulis", status: "Belum konfirmasi" }],
  };

  const labelOf = (userId: string) => {
    const a = assignments.find((x) => x.userId === userId);
    const node = orgNodes.find((n) => n.id === a?.orgNodeId);
    const position = POSITIONS.find((name) => positionId(name) === a?.positionId);

    return [position, node && node.kind !== "grup" ? node.name : ""].filter(Boolean).join(" ");
  };

  for (const m of demoMeetings) {
    meetings.push(m);
    demoRoster[m.id].forEach((r, index) => participants.push({ id: `mtp-${m.id}-${index + 1}`, meetingId: m.id, userId: r.userId, attendanceStatus: r.status, absenceNote: r.status === "Izin" ? "Dinas luar kota" : r.status === "Sakit" ? "Sakit, istirahat di rumah" : null, respondedAt: r.status === "Belum konfirmasi" ? null : SEED_TIME, positionLabel: labelOf(r.userId) }));
  }

  agendas.push(
    { id: "agd-mtg-101-1", meetingId: "mtg-101", position: 1, topic: "Evaluasi program berjalan", ownerId: "demo-manager", durationMinutes: 30 },
    { id: "agd-mtg-101-2", meetingId: "mtg-101", position: 2, topic: "Rencana kegiatan bulan depan", ownerId: "demo-pimpinan", durationMinutes: 30 },
    { id: "agd-mtg-102-1", meetingId: "mtg-102", position: 1, topic: "Capaian operasional bulan berjalan", ownerId: "demo-pimpinan", durationMinutes: 30 },
    { id: "agd-mtg-102-2", meetingId: "mtg-102", position: 2, topic: "Tindak lanjut perbaikan layanan", ownerId: "demo-manager", durationMinutes: 30 },
    { id: "agd-mtg-103-1", meetingId: "mtg-103", position: 1, topic: "Pembahasan kebijakan strategis (terbatas)", ownerId: "demo-direktur", durationMinutes: 60 },
  );

  const accessGrants: DemoDb["accessGrants"] = [{ id: "acc-001", meetingId: "mtg-103", userId: "demo-ceo", grantedBy: "demo-direktur", note: "Izin eksplisit untuk CEO", createdAt: SEED_TIME }];

  const content102: MinuteContentRec = {
    agendaNotes: [
      { agendaOrder: 1, discussion: "Capaian layanan bulan ini 92% dari target; dua titik layanan masih di bawah standar." },
      { agendaOrder: 2, discussion: "Disepakati perbaikan alur antrean dan pelatihan singkat bagi petugas layanan." },
    ],
    conclusion: "Layanan secara umum baik; perbaikan fokus pada dua titik layanan yang tertinggal.",
    obstacles: "Jadwal petugas bentrok dengan kegiatan lapangan.",
    recommendations: "Susun jadwal bergilir petugas layanan.",
    decisions: [
      { id: "d1", text: "Alur antrean di dua titik layanan diperbaiki bulan ini.", basis: "Capaian di bawah standar.", needsAction: true },
      { id: "d2", text: "Evaluasi layanan dilanjutkan bulanan.", basis: "Pemantauan berkelanjutan.", needsAction: false },
    ],
  };

  minutes.push({ meetingId: "mtg-102", status: "menunggu_review", content: content102, approvedById: null, approvedAt: null, updatedAt: "2026-11-09T14:00:00+07:00", updatedBy: "demo-notulis" });
  minuteVersions.push({ meetingId: "mtg-102", version: 1, savedAt: "2026-11-09T14:00:00+07:00", savedById: "demo-notulis", reason: "Diajukan untuk tinjauan", content: structuredClone(content102) });
  minuteEvents.push(
    { id: "mev-mtg-102-1", meetingId: "mtg-102", at: "2026-11-09T13:30:00+07:00", actorId: "demo-notulis", action: "Notulen dibuat", note: null },
    { id: "mev-mtg-102-2", meetingId: "mtg-102", at: "2026-11-09T14:00:00+07:00", actorId: "demo-notulis", action: "Diajukan untuk tinjauan", note: "Versi 1" },
  );

  actions.push({ id: "act-101", number: "AI-101", title: "Perbaiki alur antrean di dua titik layanan", meetingId: "mtg-102", decisionId: "d1", picId: "demo-staff", supporterIds: ["demo-manager"], deadline: "2026-11-20", priority: "tinggi", status: "berjalan", progress: 40, expectedResult: "Waktu tunggu rata-rata turun di bawah 10 menit.", verifierId: "demo-pimpinan", completedAt: null, createdBy: "demo-pimpinan", createdAt: "2026-11-09T14:30:00+07:00", updatedAt: "2026-11-09T16:00:00+07:00" });
  actionUpdates.push(
    { id: "upd-act-101-1", actionId: "act-101", at: "2026-11-09T14:30:00+07:00", actorId: "demo-pimpinan", action: "Tindak lanjut dibuat", status: "belum_dimulai", progress: 0, note: null, obstacle: null, evidence: null },
    { id: "upd-act-101-2", actionId: "act-101", at: "2026-11-09T16:00:00+07:00", actorId: "demo-staff", action: "Progres diperbarui", status: "berjalan", progress: 40, note: "Pemetaan alur antrean selesai.", obstacle: null, evidence: null },
  );

  /* ----------------- Data demo diperkaya (rapat, notulen, tugas, riwayat) ----------------- */

  const rich = buildRichRecords({ profiles, orgNodes, labelOf, existingNumbers: meetings.map((m) => m.number ?? "") });

  meetings.push(...rich.meetings);
  participants.push(...rich.participants);
  agendas.push(...rich.agendas);
  accessGrants.push(...rich.accessGrants);
  minutes.push(...rich.minutes);
  minuteVersions.push(...rich.minuteVersions);
  minuteEvents.push(...rich.minuteEvents);
  actions.push(...rich.actions);
  actionUpdates.push(...rich.actionUpdates);

  /* -------------------------------- Pencacah -------------------------------- */

  const counters: Record<string, number> = {
    clock: 0,
    mtg: maxSuffix(meetings.map((m) => m.id)),
    mtp: 1000,
    agd: 1000,
    acc: maxSuffix(accessGrants.map((g) => g.id)),
    act: maxSuffix(actions.map((a) => a.id)),
    actnum: maxSuffix(actions.map((a) => a.number)),
    upd: 1000,
    mev: 1000,
    chg: 0,
    ntf: 0,
    aud: 0,
    usr: 0,
    asg: 1000,
    org: 1000,
  };

  for (const m of meetings) {
    const match = m.number?.match(/^YP\/([^/]+)\/[^/]+\/(\d+)\/[^/]+\/(\d{4})$/);

    if (match) {
      const key = `seq:${match[1]}:${match[3]}`;

      counters[key] = Math.max(counters[key] ?? 0, Number(match[2]));
    }
  }

  const db: DemoDb = {
    profiles,
    accounts: structuredClone(DEMO_ACCOUNTS),
    orgNodes,
    positions: POSITIONS.map((name) => ({ id: positionId(name), name, isActive: true })),
    assignments,
    meetingTypes: MEETING_TYPES.map((t) => ({ id: t.id, name: t.name })),
    meetings,
    participants,
    agendas,
    accessGrants,
    meetingManagers: [],
    meetingChanges: rich.meetingChanges,
    minutes,
    minuteVersions,
    minuteEvents,
    actions,
    actionUpdates,
    notifications: rich.notifications,
    notificationReads: [],
    audit: rich.audit,
    counters,
    settings: { attendanceStatuses: [...ATTENDANCE_STATUSES], referenceDate: DEMO_REFERENCE_DATE },
  };

  // Penanggung jawab: pembuat bila layak, selain itu pimpinan bila layak. Rapat Rahasia contoh yang keduanya tidak layak
  // diberi pengelola layak pertama (data fiktif; migrasi produksi tidak pernah memilih sembarang pengguna).
  for (const m of db.meetings) {
    const candidate = [m.createdBy, m.leaderId].find((id) => isEligibleManager(db, id, m)) ?? (m.classification === "rahasia" ? db.profiles.find((p) => isEligibleManager(db, p.id, m))?.id : undefined);

    if (candidate) db.meetingManagers.push({ meetingId: m.id, userId: candidate, assignedBy: null, createdAt: SEED_TIME });
  }

  return db;
}
