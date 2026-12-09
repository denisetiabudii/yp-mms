"use client";

import { Bar, BarChart, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

/** Kartu ringkasan: header gelap (judul + ikon) dan badan terang, warna mengikuti identitas modul. "danger" = semantik (bukan modul). */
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
    <>
      <CardHeader className="flex flex-row items-center justify-between gap-2 py-2.5">
        <p className="text-sm font-medium">{label}</p>
        <Icon className="size-4 shrink-0" />
      </CardHeader>
      <CardContent className="px-5 pt-4 pb-1">
        <p className="text-3xl font-bold tracking-tight">{value}</p>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </>
  );

  return (
    <Card data-module={module} className="gap-0 border-card-edge shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      {href ? (
        <Link href={href} className="block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-(--identity)">
          {inner}
        </Link>
      ) : (
        inner
      )}
    </Card>
  );
}

/** Grafik batang (Recharts, PRD §11). Nilai tetap tersedia sebagai daftar teks untuk pembaca layar. */
function Bars({
  items,
  suffix = "",
  max,
}: {
  items: { label: string; value: number | null }[];
  suffix?: string;
  max?: number;
}) {
  const data = items.map((item) => ({ label: item.label, value: item.value ?? 0, raw: item.value }));
  const text = (item: { label: string; value: number | null }) => `${item.label}: ${item.value === null ? "tidak ada data" : `${item.value}${suffix}`}`;

  return (
    <div className="relative h-40" role="group" aria-label={items.map(text).join("; ")}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart data={data} margin={{ top: 18, right: 4, bottom: 0, left: 4 }} accessibilityLayer title={`Grafik: ${items.map(text).join("; ")}`}>
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#475569" }} interval={0} />
          <YAxis hide domain={[0, max ?? "dataMax"]} />
          <Bar dataKey="value" fill="#3b82f6" radius={[4, 4, 0, 0]} minPointSize={2} isAnimationActive={false}>
            <LabelList dataKey="raw" position="top" fontSize={12} fill="#475569" formatter={(value: unknown) => (value === null || value === undefined ? "—" : `${value}${suffix}`)} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <ul className="sr-only">{items.map((item) => <li key={item.label}>{text(item)}</li>)}</ul>
    </div>
  );
}

export function DashboardView({ meetings: allMeetings }: { meetings: Meeting[] }) {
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
  const perUnit = units.map((u) => ({
    label: u.code,
    value: MEETINGS.filter((m) => m.status !== "Dibatalkan" && m.unitId === u.id && inPeriod(m.date)).length,
  }));

  /* Tren 6 bulan terakhir */
  const months = Array.from({ length: 6 }, (_, i) => addMonths(`${today.slice(0, 7)}-01`, i - 5));
  const trendMeetings = months.map((first) => ({
    label: MONTH_NAMES[parseISO(first).month - 1].slice(0, 3),
    value: held.filter((m) => m.date.startsWith(first.slice(0, 7))).length,
  }));
  const trendCompletion = months.map((first) => {
    const monthActions = ACTION_ITEMS.filter(
      (item) =>
        item.deadline.startsWith(first.slice(0, 7)) && (unit === "all" || unitOfAction(item) === unit),
    );

    return { label: MONTH_NAMES[parseISO(first).month - 1].slice(0, 3), value: completionRate(monthActions) };
  });

  const periodLabel = period === "bulan" ? "bulan ini" : period === "tahun" ? "tahun ini" : period === "rentang" ? `${rangeFrom || "awal"} s.d. ${rangeTo || "kini"}` : "seluruh periode";

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dasbor</h1>
          <p className="text-sm text-muted-foreground">
            Ringkasan rapat, keputusan, dan tindak lanjut ({periodLabel}).
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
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

      {/* RAPAT & NOTULEN */}
      <section aria-label="Rapat dan notulen" className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-600">Rapat dan Notulen</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Rapat Hari Ini" value={meetingsToday} hint={`${meetingsMonth} bulan ini · ${meetingsYear} tahun ini`} icon={CalendarCheck} module="meetings" href="/calendar" />
          <Stat label="Notulen Draf" value={minuteCount("Draf", "Revisi", "Ditolak")} hint="Termasuk revisi/ditolak" icon={FileText} module="minutes" href="/minutes" />
          <Stat label="Menunggu Persetujuan" value={minuteCount("Menunggu Tinjauan")} icon={CalendarClock} module="approvals" href="/approvals" />
          <Stat label="Notulen Disetujui" value={minuteCount("Disetujui")} icon={CheckCircle2} module="minutes" href="/minutes" />
        </div>
      </section>

      {/* KEPUTUSAN & TINDAK LANJUT */}
      <section aria-label="Keputusan dan tindak lanjut" className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-600">Keputusan dan Tindak Lanjut</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Keputusan Perlu Tindak Lanjut" value={needAction} hint={`${openDecisions.length} masih terbuka`} icon={Vote} module="minutes" href="/decisions" />
          <Stat label="Tindak Lanjut Berjalan" value={count("Belum dimulai") + count("Berjalan")} hint={`${count("Menunggu verifikasi")} menunggu verifikasi`} icon={ClipboardList} module="actions" href="/action-items" />
          <Stat label="Tindak Lanjut Terlambat" value={overdue.length} hint={`${count("Selesai")} selesai`} icon={AlertTriangle} module="danger" href="/action-items" />
          <Stat
            label="Penyelesaian / Tepat Waktu"
            value={`${completion ?? "—"}${completion !== null ? "%" : ""} / ${onTime ?? "—"}${onTime !== null ? "%" : ""}`}
            hint="Definisi PRD 14.3"
            icon={CheckCircle2}
            module="actions"
          />
        </div>
      </section>

      <section aria-label="Indikator, departemen, dan kendala" className="grid gap-4 lg:grid-cols-3">
        <Card data-module="minutes" className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Indikator Kelengkapan</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 p-5 text-sm text-slate-700">
            <p className="flex justify-between gap-3"><span>Rapat selesai dengan notulen lengkap (field wajib terisi)</span><strong>{completeMinutes === null ? "—" : `${completeMinutes}%`}</strong></p>
            <p className="flex justify-between gap-3"><span>Rapat selesai dengan notulen disetujui</span><strong>{minutesComplete === null ? "—" : `${minutesComplete}%`}</strong></p>
            <p className="flex justify-between gap-3"><span>Keputusan yang sudah punya tindak lanjut ber-PIC</span><strong>{picCoverage === null ? "—" : `${picCoverage}%`}</strong></p>
            <p className="text-xs text-muted-foreground">Mengikuti saringan dan periode di atas.</p>
          </CardContent>
        </Card>
        <Card data-module="meetings" className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Rapat per Departemen</CardTitle>
          </CardHeader>
          <CardContent className="max-h-52 overflow-y-auto p-5 text-sm text-slate-700">
            {perDepartment.length === 0 ? <p className="text-muted-foreground">Tidak ada rapat pada saringan ini.</p> : (
              <ul className="space-y-1.5">
                {perDepartment.map(([label, value]) => (<li key={label} className="flex justify-between gap-3"><span className="min-w-0 break-words">{label}</span><strong>{value}</strong></li>))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card data-module="minutes" className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Kendala Terbaru</CardTitle>
          </CardHeader>
          <CardContent className="max-h-52 overflow-y-auto p-5 text-sm text-slate-700">
            {obstacles.length === 0 ? <p className="text-muted-foreground">Tidak ada kendala tercatat.</p> : (
              <ul className="space-y-2">
                {obstacles.map(({ meeting, text }) => (
                  <li key={meeting.id}>
                    <Link href={`/minutes/${meeting.id}`} className="font-medium hover:underline">{meeting.title}</Link>
                    <span className="block break-words text-xs text-slate-500">{meetingTypeName(meeting)} · {text}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      {/* GRAFIK */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card data-module="meetings" className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Rapat per Unit</CardTitle>
          </CardHeader>
          <CardContent className="p-5"><Bars items={perUnit} /></CardContent>
        </Card>

        <Card data-module="meetings" className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Tren Rapat (6 bulan)</CardTitle>
          </CardHeader>
          <CardContent className="p-5"><Bars items={trendMeetings} /></CardContent>
        </Card>

        <Card data-module="actions" className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Tren Penyelesaian Tugas</CardTitle>
            <p className="text-xs text-muted-foreground">Berdasarkan bulan batas waktu.</p>
          </CardHeader>
          <CardContent className="p-5"><Bars items={trendCompletion} suffix="%" max={100} /></CardContent>
        </Card>
      </div>

      {/* DAFTAR */}
      <div className="grid gap-6 xl:grid-cols-2">
        <Card data-module="meetings" className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Agenda Rapat Terdekat</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {upcoming.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">Tidak ada rapat terjadwal.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {upcoming.map((m) => (
                  <li key={m.id}>
                    <Link href={`/meetings/${m.id}`} className="block px-5 py-3 transition hover:bg-(--identity-soft)">
                      <p className="font-medium text-slate-800">{m.title}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatDate(m.date)} · {formatTimeRange(m.startTime, m.endTime)} · {unitNameOf(m)}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card data-module="approvals" className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Notulen yang Perlu Ditinjau</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {reviewList.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">Tidak ada notulen menunggu tinjauan.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {reviewList.map((m) => (
                  <li key={m.id}>
                    <Link href={`/minutes/${m.id}`} className="flex items-center justify-between gap-3 px-5 py-3 transition hover:bg-(--identity-soft)">
                      <span>
                        <span className="block font-medium text-slate-800">{m.title}</span>
                        <span className="block text-xs text-muted-foreground">Pimpinan: {m.leader} · {formatDate(m.date)}</span>
                      </span>
                      <Badge variant="outline" className={minuteStatusStyles[m.minuteStatus]}>{m.minuteStatus}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card data-module="minutes" className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Keputusan yang Belum Selesai</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {openDecisions.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">Semua keputusan telah selesai ditindaklanjuti.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {openDecisions.map((row) => (
                  <li key={row.key} className="flex items-start justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800">{row.text}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{getMeeting(row.meetingId)?.title}</p>
                    </div>
                    <Badge variant="outline" className={`shrink-0 ${decisionStatusStyles[row.status]}`}>{row.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card data-module="actions" className="border-card-edge shadow-sm">
          <CardHeader className="border-b bg-card-header">
            <CardTitle className="text-base">Tugas Perlu Perhatian</CardTitle>
            <p className="text-xs text-muted-foreground">Terlambat atau jatuh tempo dalam 3 hari.</p>
          </CardHeader>
          <CardContent className="p-0">
            {attention.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">Tidak ada tugas yang mendesak.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {attention.map((item) => {
                  const late = isOverdue(item, today);
                  const obstacle = item.updates.find((u) => u.obstacle)?.obstacle;

                  return (
                    <li key={item.id}>
                      <Link href={`/action-items/${item.id}`} className="block px-5 py-3 transition hover:bg-(--identity-soft)">
                        <div className="flex items-start justify-between gap-3">
                          <p className="font-medium text-slate-800">{item.title}</p>
                          <Badge variant="outline" className={`shrink-0 ${priorityStyles[item.priority]}`}>{item.priority}</Badge>
                        </div>
                        <p className={`mt-1 text-xs ${late ? "font-medium text-red-600" : "text-muted-foreground"}`}>
                          {item.pic} · {formatDate(item.deadline)}{item.deadlineTime ? ` ${item.deadlineTime}` : ""} {late ? "(terlambat)" : `(${diffDays(today, item.deadline)} hari lagi)`}
                        </p>
                        {obstacle && <p className="mt-1 text-xs text-orange-700">Hambatan: {obstacle}</p>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">
        Rapat dibatalkan tidak dihitung. Tindak lanjut masuk periode berdasarkan batas waktu. Cakupan data per
        peran (CEO, unit, manager) akan diterapkan di server melalui RLS.
      </p>
    </div>
  );
}
