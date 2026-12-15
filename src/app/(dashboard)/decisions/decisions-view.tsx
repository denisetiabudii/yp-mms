"use client";

import * as React from "react";
import Link from "@/components/app-link";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Plus,
  Vote,
} from "lucide-react";

import { useDemoPermissions, useMeetingLookup, useMinutesList, usePeople } from "@/components/auth/data-source";
import { useVisibleActions } from "@/components/auth/viewer-provider";
import type { Meeting } from "@/lib/meeting-data/model";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SuggestSearch } from "@/components/ui/suggest-search";
import { rankSuggestions } from "@/lib/suggest";
import { LoadMoreButton, useLoadMore } from "@/components/ui/load-more";
import {
  DECISION_STATUSES,
  actionStatusStyles,
  buildDecisionRows,
  decisionStatusStyles,
} from "@/lib/actions";
import { formatDate, minuteStatusStyles } from "@/lib/meetings";
import { UnitDepartmentFilter } from "@/components/meetings/unit-department-filter";
import { matchesOrg, unitNameOf } from "@/lib/meeting-units";
import { listFilterClass as selectClass } from "@/components/ui/form-styles";

export function DecisionsView({ meetings: MEETINGS, initialQuery = "" }: { meetings: Meeting[]; initialQuery?: string }) {
  const ACTION_ITEMS = useVisibleActions();
  const permissions = useDemoPermissions();
  const canCreateAction = permissions ? permissions.createAction : true; // demo: turunan policy; produksi: perilaku lama
  const getMeeting = useMeetingLookup();
  const MINUTES_LIST = useMinutesList();
  const people = usePeople();
  const visibleMeetingIds = new Set(MEETINGS.map((m) => m.id));
  const [search, setSearch] = React.useState(initialQuery);
  const [status, setStatus] = React.useState("all");
  const [unit, setUnit] = React.useState("all");
  const [department, setDepartment] = React.useState("all");

  const rows = buildDecisionRows(ACTION_ITEMS, MINUTES_LIST).filter((row) => visibleMeetingIds.has(row.meetingId));
  const keyword = search.trim().toLowerCase();

  const filtered = rows.filter((row) => {
    const meeting = getMeeting(row.meetingId);
    const haystack = [row.text, row.basis, meeting?.title ?? "", meeting?.number ?? ""]
      .join(" ")
      .toLowerCase();

    return (!keyword || haystack.includes(keyword)) && (status === "all" || row.status === status) && (!meeting || matchesOrg(meeting, unit, department));
  });

  const page = useLoadMore(filtered, `${keyword}|${status}|${unit}|${department}`);
  // Rincian satu keputusan (PRD FR-008) dibuka di bawah barisnya.
  const [openKey, setOpenKey] = React.useState<string | null>(null);

  const ownerName = (row: { ownerId?: string; ownerName?: string }) => row.ownerName ?? people.find((p) => p.id === row.ownerId)?.name ?? "—";
  const approval = (meetingId: string) => {
    const minute = MINUTES_LIST.find((m) => m.meetingId === meetingId);

    return minute?.approvedAt ? `${formatDate(minute.approvedAt.slice(0, 10))} oleh ${minute.approvedBy ?? "—"}` : "Belum disetujui";
  };
  const needAction = rows.filter((row) => row.needsAction);
  const missing = rows.filter((row) => row.status === "Belum ada tindak lanjut");
  // PRD 14.3: keputusan terbuka = aktif dan masih punya tindak lanjut belum selesai.
  const open = rows.filter((row) => row.status === "Dalam tindak lanjut");
  const done = rows.filter((row) => row.status === "Selesai");

  const suggest = (q: string) => rankSuggestions(rows, q, (row) => ({ key: row.key, title: row.text, subtitle: getMeeting(row.meetingId)?.title, status: row.status, value: row.text, text: row.basis }));

  const summary = [
    { label: "Total Keputusan", value: rows.length, icon: Vote, color: "text-purple-600", bg: "bg-purple-50" },
    { label: "Perlu Tindak Lanjut", value: needAction.length, icon: ClipboardList, color: "text-blue-600", bg: "bg-blue-50" },
    { label: "Belum Ada Tindak Lanjut", value: missing.length, icon: AlertTriangle, color: "text-red-600", bg: "bg-red-50" },
    { label: "Keputusan Terbuka", value: open.length, icon: ClipboardList, color: "text-amber-600", bg: "bg-amber-50" },
    { label: "Selesai", value: done.length, icon: CheckCircle2, color: "text-emerald-600", bg: "bg-emerald-50" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Keputusan Rapat</h1>
        <p className="text-sm text-muted-foreground">
          Keputusan dari notulen dan status tindak lanjutnya. Keputusan dicatat di
          editor notulen.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {summary.map((item) => (
          <Card
            key={item.label}
            className="gap-0 border-card-edge shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <CardHeader className="flex flex-row items-center justify-between gap-2 py-2.5">
              <p className="text-sm font-medium">{item.label}</p>
              <item.icon className="size-4 shrink-0" />
            </CardHeader>
            <CardContent className="px-5 pt-4 pb-1">
              <p className="text-3xl tracking-tight font-bold">{item.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {missing.length > 0 && (
        <div role="status" className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong>{missing.length} keputusan</strong> memerlukan tindak lanjut tetapi belum
            memiliki tindak lanjut. Aturan: setiap keputusan yang butuh aksi wajib punya
            minimal satu tindak lanjut. Penandaan ini tidak menahan persetujuan notulen.
          </span>
        </div>
      )}

      <Card className="gap-0 overflow-hidden border-card-edge py-0 shadow-sm">
        <div className="flex flex-col gap-3 border-b bg-card-toolbar p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">Daftar Keputusan</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Diambil dari seluruh notulen sesuai hak akses Anda.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <SuggestSearch id="search-decisions" label="Cari keputusan" placeholder="Cari keputusan..." value={search} onSubmit={setSearch} suggest={suggest} className="relative" />

            <UnitDepartmentFilter meetings={MEETINGS} unit={unit} department={department} onUnit={setUnit} onDepartment={setDepartment} />
            <select aria-label="Saring status keputusan" value={status} onChange={(e) => setStatus(e.target.value)} className={selectClass}>
              <option value="all">Semua Status</option>
              {DECISION_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        <CardContent className="p-0">
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel yang dapat digulir">
            <table className="w-full min-w-[950px] text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-4 text-left font-semibold">Keputusan</th>
                  <th className="px-5 py-4 text-left font-semibold">Rapat</th>
                  <th className="px-5 py-4 text-left font-semibold">Status</th>
                  <th className="px-5 py-4 text-left font-semibold">Tindak lanjut</th>
                  <th className="px-5 py-4 text-center font-semibold">Aksi</th>
                </tr>
              </thead>

              <tbody>
                {page.shown.map((row) => {
                  const meeting = getMeeting(row.meetingId);
                  const finished = row.actions.filter((a) => a.status === "Selesai").length;

                  return (
                    <React.Fragment key={row.key}>
                    <tr className="border-t border-slate-100 align-top transition hover:bg-(--identity-soft)">
                      <td className="max-w-sm px-5 py-4">
                        <p className={`font-semibold break-words text-slate-800 ${openKey === row.key ? "" : "line-clamp-3"}`}>{row.text}</p>
                        <button type="button" aria-expanded={openKey === row.key} onClick={() => setOpenKey(openKey === row.key ? null : row.key)} className="mt-1 text-xs font-medium text-blue-700 hover:underline">
                          {openKey === row.key ? "Tutup rincian" : "Rincian keputusan"}
                        </button>
                        {(row.category || row.ownerId) && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {row.category ? `Kategori: ${row.category}` : ""}
                            {row.category && row.ownerId ? " · " : ""}
                            {row.ownerId ? `Penanggung jawab: ${ownerName(row)}` : ""}
                          </p>
                        )}
                        {row.basis && (
                          <p className={`mt-1 text-xs text-muted-foreground ${openKey === row.key ? "" : "line-clamp-2"}`}>Dasar: {row.basis}</p>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        <Link href={`/meetings/${row.meetingId}`} className="font-medium text-slate-700 hover:text-blue-700 hover:underline">
                          {meeting?.title}
                        </Link>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {meeting ? unitNameOf(meeting) : undefined} · {meeting ? formatDate(meeting.date) : ""}
                        </p>
                        <Link href={`/minutes/${row.meetingId}`} className="mt-1 inline-block">
                          <Badge variant="outline" className={minuteStatusStyles[row.minuteStatus]}>
                            Notulen: {row.minuteStatus}
                          </Badge>
                        </Link>
                      </td>

                      <td className="px-5 py-4">
                        <Badge variant="outline" className={decisionStatusStyles[row.status]}>
                          {row.status}
                        </Badge>
                      </td>

                      <td className="px-5 py-4">
                        {row.actions.length === 0 ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <div className="space-y-1.5">
                            <p className="text-xs text-slate-500">
                              {finished}/{row.actions.length} selesai
                            </p>
                            {row.actions.map((action) => (
                              <Link
                                key={action.id}
                                href={`/action-items/${action.id}`}
                                className="flex items-center gap-2 text-xs text-slate-700 hover:text-blue-700"
                              >
                                <Badge variant="outline" className={actionStatusStyles[action.status]}>
                                  {action.status}
                                </Badge>
                                <span className="truncate">{action.number} · {action.pic}</span>
                              </Link>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="px-5 py-4 text-center">
                        {row.needsAction && canCreateAction && (
                          <Link
                            href={`/action-items/new?meeting=${row.meetingId}&decision=${row.decisionId}`}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition btn-info"
                          >
                            <Plus className="size-3.5" />
                            Tindak lanjut
                          </Link>
                        )}
                      </td>
                    </tr>
                    {openKey === row.key && (
                      <tr className="bg-slate-50">
                        <td colSpan={5} className="px-5 py-4">
                          <dl aria-label={`Rincian keputusan ${row.text}`} className="grid gap-3 text-sm sm:grid-cols-3">
                            {[
                              ["Nomor rapat", meeting?.number || "—"],
                              ["Pimpinan rapat", meeting?.leader || "—"],
                              ["Perlu tindak lanjut", row.needsAction ? "Ya" : "Tidak"],
                              ["Kategori", row.category || "—"],
                              ["Penanggung jawab", row.ownerId ? ownerName(row) : "—"],
                              ["Dasar keputusan", row.basis || "—"],
                              ["Disetujui", approval(row.meetingId)],
                            ].map(([label, value]) => (
                              <div key={label}>
                                <dt className="text-xs font-semibold text-slate-500">{label}</dt>
                                <dd className="break-words text-slate-800">{value}</dd>
                              </div>
                            ))}
                          </dl>
                          {row.actions.length > 0 && (
                            <ul className="mt-3 space-y-1 text-xs text-slate-700">
                              {row.actions.map((a) => (
                                <li key={a.id} className="break-words">{a.number} · {a.title} · PIC {a.pic} · batas {formatDate(a.deadline)} · progres {a.progress}%</li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                  );
                })}

                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-muted-foreground">
                      Tidak ada keputusan yang sesuai dengan saringan.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <LoadMoreButton remaining={page.remaining} onClick={page.more} />

          <div className="border-t bg-slate-50/70 px-5 py-3">
            <p className="text-xs text-muted-foreground">
              Menampilkan {page.shown.length} dari {rows.length} keputusan
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}