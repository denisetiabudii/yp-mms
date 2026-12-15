/**
 * Pemeriksaan kesehatan sistem (Super Admin). Bagian murni: menilai konfigurasi server dan laporan basis data menjadi daftar periksa
 * yang mudah dibaca. Tidak pernah memuat nilai rahasia: hanya "terpasang / belum".
 */
export type HealthStatus = "ok" | "warn" | "fail";
export type HealthCheck = { id: string; label: string; status: HealthStatus; detail: string };

export type EnvReport = { url: boolean; publishableKey: boolean; secretKey: boolean; signingKeyReadable: boolean; onVercel: boolean; demoEnabled: boolean };

export type DbReport = {
  cron: { installed: boolean; job_active?: boolean; last_run?: string | null; last_status?: string | null; runs_24h?: number; failed_24h?: number };
  rls: { tables: number; without_rls: string[] };
  realtime: string[];
  storage: { attachments_bucket: boolean; attachments_private: boolean };
  search: { meetings: number; indexed: number };
  scheduled_notifications_24h: number;
} | null;

const REALTIME_NEEDED = ["account_notices", "notifications", "temp_access"];

export function evaluateHealth(env: EnvReport, db: DbReport, now = Date.now()): HealthCheck[] {
  const c = (id: string, label: string, status: HealthStatus, detail: string): HealthCheck => ({ id, label, status, detail });
  const out: HealthCheck[] = [
    c("env-public", "Konfigurasi publik Supabase", env.url && env.publishableKey ? "ok" : "fail", env.url && env.publishableKey ? "URL dan kunci publik terpasang." : "NEXT_PUBLIC_SUPABASE_URL atau kunci publik belum diatur."),
    c("env-secret", "Kunci rahasia server (SUPABASE_SECRET_KEY)", env.secretKey ? "ok" : "fail", env.secretKey ? "Terpasang di server." : "Belum terpasang: undangan, blokir login akun nonaktif, audit masuk gagal, dan metadata perangkat/lokasi tidak aktif."),
    c("env-signing", "Kunci tanda tangan konteks audit", env.signingKeyReadable ? "ok" : "warn", env.signingKeyReadable ? "Server dapat membaca kunci (perangkat/lokasi tercatat di audit)." : "Server tidak dapat membaca kunci: audit tetap tercatat tanpa perangkat/lokasi."),
    c("env-geo", "Lokasi perkiraan dari hosting", env.onVercel ? "ok" : "warn", env.onVercel ? "Berjalan di Vercel: header geolokasi dipercaya." : "Bukan Vercel: lokasi dicatat sebagai \"unknown\" (aman)."),
    c("env-demo", "Mode Demo", env.demoEnabled ? "warn" : "ok", env.demoEnabled ? "Masih AKTIF (NEXT_PUBLIC_DEMO_MODE_ENABLED=true): halaman /demo terbuka. Matikan sebelum dipakai klien." : "Tidak aktif (benar untuk produksi)."),
  ];

  if (!db) return [...out, c("db", "Laporan basis data", "fail", "system_health() tidak dapat dibaca (migrasi belum diterapkan atau Anda bukan Super Admin).")];

  const lastRun = db.cron.last_run ? Date.parse(db.cron.last_run) : NaN;
  const stale = !Number.isFinite(lastRun) || now - lastRun > 10 * 60_000;

  out.push(
    c("cron", "Penjadwal (kedaluwarsa akses, draf, notifikasi)", !db.cron.installed || !db.cron.job_active ? "fail" : stale || (db.cron.failed_24h ?? 0) > 0 ? "warn" : "ok",
      !db.cron.installed ? "pg_cron belum terpasang: penyapuan hanya saat halaman dibuka." : !db.cron.job_active ? "Job yp-maintenance-sweep tidak aktif." : `Aktif; ${db.cron.runs_24h ?? 0} putaran/24 jam, ${db.cron.failed_24h ?? 0} gagal; terakhir ${db.cron.last_status ?? "-"}.`),
    c("rls", "RLS pada seluruh tabel publik", db.rls.without_rls.length === 0 ? "ok" : "fail", db.rls.without_rls.length === 0 ? `${db.rls.tables} tabel, semuanya ber-RLS.` : `Tanpa RLS: ${db.rls.without_rls.join(", ")}.`),
    c("realtime", "Realtime (notifikasi, pemberitahuan akun, permintaan akses)", REALTIME_NEEDED.every((t) => db.realtime.includes(t)) ? "ok" : "fail", REALTIME_NEEDED.every((t) => db.realtime.includes(t)) ? "Tabel yang diperlukan terdaftar." : `Belum terdaftar: ${REALTIME_NEEDED.filter((t) => !db.realtime.includes(t)).join(", ")}.`),
    c("storage", "Penyimpanan lampiran (bucket privat)", db.storage.attachments_bucket && db.storage.attachments_private ? "ok" : "fail", db.storage.attachments_bucket ? (db.storage.attachments_private ? "Bucket ada dan privat." : "Bucket ada tetapi PUBLIK.") : "Bucket belum ada."),
    c("search", "Indeks pencarian (keterlacakan 100%)", db.search.meetings === db.search.indexed ? "ok" : "fail", `${db.search.indexed} dari ${db.search.meetings} rapat terindeks.`),
  );

  return out;
}
