import Link from "@/components/plain-link";
import { requireAuditReader } from "@/lib/auth/guards";
import { Activity, ChevronLeft, ChevronRight, Download, ScrollText, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  AUDIT_ACTIONS,
  auditTerm,
  AUDIT_COLUMNS,
  AUDIT_COLUMNS_ACTOR,
  AUDIT_COLUMNS_FULL,
  MISSING_COLUMN,
  AUDIT_OBJECTS,
  AUDIT_PAGE_SIZE,
  AUDIT_SINCE_OPTIONS,
  applyAuditFilters,
  auditQueryString,
  auditRange,
  hoursAgoIso,
  parseAuditChanges,
  parseAuditFilters,
  type AuditRow,
} from "@/lib/audit";
import { APP_ROLES, ROLE_LABELS } from "@/lib/auth/roles";
import { describeActor } from "@/lib/audit-actor";
import { describeSource } from "@/lib/audit-context-core";
import { formatDateTime } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Audit Log | YP-MMS" };

const inputClass =
  "h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20";

const actionStyles: Record<string, string> = {
  Masuk: "border-slate-200 bg-slate-100 text-slate-600",
  "Masuk gagal": "border-red-200 bg-red-100 text-red-700",
  Keluar: "border-slate-200 bg-slate-100 text-slate-600",
  Buat: "border-blue-200 bg-blue-100 text-blue-700",
  Ubah: "border-sky-200 bg-sky-100 text-sky-700",
  Ajukan: "border-indigo-200 bg-indigo-100 text-indigo-700",
  Setujui: "border-emerald-200 bg-emerald-100 text-emerald-700",
  "Minta revisi": "border-orange-200 bg-orange-100 text-orange-700",
  Verifikasi: "border-emerald-200 bg-emerald-100 text-emerald-700",
  Undang: "border-violet-200 bg-violet-100 text-violet-700",
  "Ubah role": "border-amber-200 bg-amber-100 text-amber-700",
  Aktifkan: "border-emerald-200 bg-emerald-100 text-emerald-700",
  Nonaktifkan: "border-red-200 bg-red-100 text-red-700",
  Hapus: "border-red-300 bg-red-100 text-red-800",
  Ekspor: "border-purple-200 bg-purple-100 text-purple-700",
};

type Props = {
  // Next.js 15+: searchParams berupa Promise.
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AuditLogPage({ searchParams }: Props) {
  const reader = await requireAuditReader();
  const filters = parseAuditFilters(await searchParams);
  const range = auditRange(filters);
  const hasFilter = !!(filters.q || filters.action || filters.object || filters.role || filters.from || filters.to || filters.since);

  const supabase = await createClient();
  const dayAgo = hoursAgoIso(24);
  const offset = (filters.page - 1) * AUDIT_PAGE_SIZE;

  const page = (columns: string, f: typeof filters) =>
    applyAuditFilters(
      supabase
        .from("audit_logs")
        .select(columns, { count: "exact" })
        .order("at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + AUDIT_PAGE_SIZE - 1),
      f,
      range,
    );

  // Kolom metadata belum ada di database lama: tampilkan tanpa metadata (saringan peran diabaikan), bukan galat.
  const load = async () => {
    // Dari kolom terlengkap ke yang lebih sedikit: database yang belum memuat migrasi terbaru tetap menampilkan audit, bukan galat.
    const actor = await page(AUDIT_COLUMNS_ACTOR, filters);

    if (actor.error?.code !== MISSING_COLUMN) return { ...actor, metadata: true };

    const full = await page(AUDIT_COLUMNS_FULL, filters);

    if (full.error?.code !== MISSING_COLUMN) return { ...full, metadata: true };

    return { ...(await page(AUDIT_COLUMNS, { ...filters, role: "" })), metadata: false };
  };

  // Rentang tanggal terbalik: tidak ada kueri hasil, hanya peringatan.
  const [list, all, recent] = await Promise.all([
    range.invalid ? Promise.resolve({ data: [] as AuditRow[], count: 0, error: null, metadata: true }) : load(),
    supabase.from("audit_logs").select("id", { count: "exact", head: true }),
    supabase.from("audit_logs").select("id", { count: "exact", head: true }).gte("at", dayAgo),
  ]);

  const failed = [list, all, recent].find((result) => result.error);

  // Dilempar ke error.tsx (pesan teknis tidak ditampilkan ke pengguna).
  if (failed?.error) throw new Error(`Gagal memuat audit log: ${failed.error.code ?? failed.error.message}`);

  const rows = (list.data ?? []) as AuditRow[];
  const total = list.count ?? 0;
  const pages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  const exportQuery = auditQueryString(filters, { page: 1 });

  const summary = [
    { label: "Total Kejadian", value: all.count ?? 0, icon: ScrollText, color: "text-blue-600", bg: "bg-blue-50" },
    { label: "24 Jam Terakhir", value: recent.count ?? 0, icon: Activity, color: "text-indigo-600", bg: "bg-indigo-50" },
    { label: hasFilter ? "Sesuai Saringan" : "Ditampilkan", value: total, icon: Search, color: "text-emerald-600", bg: "bg-emerald-50" },
  ];

  const link = (page: number) => `/audit-log?${auditQueryString(filters, { page })}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Audit Log</h1>
          <p className="text-sm text-muted-foreground">
            Jejak aktivitas penting: siapa, melakukan apa, pada objek apa, dan kapan. Waktu dalam WIB.
          </p>
          {reader.role === "super_admin" && reader.adminScope && (
            <p className="mt-1 text-xs text-slate-600">
              Menampilkan kejadian yang menyentuh <span className="font-medium">{reader.adminScope.nodeName || "unit Anda"}</span> dan unit di bawahnya. Kejadian tingkat grup dan pengaturan global hanya terlihat oleh Super Admin Grup.
            </p>
          )}
        </div>

        {total > 0 && !range.invalid ? (
          <a
            href={`/audit-log/export${exportQuery ? `?${exportQuery}` : ""}`}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-medium transition btn-export"
          >
            <Download className="size-4" />
            Unduh CSV ({total})
          </a>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {summary.map((item) => (
          <Card key={item.label} className="gap-0 border-card-edge shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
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

      <Card className="gap-0 overflow-hidden border-card-edge py-0 shadow-sm">
        {/* Filter lewat URL (GET): bisa di-bookmark, tombol Kembali berfungsi, tanpa JavaScript */}
        <form method="get" action="/audit-log" className="space-y-3 border-b bg-card-toolbar p-5">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Kata kunci
              <input
                name="q"
                defaultValue={filters.q}
                placeholder="Aktor, objek, ringkasan…"
                maxLength={100}
                className={`${inputClass} w-64 font-normal`}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Aktivitas
              <select name="action" defaultValue={filters.action} className={`${inputClass} font-normal`}>
                <option value="">Semua</option>
                {AUDIT_ACTIONS.map((a) => (<option key={a} value={a}>{auditTerm(a)}</option>))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Objek
              <select name="object" defaultValue={filters.object} className={`${inputClass} font-normal`}>
                <option value="">Semua</option>
                {AUDIT_OBJECTS.map((o) => (<option key={o} value={o}>{auditTerm(o)}</option>))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Peran pelaku
              <select name="role" defaultValue={filters.role} className={`${inputClass} font-normal`}>
                <option value="">Semua</option>
                {APP_ROLES.map((r) => (<option key={r} value={r}>{ROLE_LABELS[r]}</option>))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Rentang waktu
              <select name="rentang" defaultValue={filters.since} className={`${inputClass} font-normal`}>
                <option value="">Semua Waktu</option>
                {AUDIT_SINCE_OPTIONS.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Dari
              <input type="date" name="from" defaultValue={filters.from} className={`${inputClass} font-normal`} />
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Sampai
              <input type="date" name="to" defaultValue={filters.to} className={`${inputClass} font-normal`} />
            </label>

            <button
              type="submit"
              className="inline-flex h-9 items-center justify-center rounded-lg px-4 text-sm font-medium transition focus:outline-none focus-visible:ring-2 btn-primary"
            >
              Terapkan
            </button>

            {hasFilter && (
              <Link href="/audit-log" className="pb-2 text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline">
                Reset saringan
              </Link>
            )}
          </div>

          {range.invalid && (
            <p role="alert" className="text-xs font-medium text-red-600">
              Tanggal “Dari” tidak boleh setelah tanggal “Sampai”. Perbaiki rentang lalu terapkan lagi.
            </p>
          )}
        </form>

        <CardContent className="p-0">
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel yang dapat digulir">
            <table className="w-full min-w-[960px] text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-4 text-left font-semibold">Waktu</th>
                  <th className="px-5 py-4 text-left font-semibold">Aktor</th>
                  <th className="px-5 py-4 text-left font-semibold">Aktivitas</th>
                  <th className="px-5 py-4 text-left font-semibold">Objek</th>
                  <th className="px-5 py-4 text-left font-semibold">Ringkasan</th>
                </tr>
              </thead>

              <tbody>
                {rows.map((row) => {
                  const changes = parseAuditChanges(row.changes);

                  return (
                    <tr key={row.id} className="border-t border-slate-100 align-top transition hover:bg-(--identity-soft)">
                      <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-600">{formatDateTime(row.at)}</td>
                      <td className="px-5 py-4 font-medium text-slate-800">
                        {(() => {
                          const who = describeActor(row);

                          return (
                            <>
                              <span className="break-words">{who.name}</span>
                              {who.initiator === "system" && <Badge variant="outline" className="ml-2 border-slate-300 bg-slate-100 text-slate-700">Sistem</Badge>}
                              {who.email && <span className="block break-all text-xs font-normal text-slate-600">{who.email}</span>}
                              <span className="block text-xs font-normal text-muted-foreground">{who.role ? `Peran saat itu: ${who.role}` : who.initiator === "system" ? "Proses otomatis" : "Peran saat itu tidak tercatat"}</span>
                            </>
                          );
                        })()}
                      </td>
                      <td className="px-5 py-4">
                        <Badge variant="outline" className={actionStyles[row.action] ?? "border-slate-200 bg-slate-100 text-slate-600"}>
                          {auditTerm(row.action)}
                        </Badge>
                      </td>
                      <td className="max-w-xs px-5 py-4">
                        <p className="text-xs text-muted-foreground">{auditTerm(row.object_type)}</p>
                        <p className="break-words font-medium text-slate-700">{row.object_label}</p>
                        {describeActor(row).target && <p className="text-xs text-slate-600">Target: akun {describeActor(row).target}</p>}
                        {row.outcome === "gagal" && <Badge variant="outline" className="mt-1 border-red-200 bg-red-50 text-red-800">Gagal</Badge>}
                      </td>
                      <td className="px-5 py-4 text-slate-600">
                        <p className="break-words">{row.summary}</p>
                        {row.reason && <p className="mt-1 break-words text-xs text-slate-500">Alasan: {row.reason}</p>}
                        {(row.entity_id || row.actor_id || describeSource(row.source)) && (
                          <details className="mt-1 text-xs text-slate-500">
                            <summary className="cursor-pointer font-medium text-blue-700 hover:underline">Metadata</summary>
                            {row.entity_id && <p className="break-all">ID objek: {row.entity_id}</p>}
                            {row.actor_id && <p className="break-all">ID pelaku: {row.actor_id}</p>}
                            {row.session_ref && <p>Rujukan sesi: {row.session_ref}</p>}
                            {describeSource(row.source) && <p className="break-words">Perangkat: {describeSource(row.source)}</p>}
                          </details>
                        )}

                        {changes.length > 0 && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-xs font-medium text-blue-600 hover:underline">
                              Rincian perubahan ({changes.length})
                            </summary>
                            <table className="mt-2 w-full max-w-xl text-xs">
                              <thead className="text-slate-500">
                                <tr>
                                  <th className="py-1 text-left font-semibold">Kolom</th>
                                  <th className="py-1 text-left font-semibold">Sebelum</th>
                                  <th className="py-1 text-left font-semibold">Sesudah</th>
                                </tr>
                              </thead>
                              <tbody>
                                {changes.map((c, index) => (
                                  <tr key={`${c.field}-${index}`} className="border-t border-slate-200">
                                    <td className="py-1.5 pr-3 font-medium text-slate-700">{c.field}</td>
                                    <td className="py-1.5 pr-3 break-words text-slate-500">{c.before ?? "—"}</td>
                                    <td className="py-1.5 break-words text-slate-800">{c.after ?? "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </details>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {rows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-muted-foreground">
                      {range.invalid
                        ? "Perbaiki rentang tanggal untuk melihat hasil."
                        : total > 0
                          ? "Halaman ini di luar jangkauan."
                          : hasFilter
                            ? "Tidak ada kejadian yang sesuai dengan saringan."
                            : "Belum ada kejadian tercatat."}
                      {total > 0 && !range.invalid && (
                        <>
                          {" "}
                          <Link href={link(1)} className="font-medium text-blue-600 hover:underline">Ke halaman pertama</Link>
                        </>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col items-center justify-between gap-3 border-t bg-slate-50/70 px-5 py-3 sm:flex-row">
            <p className="text-xs text-muted-foreground">
              {total === 0
                ? "Tidak ada kejadian"
                : `Menampilkan ${offset + 1}–${Math.min(offset + AUDIT_PAGE_SIZE, total)} dari ${total} kejadian · halaman ${filters.page} dari ${pages}`}
            </p>

            <nav aria-label="Halaman audit log" className="flex gap-2">
              {filters.page > 1 && (
                <Link href={link(filters.page - 1)} className="inline-flex h-8 items-center gap-1 rounded-lg border px-3 text-xs font-medium transition btn-neutral">
                  <ChevronLeft className="size-3.5" />
                  Sebelumnya
                </Link>
              )}
              {filters.page < pages && (
                <Link href={link(filters.page + 1)} className="inline-flex h-8 items-center gap-1 rounded-lg border px-3 text-xs font-medium transition btn-neutral">
                  Berikutnya
                  <ChevronRight className="size-3.5" />
                </Link>
              )}
            </nav>
          </div>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Audit log bersifat hanya-tambah: tidak dapat diubah atau dihapus oleh siapa pun, termasuk dari aplikasi. Kata sandi dan
        token tidak pernah dicatat. Pengunduhan CSV juga tercatat di sini. Alamat IP dan koordinat tidak dicatat; lokasi hanya perkiraan (kota atau wilayah) dan perangkat hanya kategori, sistem, dan peramban. Peran pelaku adalah
        peran saat aksi dicatat; entri lama tidak memilikinya.{!list.metadata && " Metadata tambahan belum diaktifkan di database ini."}
      </p>
    </div>
  );
}
