"use client";

import * as React from "react";
import { CheckCircle2, Download, Printer } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { todayJakarta, ACTION_STATUSES } from "@/lib/actions";
import type { Viewer } from "@/lib/prototype-access";
import { csvCell } from "@/lib/audit";
import { buildPrintHtml } from "@/lib/print-document";
import {
  MEETING_STATUSES,
  formatDate,
  typeOptions,
} from "@/lib/meetings";
import { departmentOptions, unitOptions } from "@/lib/meeting-units";
import {
  EMPTY_FILTERS,
  REPORT_TYPES,
  buildReport,
  visiblePics,
  type ReportFilters,
  type ReportType,
  type ReportData,
} from "@/lib/reports";
import { disablableFilterClass as selectClass } from "@/components/ui/form-styles";

const exportButton =
  "inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-50";

/**
 * Cetak/simpan PDF tanpa berpindah halaman dan tanpa tab baru: dokumen cetak (bebas dari sidebar/header aplikasi) dibentuk
 * oleh `buildPrintHtml` (A4, kepala tabel berulang, nomor halaman, semua teks di-escape) lalu dicetak dari bingkai tersembunyi
 * di halaman ini. Bingkai dibuang sesudah dialog cetak ditutup.
 */
function printReport(title: string, subtitle: string, columns: string[], rows: string[][]) {
  const frame = document.createElement("iframe");

  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none";
  document.body.appendChild(frame);

  const doc = frame.contentDocument;
  const win = frame.contentWindow;

  if (!doc || !win) {
    frame.remove();

    return false;
  }

  doc.open();
  doc.write(buildPrintHtml({ title, subtitle, columns, rows, printedOn: formatDate(todayJakarta()), logoUrl: `${window.location.origin}/yuk-peduli-logo.png` }));
  doc.close();

  const cleanup = () => frame.remove();

  win.addEventListener("afterprint", cleanup, { once: true });
  // Jaring pengaman bila peramban tidak memicu afterprint.
  setTimeout(cleanup, 5 * 60 * 1000);

  // Cetak setelah logo termuat (atau gagal dimuat), bukan dengan menebak waktu.
  const pending = Array.from(doc.images).filter((img) => !img.complete);
  let printed = false;
  const go = () => {
    if (printed) return;
    printed = true;
    win.focus();
    win.print();
  };

  if (!pending.length) setTimeout(go, 200);
  else {
    let left = pending.length;

    pending.forEach((img) => {
      img.addEventListener("load", () => --left === 0 && go());
      img.addEventListener("error", () => --left === 0 && go());
    });
    setTimeout(go, 3000);
  }

  return true;
}

/** Mode Demo: `data` = rapat, tugas, dan notulen yang sudah disaring sesuai hak akses pengguna demo. */
export function ReportsView({ viewer, data }: { viewer: Viewer; data?: ReportData }) {
  const [type, setType] = React.useState<ReportType>("kinerja");
  const [filters, setFilters] = React.useState<ReportFilters>(EMPTY_FILTERS);
  const [notice, setNotice] = React.useState("");

  const today = todayJakarta();
  const definition = REPORT_TYPES.find((r) => r.id === type) as (typeof REPORT_TYPES)[number];
  const report = buildReport(type, filters, viewer, today, data);
  const invalidRange = !!filters.from && !!filters.to && filters.from > filters.to;
  const pics = visiblePics(viewer, data);
  const units = unitOptions(data?.meetings ?? []);
  const departments = departmentOptions(data?.meetings ?? [], filters.unit);

  const set = <K extends keyof ReportFilters>(key: K, value: ReportFilters[K]) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setNotice("");
  };

  const hasFilter = JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS);
  const showMeetingFilters = type !== "action";
  const periodLabel = filters.from || filters.to ? `${filters.from || "…"} s.d. ${filters.to || "…"}` : "Semua periode";
  const subtitle = `Periode: ${periodLabel} · ${report.summary} · Dibuat ${today}`;

  function exportCsv() {
    const csv =
      "\uFEFF" + [report.columns, ...report.rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");

    link.href = url;
    link.download = `laporan-${type}-${today}.csv`;
    link.click();
    URL.revokeObjectURL(url);

    setNotice("File CSV diunduh.");
    // TODO: catat ekspor ini ke audit_logs di server.
  }

  function exportPdf() {
    const opened = printReport(`Laporan ${definition.name}`, subtitle, report.columns, report.rows);

    setNotice(
      opened
        ? "Dialog cetak dibuka. Pilih “Simpan sebagai PDF” pada pilihan printer."
        : "Dokumen cetak belum dapat disiapkan. Muat ulang halaman lalu coba lagi.",
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Laporan</h1>
        <p className="text-sm text-muted-foreground">
          Rekap rapat, keputusan, dan tindak lanjut per periode, unit, dan PIC. Unduh sebagai CSV atau PDF.
        </p>
      </div>

      {/* JENIS LAPORAN */}
      <div role="tablist" aria-label="Jenis laporan" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {REPORT_TYPES.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            data-report-card=""
            aria-selected={type === r.id}
            onClick={() => { setType(r.id); setNotice(""); }}
            className="relative rounded-xl border-2 p-4 pr-10 text-left shadow-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--identity)"
          >
            <p className="font-semibold">{r.name}</p>
            <p className="mt-1 text-xs leading-5">{r.description}</p>
            {type === r.id && <CheckCircle2 className="absolute right-3 top-3 size-5" aria-hidden="true" />}
            {type === r.id && <span className="sr-only">(dipilih)</span>}
          </button>
        ))}
      </div>

      <Card className="gap-0 overflow-hidden border-card-edge py-0 shadow-sm">
        {/* FILTER */}
        <div className="space-y-3 border-b bg-card-toolbar p-5">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Dari
              <input type="date" value={filters.from} onChange={(e) => set("from", e.target.value)} className={selectClass} />
            </label>

            <label className="flex items-center gap-2 text-sm text-slate-600">
              Sampai
              <input type="date" value={filters.to} onChange={(e) => set("to", e.target.value)} className={selectClass} />
            </label>

            <select aria-label="Unit" value={filters.unit} onChange={(e) => { set("unit", e.target.value); set("department", "all"); }} className={selectClass}>
              <option value="all">Semua Unit</option>
              {units.map((u) => (<option key={u.id} value={u.id}>{u.name}</option>))}
            </select>

            {type !== "kinerja" && (
              <select
                aria-label="Departemen"
                value={filters.department}
                onChange={(e) => set("department", e.target.value)}
                disabled={filters.unit === "all" || departments.length === 0}
                className={selectClass}
              >
                <option value="all">{filters.unit === "all" ? "Pilih unit dahulu" : "Semua Departemen"}</option>
                {departments.map((d) => (<option key={d.id} value={d.id}>{d.name}</option>))}
              </select>
            )}

            {showMeetingFilters && (
              <select aria-label="Jenis rapat" value={filters.type} onChange={(e) => set("type", e.target.value)} className={selectClass}>
                <option value="all">Semua Jenis Rapat</option>
                {typeOptions(data?.meetings ?? []).map((t) => (<option key={t.id} value={t.id}>{t.name}</option>))}
              </select>
            )}

            {type === "rapat" && (
              <select aria-label="Status rapat" value={filters.meetingStatus} onChange={(e) => set("meetingStatus", e.target.value)} className={selectClass}>
                <option value="all">Semua Status Rapat</option>
                {MEETING_STATUSES.map((s) => (<option key={s} value={s}>{s}</option>))}
              </select>
            )}

            {type === "action" && (
              <>
                <select aria-label="PIC" value={filters.pic} onChange={(e) => set("pic", e.target.value)} className={selectClass}>
                  <option value="all">Semua PIC</option>
                  {pics.map((p) => (<option key={p} value={p}>{p}</option>))}
                </select>

                <select aria-label="Status tindak lanjut" value={filters.actionStatus} onChange={(e) => set("actionStatus", e.target.value)} className={selectClass}>
                  <option value="all">Semua Status</option>
                  {ACTION_STATUSES.map((s) => (<option key={s} value={s}>{s}</option>))}
                </select>
              </>
            )}

            {hasFilter && (
              <button type="button" onClick={() => { setFilters(EMPTY_FILTERS); setNotice(""); }} className="pb-2 text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline">
                Reset saringan
              </button>
            )}
          </div>

          {invalidRange && (
            <p role="alert" className="text-xs text-red-600">Tanggal “Dari” tidak boleh setelah tanggal “Sampai”.</p>
          )}
        </div>

        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-600">
              <span className="font-semibold text-slate-800">{definition.name}</span> · {report.summary}
            </p>

            <div className="flex gap-2">
              <button type="button" onClick={exportCsv} disabled={report.rows.length === 0 || invalidRange} className={`${exportButton} btn-export`}>
                <Download className="size-4" />
                CSV
              </button>
              <button type="button" onClick={exportPdf} disabled={report.rows.length === 0 || invalidRange} className={`${exportButton} btn-export`}>
                <Printer className="size-4" />
                PDF
              </button>
            </div>
          </div>

          {notice && (
            <div role="status" className="border-b bg-emerald-50 px-5 py-2.5 text-sm text-emerald-800">{notice}</div>
          )}

          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel yang dapat digulir">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  {report.columns.map((column) => (
                    <th key={column} className="px-4 py-3 text-left font-semibold">{column}</th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {report.rows.map((row, index) => (
                  <tr
                    key={`${index}-${row[0]}`}
                    className={`border-t border-slate-100 align-top transition hover:bg-(--identity-soft) ${row[0] === "Total" ? "bg-slate-50 font-semibold" : ""}`}
                  >
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex} className="px-4 py-3 text-slate-700">{cell}</td>
                    ))}
                  </tr>
                ))}

                {report.rows.length === 0 && (
                  <tr>
                    <td colSpan={report.columns.length} className="py-12 text-center text-muted-foreground">
                      Tidak ada data untuk laporan dan saringan ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Laporan hanya memuat rapat yang boleh Anda lihat (klasifikasi Umum/Internal/Rahasia). Rapat dibatalkan tidak
        dihitung sebagai rapat selesai. Tindak lanjut masuk periode berdasarkan batas waktu. Pembatasan data ditegakkan
        di server (RLS) saat modul tersambung ke database.
      </p>
    </div>
  );
}
