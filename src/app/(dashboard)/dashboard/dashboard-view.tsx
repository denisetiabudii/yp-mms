"use client";

import dynamic from "next/dynamic";
import { isMinuteComplete } from "@/lib/minutes";
import * as React from "react";
import Link from "@/components/app-link";
import {
  AlertTriangle,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FileText,
  Vote,
} from "lucide-react";

import { useMeetingLookup, useMinutesList } from "@/components/auth/data-source";
import { useVisibleActions } from "@/components/auth/viewer-provider";
import type { Meeting } from "@/lib/meeting-data/model";
import { Badge } from "@/components/ui/badge";
import { ShortList } from "@/components/ui/short-list";
import type { ModuleId } from "@/lib/module-identity";
import {
  buildDecisionRows,
  completionRate,
  decisionStatusStyles,
  isOverdue,
  onTimeRate,
  priorityStyles,
  todayJakarta,
  type ActionItem,
} from "@/lib/actions";
import { MONTH_NAMES, addMonths, diffDays, parseISO } from "@/lib/dates";
import {
  formatDate,
  formatTimeRange,
  meetingTypeName,
  minuteStatusStyles,
  typeOptions,
} from "@/lib/meetings";
import { departmentOptions, unitNameOf, unitOptions } from "@/lib/meeting-units";
import { compactFilterClass as selectClass } from "@/components/ui/form-styles";

type Period = "bulan" | "tahun" | "rentang" | "semua";

// Pustaka grafik besar: dimuat sesudah halaman tampil. Angkanya tetap terbaca (daftar tersembunyi) selagi grafik dimuat.
const BarsChart = dynamic(() => import("./bars-chart").then((m) => m.BarsChart), { ssr: false });
const TrendLine = dynamic(() => import("./bars-chart").then((m) => m.TrendLine), { ssr: false });
const Donut = dynamic(() => import("./bars-chart").then((m) => m.Donut), { ssr: false });

const PANEL = "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm";

/** Kartu angka: ikon dalam kotak berwarna identitas modul, lalu angka besar dan labelnya. "danger" = semantik (bukan modul). */
function Stat({
  label,
  value,
  hint,
  icon: Icon,
  module,
  href,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  module: ModuleId | "danger";
  href?: string;
}) {
  const inner = (
    <div className="flex h-full flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <span className="min-h-10 min-w-0 text-sm font-medium leading-5 text-slate-600">{label}</span>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--identity-soft) text-(--identity-strong)">
          <Icon className="size-4" />
        </span>
      </div>
      <span className="mt-1 text-3xl font-extrabold tracking-tight text-slate-900">{value}</span>
      {hint && <span className="mt-1 text-xs text-slate-500">{hint}</span>}
    </div>
  );

  return (
    <div data-module={module} className={`${PANEL} transition hover:-translate-y-0.5 hover:shadow-md`}>
      {href ? (
        <Link href={href} className="block h-full rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-(--identity)">
          {inner}
        </Link>
      ) : (
        inner
      )}
    </div>
  );
}

/** Panel berjudul: kepala terpisah jelas dari isinya. */
function Panel({ title, hint, module, className = "", children }: { title: string; hint?: string; module: ModuleId; className?: string; children: React.ReactNode }) {
  return (
    <section data-module={module} className={`${PANEL} ${className}`}>
      <div className="flex items-start gap-3 border-b border-slate-200 px-5 py-4">
        <span aria-hidden="true" className="mt-0.5 h-5 w-1 shrink-0 rounded-full bg-(--identity)" />
        <div className="min-w-0">
          <h2 className="text-base font-bold">{title}</h2>
          {hint && <p className="text-xs text-slate-500">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/** Persentase sebagai bilah kemajuan; "—" bila belum ada data. */
function Meter({ label, value }: { label: string; value: number | null }) {
  return (
    <div>
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-slate-600">{label}</span>
        <strong className="shrink-0 text-base text-slate-900">{value === null ? "—" : `${value}%`}</strong>
      </p>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? 0} className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full bg-(--identity)" style={{ width: `${value ?? 0}%` }} />
      </div>
    </div>
  );
}

/** Grafik batang (Recharts, PRD §11). Nilai tetap tersedia sebagai daftar teks untuk pembaca layar. */
function Bars({
  items,
  suffix = "",
  max,
  height = "h-40",
}: {
  items: { label: string; value: number | null }[];
  suffix?: string;
  max?: number;
  height?: string;
}) {
  const data = items.map((item) => ({ label: item.label, value: item.value ?? 0, raw: item.value }));
  const text = (item: { label: string; value: number | null }) => `${item.label}: ${item.value === null ? "tidak ada data" : `${item.value}${suffix}`}`;

  return (
    <div className={`relative ${height}`} role="group" aria-label={items.map(text).join("; ")}>
      <BarsChart data={data} suffix={suffix} max={max} title={`Grafik: ${items.map(text).join("; ")}`} />
      <ul className="sr-only">{items.map((item) => <li key={item.label}>{text(item)}</li>)}</ul>
    </div>
  );
}

export function DashboardView({ meetings: allMeetings, notices, intro }: { meetings: Meeting[]; /** Pemberitahuan dan pekerjaan tertunda, ditampilkan di bawah judul. */ notices?: React.ReactNode; /** Sapaan dan ringkasan hari ini (Produksi), di atas judul. */ intro?: React.ReactNode }) {
  const allActions = useVisibleActions();
  const getMeeting = useMeetingLookup();
  const MINUTES_LIST = useMinutesList();
  const [period, setPeriod] = React.useState<Period>("bulan");
  const [rangeFrom, setRangeFrom] = React.useState("");
  const [rangeTo, setRangeTo] = React.useState("");
  const [unit, setUnit] = React.useState("all");
  const [department, setDepartment] = React.useState("all");
  const [type, setType] = React.useState("all");
  const [leader, setLeader] = React.useState("all");

  // Saringan departemen, jenis, dan pimpinan berlaku untuk rapat serta keputusan dan tugas yang berasal darinya;
  // instruksi langsung tidak punya ketiganya sehingga hanya ikut saat saringan itu tidak dipakai.
  const meetingFiltered = department !== "all" || type !== "all" || leader !== "all";
  const MEETINGS = allMeetings.filter(
    (m) => (department === "all" || m.departmentId === department) && (type === "all" || m.typeId === type) && (leader === "all" || m.leader === leader),
  );
  const visibleMeetingIds = new Set(MEETINGS.map((m) => m.id));
  const ACTION_ITEMS = meetingFiltered ? allActions.filter((a) => a.meetingId && visibleMeetingIds.has(a.meetingId)) : allActions;
  const departments = departmentOptions(allMeetings, unit);
  const leaders = Array.from(new Set(allMeetings.map((m) => m.leader).filter(Boolean))).sort((a, b) => a.localeCompare(b, "id"));

  const today = todayJakarta();
  const monthKey = today.slice(0, 7);
  const yearKey = today.slice(0, 4);

  const inUnit = (unitId?: string) => unit === "all" || unitId === unit;
  const inPeriod = (date: string) =>
    period === "semua" ||
    (period === "rentang" ? (!rangeFrom || date >= rangeFrom) && (!rangeTo || date <= rangeTo) : period === "bulan" ? date.startsWith(monthKey) : date.startsWith(yearKey));

  const unitOfAction = (item: ActionItem) => (item.meetingId ? getMeeting(item.meetingId)?.unitId : undefined);

  /* Rapat (rapat dibatalkan tidak dihitung — PRD 14.3) */
  const held = MEETINGS.filter((m) => m.status !== "Dibatalkan" && inUnit(m.unitId));
  const heldInPeriod = held.filter((m) => inPeriod(m.date));
  const meetingsToday = held.filter((m) => m.date === today).length;
  const meetingsMonth = held.filter((m) => m.date.startsWith(monthKey)).length;
  const meetingsYear = held.filter((m) => m.date.startsWith(yearKey)).length;

  /* Notulen */
  const minuteCount = (...statuses: string[]) =>
    heldInPeriod.filter((m) => statuses.includes(m.minuteStatus)).length;

  const reviewList = heldInPeriod.filter((m) => m.minuteStatus === "Menunggu Tinjauan");

  /* Keputusan */
  const decisions = buildDecisionRows(ACTION_ITEMS, MINUTES_LIST).filter((row) => {
    const meeting = getMeeting(row.meetingId);

    return meeting && visibleMeetingIds.has(meeting.id) && inUnit(meeting.unitId) && inPeriod(meeting.date);
  });
  const needAction = decisions.filter((row) => row.needsAction).length;
  const openDecisions = decisions.filter(
    (row) => row.status === "Dalam tindak lanjut" || row.status === "Belum ada tindak lanjut",
  );

  /* Tindak lanjut: masuk periode bila deadline-nya berada di periode */
  const actions = ACTION_ITEMS.filter(
    (item) => (unit === "all" || unitOfAction(item) === unit) && inPeriod(item.deadline),
  );
  const count = (status: ActionItem["status"]) => actions.filter((item) => item.status === status).length;
  const overdue = actions.filter((item) => isOverdue(item, today));
  const attention = actions
    .filter((item) => {
      if (item.status === "Selesai" || item.status === "Dibatalkan") return false;

      return isOverdue(item, today) || diffDays(today, item.deadline) <= 3;
    })
    .sort((a, b) => a.deadline.localeCompare(b.deadline));

  const completion = completionRate(actions);
  const onTime = onTimeRate(actions);

  /* Agenda terdekat */
  const upcoming = MEETINGS.filter(
    (m) => inUnit(m.unitId) && m.date >= today && (m.status === "Dijadwalkan" || m.status === "Berlangsung"),
  )
    .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`))
    .slice(0, 4);

  /* Rapat per unit (mengikuti filter periode) */
  /* Indikator (PRD 3): kelengkapan notulen rapat selesai dan keputusan yang sudah punya tindak lanjut ber-PIC. */
  const finished = heldInPeriod.filter((m) => m.status === "Selesai");
  const minutesComplete = finished.length ? Math.round((finished.filter((m) => m.minuteStatus === "Disetujui").length / finished.length) * 100) : null;
  const completeMinutes = finished.length ? Math.round((finished.filter((m) => isMinuteComplete(MINUTES_LIST.find((n) => n.meetingId === m.id))).length / finished.length) * 100) : null;
  const picCoverage = needAction ? Math.round((decisions.filter((row) => row.needsAction && row.actions.length > 0).length / needAction) * 100) : null;

  /* Kendala yang dicatat pada notulen rapat dalam saringan */
  const obstacles = heldInPeriod
    .flatMap((meeting) => {
      const text = MINUTES_LIST.find((n) => n.meetingId === meeting.id)?.content.obstacles.trim();

      return text ? [{ meeting, text }] : [];
    })
    .sort((a, b) => b.meeting.date.localeCompare(a.meeting.date))
    .slice(0, 5);

  /* Rapat per departemen (mengikuti saringan unit dan periode) */
  const perDepartment = Array.from(
    heldInPeriod.reduce((map, m) => {
      const label = m.departmentId ? (departmentOptions(allMeetings, m.unitId).find((d) => d.id === m.departmentId)?.name ?? m.departmentId) : "Tanpa departemen";
      const key = `${unitNameOf(m)} · ${label}`;

      return map.set(key, (map.get(key) ?? 0) + 1);
    }, new Map<string, number>()),
  ).sort((a, b) => b[1] - a[1]);

  const units = unitOptions(allMeetings);

  /* Tren 6 bulan terakhir */
  const months = Array.from({ length: 6 }, (_, i) => addMonths(`${today.slice(0, 7)}-01`, i - 5));
  // Dua penilaian rapat per bulan: terlaksana sampai selesai, dan dibatalkan. Rapat yang masih dijadwalkan atau berlangsung belum dinilai.
  const trendMeetings = months.map((first) => {
    const inMonth = MEETINGS.filter((m) => inUnit(m.unitId) && m.date.startsWith(first.slice(0, 7)));

    return {
      label: MONTH_NAMES[parseISO(first).month - 1].slice(0, 3),
      selesai: inMonth.filter((m) => m.status === "Selesai").length,
      batal: inMonth.filter((m) => m.status === "Dibatalkan").length,
    };
  });
  const trendCompletion = months.map((first) => {
    const monthActions = ACTION_ITEMS.filter(
      (item) =>
        item.deadline.startsWith(first.slice(0, 7)) && (unit === "all" || unitOfAction(item) === unit),
    );

    return { label: MONTH_NAMES[parseISO(first).month - 1].slice(0, 3), value: completionRate(monthActions) };
  });

  const periodLabel = period === "bulan" ? "bulan ini" : period === "tahun" ? "tahun ini" : period === "rentang" ? `${rangeFrom || "awal"} s.d. ${rangeTo || "kini"}` : "seluruh periode";

  const departmentMax = Math.max(1, ...perDepartment.map(([, value]) => value));
  const trendSeries = [
    { key: "selesai", name: "Selesai", color: "var(--viz-1)" },
    { key: "batal", name: "Dibatalkan", color: "var(--viz-2)", dashed: true },
  ];
  const trendTotals = { selesai: trendMeetings.reduce((sum, m) => sum + m.selesai, 0), batal: trendMeetings.reduce((sum, m) => sum + m.batal, 0) };
  const trendText = trendMeetings.map((item) => `${item.label}: ${item.selesai} selesai, ${item.batal} dibatalkan`).join("; ");

  // Warna mengikuti unit (bukan peringkat setelah disaring): lima unit dengan rapat terbanyak dari SELURUH data mendapat warna tetap, sisanya "Lainnya".
  const coloured = units
    .map((u) => ({ id: u.id, code: u.code, name: u.name, all: allMeetings.filter((m) => m.status !== "Dibatalkan" && m.unitId === u.id).length }))
    .sort((a, b) => b.all - a.all || a.name.localeCompare(b.name, "id"))
    .slice(0, 5);
  const countIn = (unitId: string) => MEETINGS.filter((m) => m.status !== "Dibatalkan" && m.unitId === unitId && inPeriod(m.date)).length;
  const others = units.filter((u) => !coloured.some((c) => c.id === u.id)).reduce((sum, u) => sum + countIn(u.id), 0);
  const slices = [
    ...coloured.map((c, i) => ({ label: c.code, name: c.name, value: countIn(c.id), color: `var(--viz-${i + 1})` })),
    { label: "Lainnya", name: "Unit lainnya", value: others, color: "var(--viz-other)" },
  ].filter((slice) => slice.value > 0);
  const unitTotal = slices.reduce((sum, slice) => sum + slice.value, 0);
  const unitText = slices.map((slice) => `${slice.name}: ${slice.value} rapat`).join("; ");

  return (
    <div className="space-y-6">
      {intro}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dasbor</h1>
          <p className="text-sm text-slate-500">Ringkasan rapat, keputusan, dan tindak lanjut ({periodLabel}).</p>
        </div>

        <div className="flex flex-wrap gap-2 xl:justify-end">
          <select aria-label="Periode" value={period} onChange={(e) => setPeriod(e.target.value as Period)} className={selectClass}>
            <option value="bulan">Bulan ini</option>
            <option value="tahun">Tahun ini</option>
            <option value="rentang">Rentang tanggal</option>
            <option value="semua">Semua periode</option>
          </select>
          {period === "rentang" && (
            <>
              <input type="date" aria-label="Dari tanggal" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} className={selectClass} />
              <input type="date" aria-label="Sampai tanggal" value={rangeTo} min={rangeFrom || undefined} onChange={(e) => setRangeTo(e.target.value)} className={selectClass} />
            </>
          )}

          <select aria-label="Unit" value={unit} onChange={(e) => { setUnit(e.target.value); setDepartment("all"); }} className={selectClass}>
            <option value="all">Semua Unit</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
          <select aria-label="Departemen" value={department} onChange={(e) => setDepartment(e.target.value)} disabled={unit === "all" || departments.length === 0} className={selectClass}>
            <option value="all">{unit === "all" ? "Pilih unit dahulu" : "Semua Departemen"}</option>
            {departments.map((d) => (<option key={d.id} value={d.id}>{d.name}</option>))}
          </select>
          <select aria-label="Jenis rapat" value={type} onChange={(e) => setType(e.target.value)} className={selectClass}>
            <option value="all">Semua Jenis</option>
            {typeOptions(allMeetings).map((t) => (<option key={t.id} value={t.id}>{t.name}</option>))}
          </select>
          <select aria-label="Pimpinan rapat" value={leader} onChange={(e) => setLeader(e.target.value)} className={selectClass}>
            <option value="all">Semua Pimpinan</option>
            {leaders.map((name) => (<option key={name} value={name}>{name}</option>))}
          </select>
        </div>
      </div>

      {notices}

      {/* ANGKA UTAMA */}
      <section aria-label="Rapat dan notulen" className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider">Rapat dan Notulen</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Rapat Hari Ini" value={meetingsToday} hint={`${meetingsMonth} bulan ini · ${meetingsYear} tahun ini`} icon={CalendarCheck} module="meetings" href="/calendar" />
          <Stat label="Notulen Draf" value={minuteCount("Draf", "Revisi", "Ditolak")} hint="Termasuk revisi/ditolak" icon={FileText} module="minutes" href="/minutes" />
          <Stat label="Menunggu Persetujuan" value={minuteCount("Menunggu Tinjauan")} icon={CalendarClock} module="approvals" href="/approvals" />
          <Stat label="Notulen Disetujui" value={minuteCount("Disetujui")} icon={CheckCircle2} module="minutes" href="/minutes" />
        </div>
      </section>

      <section aria-label="Keputusan dan tindak lanjut" className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider">Keputusan dan Tindak Lanjut</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Keputusan Perlu Tindak Lanjut" value={needAction} hint={`${openDecisions.length} masih terbuka`} icon={Vote} module="minutes" href="/decisions" />
          <Stat label="Tindak Lanjut Berjalan" value={count("Belum dimulai") + count("Berjalan")} hint={`${count("Menunggu verifikasi")} menunggu verifikasi`} icon={ClipboardList} module="actions" href="/action-items" />
          <Stat label="Tindak Lanjut Terlambat" value={overdue.length} hint={`${count("Selesai")} selesai`} icon={AlertTriangle} module="danger" href="/action-items" />
          <Stat
            label="Penyelesaian / Tepat Waktu"
            value={`${completion ?? "—"}${completion !== null ? "%" : ""} / ${onTime ?? "—"}${onTime !== null ? "%" : ""}`}
            hint="Tugas selesai / selesai sebelum batas waktu"
            icon={CheckCircle2}
            module="actions"
          />
        </div>
      </section>

      {/* GRAFIK UTAMA DAN INDIKATOR */}
      <div className="grid gap-4 xl:grid-cols-12">
        <Panel title="Tren Rapat (6 bulan)" hint="Rapat selesai dan dibatalkan per bulan." module="meetings" className="xl:col-span-8">
          <div className="p-5">
            <ul aria-label="Keterangan garis" className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {trendSeries.map((line) => (
                <li key={line.key} className="flex items-center gap-2">
                  <span aria-hidden="true" className={`w-6 border-t-2 ${line.dashed ? "border-dashed" : ""}`} style={{ borderColor: line.color }} />
                  <span className="text-slate-600">{line.name}</span>
                  <strong className="text-slate-900">{trendTotals[line.key as keyof typeof trendTotals]}</strong>
                </li>
              ))}
            </ul>
            <div className="h-64" role="group" aria-label={trendText}>
              <TrendLine data={trendMeetings} series={trendSeries} unit="rapat" title={`Grafik: ${trendText}`} />
              <ul className="sr-only">{trendMeetings.map((item) => <li key={item.label}>{item.label}: {item.selesai} selesai, {item.batal} dibatalkan</li>)}</ul>
            </div>
          </div>
        </Panel>
        <Panel title="Indikator Kelengkapan" hint="Mengikuti saringan dan periode di atas." module="minutes" className="xl:col-span-4">
          <div className="space-y-4 p-5 text-sm">
            <Meter label="Rapat selesai dengan notulen lengkap (field wajib terisi)" value={completeMinutes} />
            <Meter label="Rapat selesai dengan notulen disetujui" value={minutesComplete} />
            <Meter label="Keputusan yang sudah punya tindak lanjut ber-PIC" value={picCoverage} />
          </div>
        </Panel>

        <Panel title="Rapat per Unit" module="meetings" className="xl:col-span-4">
          {unitTotal === 0 ? <p className="p-5 text-sm text-slate-500">Tidak ada rapat pada saringan ini.</p> : (
            <div className="flex flex-col items-center gap-4 p-5">
              <div className="relative size-40" role="group" aria-label={unitText}>
                <Donut data={slices} unit="rapat" title={`Grafik: ${unitText}`} />
                <p aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-extrabold text-slate-900">{unitTotal}</span>
                  <span className="text-xs text-slate-500">rapat</span>
                </p>
              </div>
              <ul className="w-full space-y-1.5 text-sm">
                {slices.map((slice) => (
                  <li key={slice.label} className="flex items-center gap-2">
                    <span aria-hidden="true" className="size-3 shrink-0 rounded-sm" style={{ background: slice.color }} />
                    <span className="min-w-0 flex-1 truncate text-slate-700" title={slice.name}>{slice.name}</span>
                    <strong className="text-slate-900">{slice.value}</strong>
                    <span className="w-10 shrink-0 text-right text-xs text-slate-500">{Math.round((slice.value / unitTotal) * 100)}%</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
        <Panel title="Tren Penyelesaian Tugas" hint="Berdasarkan bulan batas waktu." module="actions" className="xl:col-span-4">
          <div className="p-5"><Bars items={trendCompletion} suffix="%" max={100} /></div>
        </Panel>
        <Panel title="Rapat per Departemen" module="meetings" className="xl:col-span-4">
          {perDepartment.length === 0 ? <p className="p-5 text-sm text-slate-500">Tidak ada rapat pada saringan ini.</p> : (
            <ShortList className="space-y-3 p-5 text-sm">
              {perDepartment.map(([label, value]) => (
                <li key={label}>
                  <p className="flex justify-between gap-3"><span className="min-w-0 truncate text-slate-700" title={label}>{label}</span><strong className="text-slate-900">{value}</strong></p>
                  <div aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-(--identity)" style={{ width: `${(value / departmentMax) * 100}%` }} /></div>
                </li>
              ))}
            </ShortList>
          )}
        </Panel>
      </div>

      {/* DAFTAR: dua kolom yang mengalir sendiri-sendiri. */}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <Panel title="Agenda Rapat Terdekat" module="meetings">
              {upcoming.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">Tidak ada rapat terjadwal.</p>
              ) : (
                <ShortList>
                  {upcoming.map((m) => (
                    <li key={m.id}>
                      <Link href={`/meetings/${m.id}`} className="block px-5 py-3 transition hover:bg-(--identity-soft)">
                        <p className="line-clamp-2 font-semibold text-slate-900">{m.title}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {formatDate(m.date)} · {formatTimeRange(m.startTime, m.endTime)} · {unitNameOf(m)}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ShortList>
              )}
          </Panel>
          <Panel title="Keputusan yang Belum Selesai" module="minutes">
              {openDecisions.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">Semua keputusan telah selesai ditindaklanjuti.</p>
              ) : (
                <ShortList>
                  {openDecisions.map((row) => (
                    <li key={row.key} className="flex items-start justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="line-clamp-2 font-semibold text-slate-900" title={row.text}>{row.text}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{getMeeting(row.meetingId)?.title}</p>
                      </div>
                      <Badge variant="outline" className={`shrink-0 ${decisionStatusStyles[row.status]}`}>{row.status}</Badge>
                    </li>
                  ))}
                </ShortList>
              )}
          </Panel>
        </div>
        <div className="min-w-0 space-y-4">
          <Panel title="Tugas Perlu Perhatian" hint="Terlambat atau jatuh tempo dalam 3 hari." module="actions">
              {attention.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">Tidak ada tugas yang mendesak.</p>
              ) : (
                <ShortList>
                  {attention.map((item) => {
                    const late = isOverdue(item, today);
                    const obstacle = item.updates.find((u) => u.obstacle)?.obstacle;

                    return (
                      <li key={item.id}>
                        <Link href={`/action-items/${item.id}`} className="block px-5 py-3 transition hover:bg-(--identity-soft)">
                          <div className="flex items-start justify-between gap-3">
                            <p className="line-clamp-2 min-w-0 font-semibold text-slate-900" title={item.title}>{item.title}</p>
                            <Badge variant="outline" className={`shrink-0 ${priorityStyles[item.priority]}`}>{item.priority}</Badge>
                          </div>
                          <p className={`mt-1 text-xs ${late ? "font-medium text-red-600" : "text-muted-foreground"}`}>
                            {item.pic} · {formatDate(item.deadline)}{item.deadlineTime ? ` ${item.deadlineTime}` : ""} {late ? "(terlambat)" : `(${diffDays(today, item.deadline)} hari lagi)`}
                          </p>
                          {obstacle && <p className="mt-1 line-clamp-2 text-xs text-orange-700">Hambatan: {obstacle}</p>}
                        </Link>
                      </li>
                    );
                  })}
                </ShortList>
              )}
          </Panel>
          <Panel title="Notulen yang Perlu Ditinjau" module="approvals">
              {reviewList.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">Tidak ada notulen menunggu tinjauan.</p>
              ) : (
                <ShortList>
                  {reviewList.map((m) => (
                    <li key={m.id}>
                      <Link href={`/minutes/${m.id}`} className="flex items-center justify-between gap-3 px-5 py-3 transition hover:bg-(--identity-soft)">
                        <span>
                          <span className="line-clamp-2 block font-semibold text-slate-900">{m.title}</span>
                          <span className="block text-xs text-muted-foreground">Pimpinan: {m.leader} · {formatDate(m.date)}</span>
                        </span>
                        <Badge variant="outline" className={minuteStatusStyles[m.minuteStatus]}>{m.minuteStatus}</Badge>
                      </Link>
                    </li>
                  ))}
                </ShortList>
              )}
          </Panel>
          <Panel title="Kendala Terbaru" module="minutes">
            {obstacles.length === 0 ? <p className="p-5 text-sm text-slate-500">Tidak ada kendala tercatat.</p> : (
              <ShortList limit={3}>
                {obstacles.map(({ meeting, text }) => (
                  <li key={meeting.id} className="px-5 py-3 text-sm">
                    <Link href={`/minutes/${meeting.id}`} className="font-semibold text-slate-900 hover:underline">{meeting.title}</Link>
                    <span className="line-clamp-2 break-words text-xs text-slate-600" title={text}>{meetingTypeName(meeting)} · {text}</span>
                  </li>
                ))}
              </ShortList>
            )}
          </Panel>
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Rapat dibatalkan tidak dihitung. Tindak lanjut masuk periode berdasarkan batas waktu. Yang tampil hanya data
        yang boleh Anda lihat.
      </p>
    </div>
  );
}
