"use client";

import { PickableStat, scrollToList } from "@/components/ui/pickable-stat";
import * as React from "react";
import Link from "@/components/app-link";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  LayoutGrid,
  ListTodo,
  Plus,
  Rows3,
  } from "lucide-react";

import { useMeetingLookup } from "@/components/auth/data-source";
import { useDemoPermissions } from "@/components/auth/data-source";
import { usePrototypeViewer, useVisibleActions } from "@/components/auth/viewer-provider";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SuggestSearch } from "@/components/ui/suggest-search";
import { rankSuggestions } from "@/lib/suggest";
import { LoadMoreButton, useLoadMore } from "@/components/ui/load-more";
import {
  ACTION_STATUSES,
  PRIORITIES,
  actionStatusStyles,
  completionRate,
  isOverdue,
  onTimeRate,
  priorityStyles,
  todayJakarta,
  type ActionItem,
} from "@/lib/actions";
import { actionRoles, ACTION_ROLE_LABEL, type ActionRole } from "@/lib/action-roles";
import { formatDate } from "@/lib/meetings";
import { departmentOptions, unitOptions } from "@/lib/meeting-units";
import { listFilterClass as selectClass } from "@/components/ui/form-styles";

const TABS = ["Semua", "Tugas saya", "Tugas unit", "Terlambat"] as const;
type Tab = (typeof TABS)[number];

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-2">
      <div
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Progres"
        className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200"
      >
        <div className="h-full rounded-full bg-blue-500" style={{ width: `${value}%` }} />
      </div>
      <span className="text-xs text-slate-500">{value}%</span>
    </div>
  );
}

function DeadlineCell({ item, today }: { item: ActionItem; today: string }) {
  const overdue = isOverdue(item, today);

  return (
    <div className={`flex items-center gap-2 ${overdue ? "font-medium text-red-600" : "text-slate-600"}`}>
      {overdue ? <AlertTriangle className="size-3.5" /> : <CalendarDays className="size-3.5 text-blue-500" />}
      {formatDate(item.deadline)}{item.deadlineTime ? ` ${item.deadlineTime}` : ""}
      {overdue && <span className="text-xs">(terlambat)</span>}
    </div>
  );
}

/** Lencana peran pengguna pada satu tindak lanjut (produksi). Tanpa peran: "Hanya lihat". */
function RoleBadge({ roles }: { roles: ActionRole[] }) {
  const viewOnly = roles.length === 0;

  return (
    <Badge variant="outline" aria-label={`Peran Anda: ${viewOnly ? "hanya lihat" : roles.map((r) => ACTION_ROLE_LABEL[r]).join(", ")}`} className={viewOnly ? "border-slate-200 bg-slate-50 text-slate-600" : roles[0] === "pic" ? "border-blue-200 bg-blue-50 text-blue-800" : roles[0] === "verifikator" ? "border-amber-200 bg-amber-50 text-amber-900" : roles[0] === "pengelola" ? "border-purple-200 bg-purple-50 text-purple-800" : "border-slate-300 bg-white text-slate-700"}>
      {viewOnly ? "Hanya lihat" : roles.map((r) => ACTION_ROLE_LABEL[r]).join(" · ")}
    </Badge>
  );
}

export default function ActionItemsView({ managedMeetingIds = [], manageDirect = false }: { /** Rapat yang dikelola pengguna (produksi), untuk lencana peran. */ managedMeetingIds?: string[]; manageDirect?: boolean }) {
  const ACTION_ITEMS = useVisibleActions();
  const lookupMeeting = useMeetingLookup();
  const getMeetingTitle = (id?: string) => (id ? lookupMeeting(id)?.title : undefined);
  const viewer = usePrototypeViewer();
  const CURRENT_USER = viewer?.name ?? "";
  const managedSet = React.useMemo(() => new Set(managedMeetingIds), [managedMeetingIds]);
  // Hanya tugas dari database (punya ID) yang diberi lencana; data prototipe dan Demo tidak berubah.
  const rolesOf = (item: ActionItem): ActionRole[] | null => {
    if (!viewer || !item.picId) return null;

    const isVerifier = item.verifierId === viewer.id;
    const manages = item.meetingId ? managedSet.has(item.meetingId) : manageDirect;

    return actionRoles({ isPic: item.picId === viewer.id, isVerifier, isManager: manages && !isVerifier, isSupporter: (item.supporterIds ?? []).includes(viewer.id), isCreator: item.createdById === viewer.id });
  };
  const hasRoles = ACTION_ITEMS.some((a) => !!a.picId);
  // Demo: tombol hanya bagi yang berwenang membuat tindak lanjut (turunan policy). Produksi: perilaku lama.
  const permissions = useDemoPermissions();
  const canCreate = permissions ? permissions.createAction : true;
  const [search, setSearch] = React.useState("");
  const [tab, setTab] = React.useState<Tab>("Semua");
  const [status, setStatus] = React.useState("all");
  const [priority, setPriority] = React.useState("all");
  // Tugas per unit (unit rapat asal); instruksi langsung tidak melekat pada rapat sehingga punya pilihan sendiri.
  const [unit, setUnit] = React.useState("all");
  const [department, setDepartment] = React.useState("all");
  const units = unitOptions(ACTION_ITEMS.flatMap((a) => (a.meetingId ? (lookupMeeting(a.meetingId) ?? []) : [])));
  const [view, setView] = React.useState<"daftar" | "kanban">("daftar");
  const sourceMeetings = ACTION_ITEMS.flatMap((a) => (a.meetingId ? (lookupMeeting(a.meetingId) ?? []) : []));
  const departments = unit === "all" || unit === "langsung" ? [] : departmentOptions(sourceMeetings, unit);

  const today = todayJakarta();
  const keyword = search.trim().toLowerCase();

  const filtered = ACTION_ITEMS.filter((item) => {
    const haystack = [item.title, item.number, item.pic, getMeetingTitle(item.meetingId) ?? ""]
      .join(" ")
      .toLowerCase();

    const matchesTab =
      tab === "Semua" ||
      (tab === "Tugas saya" && (item.pic === CURRENT_USER || item.supporters.includes(CURRENT_USER))) ||
      // PRD 13 "tugas unit": tugas lain dalam cakupan pengguna (data sudah dibatasi RLS), di luar tugasnya sendiri.
      (tab === "Tugas unit" && item.pic !== CURRENT_USER && !item.supporters.includes(CURRENT_USER)) ||
      (tab === "Terlambat" && isOverdue(item, today));

    return (
      matchesTab &&
      (!keyword || haystack.includes(keyword)) &&
      (status === "all" || (status === "aktif" ? item.status === "Berjalan" || item.status === "Belum dimulai" : item.status === status)) &&
      (priority === "all" || item.priority === priority) &&
      (unit === "all" || (unit === "langsung" ? !item.meetingId : lookupMeeting(item.meetingId ?? "")?.unitId === unit)) &&
      (department === "all" || lookupMeeting(item.meetingId ?? "")?.departmentId === department)
    );
  }).sort((a, b) => a.deadline.localeCompare(b.deadline));

  const count = (s: ActionItem["status"]) => ACTION_ITEMS.filter((i) => i.status === s).length;
  const overdueCount = ACTION_ITEMS.filter((i) => isOverdue(i, today)).length;
  const mineCount = ACTION_ITEMS.filter((i) => i.pic === CURRENT_USER || i.supporters.includes(CURRENT_USER)).length;

  const completion = completionRate(ACTION_ITEMS);
  const onTime = onTimeRate(ACTION_ITEMS);

  const suggest = (q: string) => rankSuggestions(ACTION_ITEMS, q, (i) => ({ key: i.id, title: i.title, subtitle: `${i.number} · PIC ${i.pic}`, status: i.status, href: `/action-items/${i.id}`, text: `${i.verifier} ${getMeetingTitle(i.meetingId) ?? ""}` }));

  const show = (nextTab: Tab, nextStatus: string) => {
    setTab(nextTab);
    setStatus(nextStatus);
    scrollToList();
  };

  const summary = [
    { label: "Total", active: status === "all" && tab === "Semua", pick: () => show("Semua", "all"), value: ACTION_ITEMS.length, icon: ListTodo, color: "text-blue-600", bg: "bg-blue-50" },
    { label: "Berjalan", active: status === "aktif", pick: () => show("Semua", "aktif"), value: count("Berjalan") + count("Belum dimulai"), icon: Clock3, color: "text-indigo-600", bg: "bg-indigo-50" },
    { label: "Menunggu Verifikasi", active: status === "Menunggu verifikasi", pick: () => show("Semua", "Menunggu verifikasi"), value: count("Menunggu verifikasi"), icon: Clock3, color: "text-amber-600", bg: "bg-amber-50" },
    { label: "Selesai", active: status === "Selesai", pick: () => show("Semua", "Selesai"), value: count("Selesai"), icon: CheckCircle2, color: "text-emerald-600", bg: "bg-emerald-50" },
    { label: "Terlambat", active: tab === "Terlambat", pick: () => show("Terlambat", "all"), value: overdueCount, icon: AlertTriangle, color: "text-red-600", bg: "bg-red-50" },
  ];

  const tabCount = (t: Tab) => (t === "Semua" ? ACTION_ITEMS.length : t === "Tugas saya" ? mineCount : t === "Tugas unit" ? ACTION_ITEMS.length - mineCount : overdueCount);

  const page = useLoadMore(filtered, JSON.stringify([keyword, tab, status, priority, unit, department]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Tindak Lanjut</h1>
          <p className="text-sm text-muted-foreground">
            Tugas hasil keputusan rapat: PIC, batas waktu, progres, dan verifikasi.
          </p>
        </div>

        {canCreate && (
        <Link
          href="/action-items/new"
          className="inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition focus:outline-none focus-visible:ring-2 btn-create"
        >
          <Plus className="size-4" />
          Buat Tindak Lanjut
        </Link>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {summary.map((item) => (
          <PickableStat key={item.label} active={item.active} label={item.label} onPick={item.pick}>
            <Card className="gap-0 border-card-edge shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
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

      <p className="text-xs text-muted-foreground">
        Tingkat penyelesaian: <strong>{completion ?? "—"}{completion !== null && "%"}</strong>
        {" · "}
        Tepat waktu: <strong>{onTime ?? "—"}{onTime !== null && "%"}</strong>{" "}
        (dari tugas yang selesai; dibatalkan tidak dihitung).
      </p>

      <Card data-stat-list className="gap-0 overflow-hidden border-card-edge py-0 shadow-sm">
        <div className="space-y-4 border-b bg-card-toolbar p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div role="tablist" aria-label="Saring tugas" className="flex flex-wrap gap-1.5">
              {TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    tab === t ? "bg-blue-600 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-blue-50"
                  }`}
                >
                  {t} ({tabCount(t)})
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              {(
                [
                  ["daftar", "Daftar", Rows3],
                  ["kanban", "Kanban", LayoutGrid],
                ] as const
              ).map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={view === value}
                  onClick={() => setView(value)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                    view === value ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-blue-50"
                  }`}
                >
                  <Icon className="size-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <SuggestSearch id="search-actions" label="Cari tindak lanjut" placeholder="Cari tugas, nomor, PIC..." value={search} onSubmit={setSearch} suggest={suggest} className="relative sm:w-72" />

            {view === "daftar" && (
              <select aria-label="Saring status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectClass}>
                <option value="all">Semua Status</option>
                <option value="aktif">Berjalan dan belum dimulai</option>
                {ACTION_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            )}

            <select aria-label="Saring prioritas" value={priority} onChange={(e) => setPriority(e.target.value)} className={selectClass}>
              <option value="all">Semua Prioritas</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>

            <select aria-label="Saring unit" value={unit} onChange={(e) => { setUnit(e.target.value); setDepartment("all"); }} className={selectClass}>
              <option value="all">Semua Unit</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
              <option value="langsung">Instruksi langsung</option>
            </select>

            <select aria-label="Saring departemen atau divisi" value={department} onChange={(e) => setDepartment(e.target.value)} disabled={departments.length === 0} className={`${selectClass} disabled:cursor-not-allowed disabled:border-dashed disabled:text-slate-500`}>
              <option value="all">{unit === "all" || unit === "langsung" ? "Pilih unit dahulu" : departments.length === 0 ? "Tanpa departemen" : "Semua departemen/divisi"}</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        </div>

        <CardContent className="p-0">
          {hasRoles && (
            <p className="border-b bg-slate-50/70 px-5 py-2 text-xs text-slate-600">
              Lencana di bawah judul menunjukkan peran Anda: <strong>PIC</strong> mengerjakan, <strong>Verifikator</strong> menyetujui selesai, <strong>Pengelola</strong> mengatur penugasan, <strong>Pendukung</strong> membantu, <strong>Hanya lihat</strong> tidak bisa mengubah. Buka tindak lanjut untuk melihat apa yang bisa Anda lakukan sekarang.
            </p>
          )}
          {view === "daftar" ? (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel yang dapat digulir">
              <table className="w-full min-w-[1000px] text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-5 py-4 text-left font-semibold">Tugas</th>
                    <th className="px-5 py-4 text-left font-semibold">PIC</th>
                    <th className="px-5 py-4 text-left font-semibold">Batas Waktu</th>
                    <th className="px-5 py-4 text-left font-semibold">Prioritas</th>
                    <th className="px-5 py-4 text-left font-semibold">Progres</th>
                    <th className="px-5 py-4 text-left font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {page.shown.map((item) => (
                    <tr key={item.id} className="border-t border-slate-100 align-top transition hover:bg-(--identity-soft)">
                      <td className="max-w-sm px-5 py-4">
                        <Link href={`/action-items/${item.id}`} className="font-semibold text-slate-800 hover:text-blue-700 hover:underline">
                          {item.title}
                        </Link>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {item.number} · {item.meetingId ? (getMeetingTitle(item.meetingId) ?? "Rapat (akses terbatas)") : "Instruksi langsung"}
                        </p>
                        {rolesOf(item) && <div className="mt-1.5"><RoleBadge roles={rolesOf(item)!} /></div>}
                      </td>
                      <td className="px-5 py-4 text-slate-600">
                        <p>{item.pic}</p>
                        {item.supporters.length > 0 && (
                          <p className="mt-1 text-xs text-muted-foreground">+ {item.supporters.join(", ")}</p>
                        )}
                      </td>
                      <td className="px-5 py-4"><DeadlineCell item={item} today={today} /></td>
                      <td className="px-5 py-4">
                        <Badge variant="outline" className={priorityStyles[item.priority]}>{item.priority}</Badge>
                      </td>
                      <td className="px-5 py-4"><ProgressBar value={item.progress} /></td>
                      <td className="px-5 py-4">
                        <Badge variant="outline" className={actionStatusStyles[item.status]}>{item.status}</Badge>
                      </td>
                    </tr>
                  ))}

                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-muted-foreground">
                        Tidak ada tindak lanjut yang sesuai dengan saringan.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid gap-4 overflow-x-auto p-5 md:grid-cols-2 xl:grid-cols-5" tabIndex={0} role="region" aria-label="Papan kanban (dapat digulir)">
              {ACTION_STATUSES.map((column) => {
                const items = filtered.filter((item) => item.status === column);

                return (
                  <section key={column} aria-label={column} className="min-w-[210px] rounded-xl bg-slate-50 p-3">
                    <h3 className="mb-3 flex items-center justify-between text-xs font-semibold text-slate-600">
                      {column}
                      <span className="rounded-full bg-white px-2 py-0.5 text-slate-500">{items.length}</span>
                    </h3>

                    <div className="space-y-3">
                      {items.map((item) => (
                        <Link
                          key={item.id}
                          href={`/action-items/${item.id}`}
                          className="block rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition hover:border-blue-300 hover:shadow"
                        >
                          <p className="text-sm font-medium leading-5 text-slate-800">{item.title}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{item.number} · {item.pic}</p>
                          {rolesOf(item) && <div className="mt-1.5"><RoleBadge roles={rolesOf(item)!} /></div>}
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <Badge variant="outline" className={priorityStyles[item.priority]}>{item.priority}</Badge>
                            <span className={`text-xs ${isOverdue(item, today) ? "font-medium text-red-600" : "text-slate-500"}`}>
                              {formatDate(item.deadline, { day: "2-digit", month: "short" })}
                            </span>
                          </div>
                          <div className="mt-2"><ProgressBar value={item.progress} /></div>
                        </Link>
                      ))}

                      {items.length === 0 && (
                        <p className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
                          Kosong
                        </p>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          <LoadMoreButton remaining={view === "daftar" ? page.remaining : 0} onClick={page.more} />

          <div className="border-t bg-slate-50/70 px-5 py-3">
            <p className="text-xs text-muted-foreground">
              Menampilkan {view === "daftar" ? page.shown.length : filtered.length} dari {ACTION_ITEMS.length} tindak lanjut
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}