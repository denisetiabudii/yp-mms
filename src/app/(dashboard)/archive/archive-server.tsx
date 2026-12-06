import Link from "next/link";
import { Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { compactFilterClass } from "@/components/ui/form-styles";
import type { MeetingDirectory } from "@/lib/meeting-data/directory";
import type { Meeting } from "@/lib/meeting-data/model";
import { PAGE_SIZE, type SearchFilters } from "@/lib/meeting-data/search";
import { classificationStyles, formatDate, formatTimeRange, meetingStatusStyles, minuteStatusStyles } from "@/lib/meetings";
import { departmentNameOf, unitNameOf } from "@/lib/meeting-units";

const MATCH_LABEL: Record<string, string> = { peserta: "Ditemukan pada daftar peserta", notulen: "Ditemukan pada isi notulen" };

/** Parameter URL dari penyaring; kosong dibuang. */
function href(filters: SearchFilters, page: number) {
  const p = new URLSearchParams();
  const map: [string, string][] = [["q", filters.q], ["org", filters.org], ["type", filters.type], ["class", filters.classification], ["status", filters.status], ["minute", filters.minute], ["participant", filters.participant], ["from", filters.from], ["to", filters.to]];

  for (const [k, v] of map) if (v) p.set(k, v);
  if (page > 1) p.set("page", String(page));

  const qs = p.toString();

  return qs ? `/archive?${qs}` : "/archive";
}

const field = `${compactFilterClass} w-full`;

/**
 * Arsip Produksi: pencarian terindeks dan penomoran halaman dijalankan di basis data (search_meetings, RLS pemanggil). Tanpa JavaScript
 * di sisi klien: penyaring adalah formulir GET sehingga setiap hasil punya URL yang dapat dibagikan dan halaman tidak memuat seluruh rapat.
 */
export function ArchiveServer({ filters, page, total, meetings, matched, directory }: { filters: SearchFilters; page: number; total: number; meetings: Meeting[]; matched: Map<string, string | null>; directory: MeetingDirectory }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilter = Object.values(filters).some(Boolean);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Arsip Rapat</h1>
        <p className="text-sm text-muted-foreground">Rapat yang telah selesai atau dibatalkan beserta notulen, keputusan, dan tindak lanjutnya. Pencarian mencakup judul, nomor, peserta, dan isi notulen yang sudah disetujui.</p>
      </div>

      <Card className="gap-0 overflow-hidden border-card-edge py-0 shadow-sm">
        <form method="get" action="/archive" className="space-y-3 border-b bg-card-toolbar p-5" aria-label="Cari dan saring arsip">
          <div>
            <label htmlFor="archive-q" className="mb-1 block text-xs font-medium text-slate-600">Cari arsip</label>
            <input id="archive-q" name="q" defaultValue={filters.q} maxLength={100} placeholder="Cari judul, nomor, peserta, atau isi notulen..." className={field} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs font-medium text-slate-600">Unit / departemen
              <select name="org" defaultValue={filters.org} className={`${field} mt-1`}>
                <option value="">Semua</option>
                {directory.units.map((u) => (
                  <optgroup key={u.id} label={u.name}>
                    <option value={u.id}>{u.name} (seluruh unit)</option>
                    {u.sub.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600">Jenis rapat
              <select name="type" defaultValue={filters.type} className={`${field} mt-1`}>
                <option value="">Semua</option>
                {directory.types.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600">Klasifikasi
              <select name="class" defaultValue={filters.classification} className={`${field} mt-1`}>
                <option value="">Semua</option>
                <option value="umum">Umum</option><option value="internal">Internal</option><option value="rahasia">Rahasia</option>
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600">Status rapat
              <select name="status" defaultValue={filters.status} className={`${field} mt-1`}>
                <option value="">Semua</option><option value="selesai">Selesai</option><option value="dibatalkan">Dibatalkan</option>
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600">Status notulen
              <select name="minute" defaultValue={filters.minute} className={`${field} mt-1`}>
                <option value="">Semua</option><option value="tanpa">Belum ada notulen</option><option value="draft">Draf</option><option value="menunggu_review">Menunggu tinjauan</option>
                <option value="revisi">Revisi</option><option value="ditolak">Ditolak</option><option value="disetujui">Disetujui</option>
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600">Peserta
              <select name="participant" defaultValue={filters.participant} className={`${field} mt-1`}>
                <option value="">Semua</option>
                {directory.people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.position ? ` — ${p.position}` : ""}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600">Dari tanggal
              <input type="date" name="from" defaultValue={filters.from} className={`${field} mt-1`} />
            </label>
            <label className="text-xs font-medium text-slate-600">Sampai tanggal
              <input type="date" name="to" defaultValue={filters.to} className={`${field} mt-1`} />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className="inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium btn-primary">Cari</button>
            {hasFilter && <Link href="/archive" className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Hapus pencarian</Link>}
          </div>
        </form>

        <p role="status" className="border-b px-5 py-2 text-sm text-slate-600">{total} rapat ditemukan{pages > 1 ? ` · halaman ${page} dari ${pages}` : ""}</p>

        {meetings.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-600">{hasFilter ? "Tidak ada rapat terarsip yang cocok dengan pencarian Anda." : "Belum ada rapat terarsip."}</p>
        ) : (
          <ul className="divide-y">
            {meetings.map((m) => (
              <li key={m.id} className="space-y-2 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-slate-600">{m.number || "—"}</p>
                    <Link href={`/meetings/${m.id}`} className="flex items-center gap-1.5 text-base font-semibold text-slate-900 hover:text-blue-700">
                      {m.classification === "Rahasia" && <Lock className="size-4 shrink-0" aria-label="Rahasia" />}<span className="break-words">{m.title}</span>
                    </Link>
                    <p className="text-sm text-slate-600">{formatDate(m.date)}, {formatTimeRange(m.startTime, m.endTime)} · {unitNameOf(m) ?? "—"}{departmentNameOf(m) ? ` / ${departmentNameOf(m)}` : ""}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="outline" className={meetingStatusStyles[m.status]}>{m.status}</Badge>
                    <Badge variant="outline" className={minuteStatusStyles[m.minuteStatus]}>{m.minuteStatus}</Badge>
                    <Badge variant="outline" className={classificationStyles[m.classification]}>{m.classification}</Badge>
                  </div>
                </div>
                {matched.get(m.id) && MATCH_LABEL[matched.get(m.id) as string] && <p className="text-xs text-blue-700">{MATCH_LABEL[matched.get(m.id) as string]}</p>}
                <p className="text-xs text-slate-600">{m.decisionCount} keputusan · {m.actionItemCount} tindak lanjut · <Link href={`/minutes/${m.id}`} className="text-blue-700 underline">Buka notulen</Link></p>
              </li>
            ))}
          </ul>
        )}

        {pages > 1 && (
          <nav aria-label="Halaman hasil" className="flex items-center justify-between border-t p-4 text-sm">
            {page > 1 ? <Link rel="prev" href={href(filters, page - 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 hover:bg-slate-50">Sebelumnya</Link> : <span />}
            <span className="text-slate-600">Halaman {page} dari {pages}</span>
            {page < pages ? <Link rel="next" href={href(filters, page + 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 hover:bg-slate-50">Berikutnya</Link> : <span />}
          </nav>
        )}
      </Card>
    </div>
  );
}
