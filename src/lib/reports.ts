/**
 * Logika laporan (FR-018) — murni (tanpa React) agar mudah diuji.
 * Semua laporan hanya memuat rapat yang boleh dilihat pengguna
 * (klasifikasi, lib/access.ts). Penegakan sebenarnya tetap di server (RLS).
 */

import { prototypeCanViewAction, prototypeCanViewMeeting, type Viewer } from "@/lib/prototype-access";
import {
  ACTION_ITEMS,
  buildDecisionRows,
  completedOnTime,
  completionRate,
  isOverdue,
  onTimeRate,
  type ActionItem,
} from "@/lib/actions";
import { diffDays } from "@/lib/dates";
import { MINUTES, type Minute } from "@/lib/minutes";
import { dateOf } from "@/lib/notifications";
import { reviewSlaDays } from "@/lib/workflow-settings";
import {
  MEETINGS,
  formatDate,
  getMeeting,
  meetingTypeName,
  type Meeting,
} from "@/lib/meetings";
import { departmentNameOf, unitNameOf, unitOptions } from "@/lib/meeting-units";

export const REPORT_TYPES = [
  { id: "kinerja", name: "Kinerja per Unit", description: "Perbandingan efektivitas rapat antarunit: rapat, notulen, keputusan, penyelesaian, dan ketepatan waktu." },
  { id: "rapat", name: "Rekap Rapat", description: "Daftar rapat per periode, unit, departemen, jenis, dan status beserta kehadiran." },
  { id: "keputusan", name: "Rekap Keputusan", description: "Keputusan rapat dan status tindak lanjutnya." },
  { id: "action", name: "Rekap Tindak Lanjut", description: "Tugas per PIC dan status, termasuk ketepatan waktu penyelesaian." },
  { id: "sla", name: "SLA Tinjauan Notulen", description: "Lama tinjauan setiap notulen yang diajukan dibandingkan batas hari pada pengaturan." },
] as const;

export type ReportType = (typeof REPORT_TYPES)[number]["id"];

export type ReportFilters = {
  from: string;
  to: string;
  unit: string;
  department: string;
  /** Jenis rapat. */
  type: string;
  meetingStatus: string;
  pic: string;
  actionStatus: string;
};

export const EMPTY_FILTERS: ReportFilters = {
  from: "",
  to: "",
  unit: "all",
  department: "all",
  type: "all",
  meetingStatus: "all",
  pic: "all",
  actionStatus: "all",
};

export type Report = { columns: string[]; rows: string[][]; summary: string };

/**
 * Sumber data laporan. Mode Demo mengirim data yang SUDAH disaring sesuai hak akses pengguna (satu sumber yang
 * sama dengan halaman lain); tanpa ini laporan memakai data prototipe lama dan penyaring prototipe (produksi).
 */
export type ReportData = { meetings: Meeting[]; actions: ActionItem[]; minutes: Minute[]; slaDays?: number };

type Ctx = {
  meetings: Meeting[];
  actions: ActionItem[];
  minutes: Minute[];
  canViewMeeting: (m: Meeting) => boolean;
  canViewAction: (a: ActionItem) => boolean;
  getMeeting: (id: string) => Meeting | undefined;
};

function legacyCtx(viewer: Viewer): Ctx {
  return {
    meetings: MEETINGS,
    actions: ACTION_ITEMS,
    minutes: MINUTES,
    canViewMeeting: (m) => prototypeCanViewMeeting(m, viewer),
    canViewAction: (a) => prototypeCanViewAction(a, viewer),
    getMeeting,
  };
}

function dataCtx(data: ReportData): Ctx {
  return { ...data, canViewMeeting: () => true, canViewAction: () => true, getMeeting: (id) => data.meetings.find((m) => m.id === id) };
}

const pct = (value: number | null) => (value === null ? "—" : `${value}%`);
const inRange = (date: string, f: ReportFilters) => (!f.from || date >= f.from) && (!f.to || date <= f.to);

function meetingMatches(m: Meeting, f: ReportFilters, ctx: Ctx) {
  return (
    ctx.canViewMeeting(m) &&
    inRange(m.date, f) &&
    (f.unit === "all" || m.unitId === f.unit) &&
    (f.department === "all" || m.departmentId === f.department) &&
    (f.type === "all" || m.typeId === f.type)
  );
}

function visibleAction(item: ActionItem, ctx: Ctx) {
  return ctx.canViewAction(item);
}

/** Tindak lanjut masuk laporan: periode memakai deadline, unit/departemen lewat rapat asal. */
function actionMatches(item: ActionItem, f: ReportFilters, ctx: Ctx) {
  if (!visibleAction(item, ctx) || !inRange(item.deadline, f)) return false;

  const meeting = item.meetingId ? ctx.getMeeting(item.meetingId) : undefined;

  if (f.unit !== "all" && meeting?.unitId !== f.unit) return false;
  if (f.department !== "all" && meeting?.departmentId !== f.department) return false;

  return (f.pic === "all" || item.pic === f.pic) && (f.actionStatus === "all" || item.status === f.actionStatus);
}

export function timelinessOf(item: ActionItem, today: string) {
  if (item.status === "Dibatalkan") return "—";
  if (item.status === "Selesai") return completedOnTime(item) ? "Tepat waktu" : "Terlambat";

  return isOverdue(item, today) ? "Terlambat (belum selesai)" : "Belum jatuh tempo";
}

/** Daftar PIC yang boleh dipilih pada filter (hanya dari tindak lanjut yang terlihat). */
export function visiblePics(viewer: Viewer, data?: ReportData) {
  const ctx = data ? dataCtx(data) : legacyCtx(viewer);

  return Array.from(new Set(ctx.actions.filter((a) => visibleAction(a, ctx)).map((a) => a.pic))).sort();
}

export function buildReport(type: ReportType, f: ReportFilters, viewer: Viewer, today: string, data?: ReportData): Report {
  const ctx = data ? dataCtx(data) : legacyCtx(viewer);

  if (type === "rapat") {
    const list = ctx.meetings.filter((m) => meetingMatches(m, f, ctx) && (f.meetingStatus === "all" || m.status === f.meetingStatus)).sort(
      (a, b) => b.date.localeCompare(a.date),
    );

    return {
      columns: ["Nomor", "Judul", "Tanggal", "Unit", "Departemen", "Jenis", "Pimpinan", "Status Rapat", "Status Notulen", "Klasifikasi", "Hadir/Diundang"],
      rows: list.map((m) => [
        m.number,
        m.title,
        formatDate(m.date),
        unitNameOf(m) ?? "",
        departmentNameOf(m) ?? "—",
        meetingTypeName(m),
        m.leader,
        m.status,
        m.minuteStatus,
        m.classification,
        `${m.participants.filter((p) => ["Hadir", "Online", "Terlambat"].includes(p.attendance)).length}/${m.participants.length}`,
      ]),
      summary: `${list.length} rapat`,
    };
  }

  if (type === "keputusan") {
    const list = buildDecisionRows(ctx.actions, ctx.minutes)
      .flatMap((row) => {
        const meeting = ctx.getMeeting(row.meetingId);

        return meeting && meetingMatches(meeting, f, ctx) ? [{ row, meeting }] : [];
      })
      .sort((a, b) => b.meeting.date.localeCompare(a.meeting.date));

    const open = list.filter(({ row }) => row.status === "Dalam tindak lanjut" || row.status === "Belum ada tindak lanjut").length;

    return {
      columns: ["Nomor Rapat", "Rapat", "Tanggal", "Keputusan", "Perlu Tindak Lanjut", "Status", "Jumlah Tindak Lanjut"],
      rows: list.map(({ row, meeting }) => [
        meeting.number,
        meeting.title,
        formatDate(meeting.date),
        row.text,
        row.needsAction ? "Ya" : "Tidak",
        row.status,
        String(row.actions.length),
      ]),
      summary: `${list.length} keputusan, ${open} masih terbuka`,
    };
  }

  if (type === "action") {
    const list = ctx.actions.filter((a) => actionMatches(a, f, ctx)).sort((a, b) => a.deadline.localeCompare(b.deadline));

    return {
      columns: ["Nomor", "Tugas", "Sumber", "PIC", "Verifikator", "Batas Waktu", "Prioritas", "Status", "Progres", "Selesai Pada", "Ketepatan Waktu"],
      rows: list.map((a) => [
        a.number,
        a.title,
        ctx.getMeeting(a.meetingId ?? "")?.title ?? "Instruksi langsung",
        a.pic,
        a.verifier,
        formatDate(a.deadline),
        a.priority,
        a.status,
        `${a.progress}%`,
        a.completedAt ? formatDate(a.completedAt.slice(0, 10)) : "—",
        timelinessOf(a, today),
      ]),
      summary: `${list.length} tindak lanjut · penyelesaian ${pct(completionRate(list))} · tepat waktu ${pct(onTimeRate(list))}`,
    };
  }

  if (type === "sla") {
    const limit = reviewSlaDays(data?.slaDays);
    const list = ctx.meetings
      .filter((m) => meetingMatches(m, f, ctx))
      .flatMap((meeting) => {
        const minute = ctx.minutes.find((n) => n.meetingId === meeting.id);
        // Pengajuan terakhir: setiap pengajuan ulang memulai hitungan tinjauan baru.
        const submitted = minute?.events.filter((e) => e.action === "Diajukan untuk tinjauan").map((e) => e.at).sort().at(-1);

        if (!minute || !submitted) return [];

        const waiting = minute.status === "Menunggu Tinjauan";
        const decided = waiting
          ? undefined
          : (minute.approvedAt ?? minute.events.filter((e) => e.at > submitted).map((e) => e.at).sort()[0]);
        const days = decided || waiting ? diffDays(dateOf(submitted), decided ? dateOf(decided) : today) : null;

        return [{ meeting, minute, submitted, decided, days }];
      })
      .sort((a, b) => b.submitted.localeCompare(a.submitted));
    const late = list.filter((r) => r.days !== null && r.days > limit).length;

    return {
      columns: ["Nomor Rapat", "Rapat", "Unit", "Pimpinan", "Diajukan", "Diputuskan", "Lama (hari)", "Status Notulen", `Batas ${limit} Hari`],
      rows: list.map((r) => [
        r.meeting.number,
        r.meeting.title,
        unitNameOf(r.meeting) ?? "",
        r.meeting.leader,
        formatDate(dateOf(r.submitted)),
        r.decided ? formatDate(dateOf(r.decided)) : "—",
        r.days === null ? "—" : String(r.days),
        r.minute.status,
        r.days === null ? "—" : r.days > limit ? "Lewat batas" : "Dalam batas",
      ]),
      summary: `${list.length} notulen diajukan, ${late} lewat batas ${limit} hari`,
    };
  }

  // kinerja per unit
  type Stats = { held: number; cancelled: number; approved: number; decisions: number; actions: ActionItem[] };
  const empty = (): Stats => ({ held: 0, cancelled: 0, approved: 0, decisions: 0, actions: [] });
  const units = unitOptions(ctx.meetings).filter((u) => f.unit === "all" || u.id === f.unit);

  const stats = new Map<string, Stats>(units.map((u) => [u.id, empty()]));

  ctx.meetings.filter((m) => meetingMatches(m, f, ctx) && stats.has(m.unitId)).forEach((m) => {
    const s = stats.get(m.unitId) as Stats;

    if (m.status === "Selesai") {
      s.held += 1;
      s.decisions += m.decisionCount;
      if (m.minuteStatus === "Disetujui") s.approved += 1;
    } else if (m.status === "Dibatalkan") {
      s.cancelled += 1;
    }
  });

  ctx.actions.filter((a) => a.meetingId && actionMatches(a, { ...f, pic: "all", actionStatus: "all" }, ctx)).forEach((a) => {
    const unitId = ctx.getMeeting(a.meetingId as string)?.unitId;
    const s = unitId ? stats.get(unitId) : undefined;

    if (s) s.actions.push(a);
  });

  const line = (label: string, s: Stats) => [
    label,
    String(s.held),
    String(s.cancelled),
    s.held ? pct(Math.round((s.approved / s.held) * 100)) : "—",
    String(s.decisions),
    String(s.actions.length),
    pct(completionRate(s.actions)),
    pct(onTimeRate(s.actions)),
    String(s.actions.filter((a) => isOverdue(a, today)).length),
  ];

  const rows = units.map((u) => line(u.name, stats.get(u.id) as Stats));
  const total = [...stats.values()].reduce(
    (sum, s) => ({
      held: sum.held + s.held,
      cancelled: sum.cancelled + s.cancelled,
      approved: sum.approved + s.approved,
      decisions: sum.decisions + s.decisions,
      actions: [...sum.actions, ...s.actions],
    }),
    empty(),
  );

  return {
    columns: ["Unit", "Rapat Selesai", "Dibatalkan", "Notulen Disetujui", "Keputusan", "Tindak Lanjut", "Penyelesaian", "Tepat Waktu", "Terlambat"],
    rows: units.length > 1 ? [...rows, line("Total", total)] : rows,
    summary: `${total.held} rapat selesai · ${total.actions.length} tindak lanjut`,
  };
}
