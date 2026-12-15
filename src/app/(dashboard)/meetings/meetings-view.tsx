"use client";

import { PickableStat, scrollToList } from "@/components/ui/pickable-stat";
import * as React from "react";
import Link from "@/components/app-link";
import { useDemoPermissions } from "@/components/auth/data-source";
import {
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Eye,
  MapPin,
  Plus,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SuggestSearch } from "@/components/ui/suggest-search";
import { rankSuggestions } from "@/lib/suggest";
import { LoadMoreButton, useLoadMore } from "@/components/ui/load-more";
import {
  CLASSIFICATIONS,
  MEETING_STATUSES,
  classificationStyles,
  formatDate,
  formatTimeRange,
  meetingStatusStyles,
  minuteStatusStyles,
  type Meeting,
  typeOptions,
  meetingTypeName,
} from "@/lib/meetings";
import { UnitDepartmentFilter } from "@/components/meetings/unit-department-filter";
import { departmentNameOf, matchesOrg, unitNameOf } from "@/lib/meeting-units";
import { listFilterClass as selectClass } from "@/components/ui/form-styles";

/**
 * Daftar rapat. Data dimuat di server oleh page.tsx (sudah disaring sesuai hak akses pengguna) dan
 * diterima lewat props; berkas ini hanya mengurus filter dan tampilan di sisi klien.
 */
export function MeetingsView({ meetings: MEETINGS }: { meetings: Meeting[] }) {
  // Demo: kewenangan turunan policy (hanya pengelola rapat yang cakupannya ada). Produksi: perilaku lama (tombol tampil).
  const permissions = useDemoPermissions();
  const canCreate = permissions ? permissions.createMeeting : true;
  const [search, setSearch] = React.useState("");
  const [unit, setUnit] = React.useState("all");
  const [department, setDepartment] = React.useState("all");
  const [type, setType] = React.useState("all");
  const [status, setStatus] = React.useState("all");
  const [classification, setClassification] = React.useState("all");

  const keyword = search.trim().toLowerCase();

  /*
    CATATAN KEAMANAN: filter klasifikasi "Rahasia" di sini hanya tampilan.
    Rapat Rahasia harus disembunyikan oleh RLS/server bagi pengguna yang
    tidak berhak (PRD 10 & 15.1), bukan oleh UI.
  */
  const filtered = MEETINGS.filter((meeting) => {
    const haystack = [
      meeting.title,
      meeting.number,
      meeting.leader,
      meeting.location,
      unitNameOf(meeting) ?? "",
      departmentNameOf(meeting) ?? "",
    ]
      .join(" ")
      .toLowerCase();

    return (
      (!keyword || haystack.includes(keyword)) &&
      matchesOrg(meeting, unit, department) &&
      (type === "all" || meeting.typeId === type) &&
      (status === "all" || meeting.status === status) &&
      (classification === "all" || meeting.classification === classification)
    );
  }).sort((a, b) =>
    `${b.date}${b.startTime}`.localeCompare(`${a.date}${a.startTime}`),
  );

  // Kartu angka mengikuti saringan unit saja (bukan jenis, status, klasifikasi, atau kata kunci), supaya menunjukkan gambaran unit itu.
  const inUnit = MEETINGS.filter((meeting) => matchesOrg(meeting, unit, department));
  const count = (s: (typeof MEETING_STATUSES)[number]) =>
    inUnit.filter((meeting) => meeting.status === s).length;

  const suggest = (q: string) => rankSuggestions(MEETINGS, q, (m) => ({ key: m.id, title: m.title, subtitle: `${m.number || "Tanpa nomor"} · ${formatDate(m.date)} · ${m.leader}`, status: m.status, href: `/meetings/${m.id}`, text: `${m.notetaker} ${m.purpose}` }));

  const showStatus = (value: string) => {
    setStatus(value);
    scrollToList();
  };

  const summary = [
    {
      label: "Total Rapat",
      active: status === "all",
      pick: () => showStatus("all"),
      value: inUnit.length,
      icon: CalendarDays,
      color: "text-blue-600",
      bg: "bg-blue-50",
    },
    {
      label: "Dijadwalkan",
      active: status === "Dijadwalkan",
      pick: () => showStatus("Dijadwalkan"),
      value: count("Dijadwalkan"),
      icon: CalendarClock,
      color: "text-indigo-600",
      bg: "bg-indigo-50",
    },
    {
      label: "Selesai",
      active: status === "Selesai",
      pick: () => showStatus("Selesai"),
      value: count("Selesai"),
      icon: CheckCircle2,
      color: "text-emerald-600",
      bg: "bg-emerald-50",
    },
    {
      label: "Dibatalkan",
      active: status === "Dibatalkan",
      pick: () => showStatus("Dibatalkan"),
      value: count("Dibatalkan"),
      icon: XCircle,
      color: "text-red-600",
      bg: "bg-red-50",
    },
  ];

  const hasFilter =
    keyword || unit !== "all" || department !== "all" || type !== "all" || status !== "all" || classification !== "all";

  function resetFilters() {
    setSearch("");
    setUnit("all");
    setDepartment("all");
    setType("all");
    setStatus("all");
    setClassification("all");
  }

  const page = useLoadMore(filtered, JSON.stringify([keyword, unit, department, type, status, classification]));

  return (
    <div className="space-y-6">
      {/* PAGE HEADER */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Rapat</h1>
          <p className="text-sm text-muted-foreground">
            Daftar rapat seluruh unit sesuai hak akses Anda.
          </p>
        </div>

        {canCreate && (
          <Link
            href="/meetings/new"
            className="inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition focus:outline-none focus-visible:ring-2 btn-create"
          >
            <Plus className="size-4" />
            Buat Rapat
          </Link>
        )}
      </div>

      {/* SUMMARY CARDS */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {summary.map((item) => (
          <PickableStat key={item.label} active={item.active} label={item.label} onPick={item.pick}>
            <Card className="gap-0 border-card-edge shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <CardHeader className="flex flex-row items-center justify-between gap-2 py-2.5">
                <p className="text-sm font-medium">{item.label}</p>
                <item.icon className="size-4 shrink-0" />
              </CardHeader>
              <CardContent className="px-5 pt-4 pb-1">
                <p className="text-3xl tracking-tight font-bold">{item.value}</p>
              </CardContent>
            </Card>
          </PickableStat>
        ))}
      </div>

      {/* LIST */}
      <Card data-stat-list className="gap-0 overflow-hidden border-card-edge py-0 shadow-sm">
        <div className="space-y-4 border-b bg-card-toolbar p-5">
          <div>
            <h2 className="font-semibold">Daftar Rapat</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Saring menurut unit, jenis, status, dan klasifikasi.
            </p>
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
            <SuggestSearch id="search-meetings" label="Cari rapat" placeholder="Cari judul, nomor, pimpinan..." value={search} onSubmit={setSearch} suggest={suggest} className="relative lg:w-72" />

            <UnitDepartmentFilter meetings={MEETINGS} unit={unit} department={department} onUnit={setUnit} onDepartment={setDepartment} />

            <select aria-label="Saring jenis rapat" value={type} onChange={(e) => setType(e.target.value)} className={selectClass}>
              <option value="all">Semua Jenis</option>
              {typeOptions(MEETINGS).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>

            <select aria-label="Saring status rapat" value={status} onChange={(e) => setStatus(e.target.value)} className={selectClass}>
              <option value="all">Semua Status</option>
              {MEETING_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <select aria-label="Saring klasifikasi" value={classification} onChange={(e) => setClassification(e.target.value)} className={selectClass}>
              <option value="all">Semua Klasifikasi</option>
              {CLASSIFICATIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            {hasFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline"
              >
                Reset saringan
              </button>
            )}
          </div>
        </div>

        <CardContent className="p-0">
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel yang dapat digulir">
            <table className="w-full min-w-[1000px] text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-4 text-left font-semibold">Rapat</th>
                  <th className="px-5 py-4 text-left font-semibold">Waktu & Tempat</th>
                  <th className="px-5 py-4 text-left font-semibold">Unit</th>
                  <th className="px-5 py-4 text-left font-semibold">Klasifikasi</th>
                  <th className="px-5 py-4 text-left font-semibold">Status</th>
                  <th className="px-5 py-4 text-left font-semibold">Notulen</th>
                  <th className="px-5 py-4 text-center font-semibold">Aksi</th>
                </tr>
              </thead>

              <tbody>
                {page.shown.map((meeting) => {
                  const department = departmentNameOf(meeting);

                  return (
                    <tr
                      key={meeting.id}
                      className="border-t border-slate-100 align-top transition hover:bg-(--identity-soft)"
                    >
                      <td className="px-5 py-4">
                        <Link
                          href={`/meetings/${meeting.id}`}
                          className="font-semibold text-slate-800 hover:text-blue-700 hover:underline"
                        >
                          {meeting.title}
                        </Link>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {meeting.number}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {meetingTypeName(meeting)} · Pimpinan: {meeting.leader}
                        </p>
                      </td>

                      <td className="px-5 py-4 text-slate-600">
                        <div className="flex items-center gap-2">
                          <CalendarDays className="size-3.5 text-blue-500" />
                          {formatDate(meeting.date)}
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <Clock3 className="size-3.5 text-slate-400" />
                          {formatTimeRange(meeting.startTime, meeting.endTime)}
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <MapPin className="size-3.5 text-slate-400" />
                          {meeting.location} ({meeting.mode})
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-700">
                          {unitNameOf(meeting)}
                        </p>
                        {department && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {department}
                          </p>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        <Badge variant="outline" className={classificationStyles[meeting.classification]}>
                          {meeting.classification}
                        </Badge>
                      </td>

                      <td className="px-5 py-4">
                        <Badge variant="outline" className={meetingStatusStyles[meeting.status]}>
                          {meeting.status}
                        </Badge>
                      </td>

                      <td className="px-5 py-4">
                        <Badge variant="outline" className={minuteStatusStyles[meeting.minuteStatus]}>
                          {meeting.minuteStatus}
                        </Badge>
                      </td>

                      <td className="px-5 py-4 text-center">
                        <Link
                          href={`/meetings/${meeting.id}`}
                          aria-label={`Lihat detail ${meeting.title}`} title={`Lihat detail ${meeting.title}`}
                          className="inline-flex size-8 items-center justify-center rounded-lg transition focus:outline-none focus-visible:ring-2 btn-info"
                        >
                          <Eye className="size-4" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}

                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-muted-foreground">
                      Tidak ada rapat yang sesuai dengan saringan.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <LoadMoreButton remaining={page.remaining} onClick={page.more} />

          <div className="border-t bg-slate-50/70 px-5 py-3">
            <p className="text-xs text-muted-foreground">
              Menampilkan {page.shown.length} dari {MEETINGS.length} rapat
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}