import { getSessionState } from "@/lib/auth/session";
import { getFeatureAccess } from "@/lib/auth/workflow-access";
import {
  AUDIT_COLUMNS,
  AUDIT_COLUMNS_ACTOR,
  AUDIT_COLUMNS_FULL,
  MISSING_COLUMN,
  AUDIT_EXPORT_CAP,
  applyAuditFilters,
  auditChangesText,
  auditFiltersSummary,
  auditRange,
  csvCell,
  parseAuditFilters,
  type AuditRow,
} from "@/lib/audit";
import { actorText, describeActor } from "@/lib/audit-actor";
import { describeSource } from "@/lib/audit-context-core";
import { formatDateTime } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

/** Ukuran satu permintaan ke PostgREST (batas bawaan Supabase 1000 baris). */
const BATCH = 1000;

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * Ekspor audit log ke CSV mengikuti filter yang sama dengan halaman.
 * Rute handler TIDAK melewati layout, jadi pemeriksaan Super Admin/Auditor dilakukan di sini.
 * Ekspor DICATAT dahulu di audit log; bila pencatatan gagal, ekspor dibatalkan (tidak ada ekspor tak tercatat).
 */
export async function GET(request: Request) {
  const session = await getSessionState();

  if (session.status !== "ok") return text("Silakan masuk terlebih dahulu.", 401);
  // Super Admin, atau penugasan Auditor (PRD §13). Basis data menolak lagi bila tidak berwenang (admin_log_audit_export).
  if (session.user.role !== "super_admin" && !(await getFeatureAccess()).auditor) return text("Anda tidak berwenang mengekspor audit log.", 403);

  const filters = parseAuditFilters(Object.fromEntries(new URL(request.url).searchParams.entries()));
  const range = auditRange(filters);

  if (range.invalid) return text("Tanggal “Dari” tidak boleh setelah tanggal “Sampai”.", 400);

  const supabase = await createClient();
  const rows: AuditRow[] = [];

  let columns = AUDIT_COLUMNS_ACTOR;
  const batch = (offset: number) =>
    applyAuditFilters(
      supabase
        .from("audit_logs")
        .select(columns, { count: "exact" })
        .order("at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + BATCH - 1),
      filters,
      range,
    );

  for (let offset = 0; offset < AUDIT_EXPORT_CAP; offset += BATCH) {
    let result = await batch(offset);

    // Tanpa kolom metadata, saringan peran tidak dapat dipenuhi: tolak, jangan mengekspor hasil yang tidak disaring.
    if (result.error?.code === MISSING_COLUMN && !filters.role) {
      columns = AUDIT_COLUMNS_FULL;
      result = await batch(offset);
    }

    if (result.error?.code === MISSING_COLUMN && !filters.role) {
      columns = AUDIT_COLUMNS;
      result = await batch(offset);
    }

    const { data, count, error } = result;

    if (error) {
      console.error("[ekspor audit] gagal membaca:", error.code ?? "tanpa kode");

      return text("Gagal mengambil data audit log.", 500);
    }

    // Tolak (bukan memotong diam-diam) bila hasil melebihi batas, agar file tidak terkesan lengkap padahal tidak.
    if (offset === 0 && (count ?? 0) > AUDIT_EXPORT_CAP) {
      return text(`Terlalu banyak data (${count} baris, batas ${AUDIT_EXPORT_CAP}). Persempit saringan atau rentang tanggal.`, 400);
    }

    rows.push(...((data ?? []) as AuditRow[]));

    if ((data ?? []).length < BATCH) break;
  }

  const { error: logError } = await supabase.rpc("admin_log_audit_export", {
    p_rows: rows.length,
    p_filters: auditFiltersSummary(filters),
  });

  if (logError) {
    console.error("[ekspor audit] gagal mencatat ekspor:", logError.code ?? "tanpa kode");

    return text("Gagal mencatat ekspor di audit log, sehingga ekspor dibatalkan.", 500);
  }

  const header = ["Waktu (WIB)", "Aktor", "ID aktor", "Pemrakarsa", "Aktivitas", "Jenis Objek", "Objek", "Ringkasan", "Perubahan", "Peran aktor saat itu", "Target akun", "Hasil", "ID objek", "Alasan", "Rujukan sesi", "Perangkat dan lokasi"];
  const lines = [header, ...rows.map((r) => [formatDateTime(r.at), actorText(describeActor(r)), r.actor_id ?? "", describeActor(r).initiator === "system" ? "Sistem" : "Pengguna", r.action, r.object_type, r.object_label, r.summary, auditChangesText(r.changes), describeActor(r).role ?? "tidak tercatat", describeActor(r).target ?? "", r.outcome ?? "", r.entity_id ?? "", r.reason ?? "", r.session_ref ?? "", describeSource(r.source)])];

  // BOM agar Excel membaca UTF-8; sel dinetralkan dari injeksi rumus.
  const csv = "\uFEFF" + lines.map((line) => line.map(csvCell).join(",")).join("\r\n");
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit-log-${day}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
