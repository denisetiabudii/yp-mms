/**
 * Audit log (FR-016, PRD bagian 15): helper murni untuk halaman dan ekspor.
 * Data sumbernya tabel public.audit_logs (hanya-tambah, ditulis oleh fungsi database).
 */

import { isAppRole } from "@/lib/auth/roles";

export const AUDIT_ACTIONS = [
  "Masuk",
  "Masuk gagal",
  "Keluar",
  "Buat",
  "Ubah",
  "Ajukan",
  "Setujui",
  "Minta revisi",
  "Verifikasi",
  "Undang",
  "Ubah role",
  "Aktifkan",
  "Nonaktifkan",
  "Hapus",
  "Ekspor",
  "Batalkan",
  "Beri akses rapat",
  "Cabut akses rapat",
  "Tetapkan penanggung jawab",
  "Cabut penanggung jawab",
  "Pemulihan penanggung jawab",
  "Cabut sesi",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_OBJECTS = [
  "Akun",
  "Pengguna",
  "Organisasi",
  "Rapat",
  "Notulen",
  "Keputusan",
  "Action item",
  "Audit log",
  "Peserta Rapat",
  "Kehadiran Rapat",
  "Akses Rapat",
  "Catatan tindak lanjut",
  "Jenis Rapat",
  "Pengaturan",
] as const;
export type AuditObject = (typeof AUDIT_OBJECTS)[number];

export type AuditChange = { field: string; before: string | null; after: string | null };

/** Baris tabel public.audit_logs. */
export type AuditRow = {
  id: number;
  at: string;
  actor_name: string;
  action: string;
  object_type: string;
  object_label: string;
  summary: string;
  changes: unknown;
  actor_id?: string | null;
  actor_email?: string | null;
  target_user_id?: string | null;
  initiator?: "user" | "system" | null;
  outcome?: "berhasil" | "gagal" | null;
  session_ref?: string | null;
  actor_role?: string | null;
  entity_id?: string | null;
  /** Perangkat, sistem operasi, peramban, dan lokasi perkiraan (v2, ditandatangani server); baris lama {agent} diabaikan. */
  source?: unknown;
  reason?: string | null;
};

export const AUDIT_COLUMNS = "id, at, actor_name, action, object_type, object_label, summary, changes";
/** Dengan metadata PRD 15.3 (migrasi 20261208000000). Pemanggil kembali ke AUDIT_COLUMNS bila kolomnya belum ada. */
export const AUDIT_COLUMNS_FULL = `${AUDIT_COLUMNS}, actor_role, entity_id, source, reason`;
/** Model pelaku (20261212000000): email pelaku saat itu, target akun, pemrakarsa, hasil, rujukan sesi. */
export const AUDIT_COLUMNS_ACTOR = `${AUDIT_COLUMNS_FULL}, actor_id, actor_email, target_user_id, initiator, outcome, session_ref`;
/** Galat Postgres "kolom tidak ada". */
export const MISSING_COLUMN = "42703";
export const AUDIT_PAGE_SIZE = 25;
/** Batas baris per ekspor CSV; lebih dari ini diminta mempersempit filter. */
export const AUDIT_EXPORT_CAP = 10_000;
const MAX_PAGE = 10_000;

export type AuditFilters = {
  q: string;
  action: string;
  object: string;
  /** Peran pelaku saat aksi dicatat. */
  role: string;
  from: string;
  to: string;
  /** Rentang relatif dalam jam ("24", "72", "168", "720", "2160"); kosong = semua waktu. */
  since: string;
  page: number;
};

/**
 * Rentang waktu relatif. Dihitung dari JAM SAAT INI dalam jam (bukan hari kalender): "24 Jam Terakhir" = sekarang
 * dikurangi 24 jam. "Semua Waktu" (kosong) diperbolehkan karena halaman dan ekspor ini hanya untuk Super Admin dan
 * tidak ada kebijakan retensi/pembatasan yang terdokumentasi.
 */
export const AUDIT_SINCE_OPTIONS = [
  { value: "24", hours: 24, label: "24 Jam Terakhir" },
  { value: "72", hours: 72, label: "3 Hari Terakhir" },
  { value: "168", hours: 168, label: "7 Hari Terakhir" },
  { value: "720", hours: 720, label: "30 Hari Terakhir" },
  { value: "2160", hours: 2160, label: "90 Hari Terakhir" },
] as const;

type Params = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

/** Tanggal nyata berformat YYYY-MM-DD; selain itu dianggap kosong. */
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";

  const parsed = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : "";
}

/** Normalisasi parameter URL. Nilai yang tidak dikenal diabaikan (bukan dipercaya). */
export function parseAuditFilters(params: Params): AuditFilters {
  const action = first(params.action);
  const object = first(params.object);
  const page = Number(first(params.page));

  return {
    q: first(params.q).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 100),
    action: (AUDIT_ACTIONS as readonly string[]).includes(action) ? action : "",
    object: (AUDIT_OBJECTS as readonly string[]).includes(object) ? object : "",
    role: isAppRole(first(params.role)) ? first(params.role) : "",
    from: validDate(first(params.from)),
    to: validDate(first(params.to)),
    since: AUDIT_SINCE_OPTIONS.some((o) => o.value === first(params.rentang)) ? first(params.rentang) : "",
    page: Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1,
  };
}

/**
 * ISO timestamp for "N hours ago". Lives outside the page component because the
 * react-hooks/purity rule forbids reading the clock while rendering.
 */
export function hoursAgoIso(hours: number, now: number = Date.now()) {
  return new Date(now - hours * 60 * 60 * 1000).toISOString();
}

/**
 * Batas waktu (zona Asia/Jakarta) untuk filter tanggal dan rentang relatif. Bila keduanya ada, batas bawah yang lebih
 * baru yang dipakai (irisan). `invalid` = "Dari" setelah "Sampai". `now` dapat disuntikkan untuk pengujian.
 */
export function auditRange(f: Pick<AuditFilters, "from" | "to"> & { since?: string }, now: number = Date.now()) {
  const custom = f.from ? `${f.from}T00:00:00+07:00` : undefined;
  const hours = AUDIT_SINCE_OPTIONS.find((o) => o.value === f.since)?.hours;
  const relative = hours ? hoursAgoIso(hours, now) : undefined;
  const from = custom && relative ? (Date.parse(custom) > Date.parse(relative) ? custom : relative) : (custom ?? relative);

  return {
    from,
    to: f.to ? `${f.to}T23:59:59.999+07:00` : undefined,
    invalid: !!f.from && !!f.to && f.from > f.to,
  };
}

/**
 * Filter pencarian teks bebas untuk PostgREST .or(). Input pengguna disaring dari
 * karakter yang mengubah tata bahasa filter atau pola ILIKE (% _ * , ( ) " \) sehingga
 * tidak bisa menyisipkan kondisi lain. Mengembalikan null bila tidak ada kata yang bisa dicari.
 */
export function auditOrFilter(q: string) {
  const clean = q
    .replace(/[%_*,()"\\\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);

  if (!clean) return null;

  const pattern = `"%${clean}%"`;

  return `actor_name.ilike.${pattern},object_label.ilike.${pattern},summary.ilike.${pattern}`;
}

/** Terapkan filter ke query Supabase (dipakai halaman dan ekspor agar hasilnya konsisten). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyAuditFilters(query: any, f: AuditFilters, range: ReturnType<typeof auditRange>) {
  let next = query;

  if (f.action) next = next.eq("action", f.action);
  if (f.object) next = next.eq("object_type", f.object);
  if (f.role) next = next.eq("actor_role", f.role);
  if (range.from) next = next.gte("at", range.from);
  if (range.to) next = next.lte("at", range.to);

  const or = auditOrFilter(f.q);

  if (or) next = next.or(or);

  return next;
}

/** Query string untuk tautan (filter + halaman); nilai bawaan tidak ikut ditulis. */
export function auditQueryString(f: AuditFilters, override: Partial<AuditFilters> = {}) {
  const merged = { ...f, ...override };
  const params = new URLSearchParams();

  if (merged.q) params.set("q", merged.q);
  if (merged.action) params.set("action", merged.action);
  if (merged.object) params.set("object", merged.object);
  if (merged.role) params.set("role", merged.role);
  if (merged.from) params.set("from", merged.from);
  if (merged.to) params.set("to", merged.to);
  if (merged.since) params.set("rentang", merged.since);
  if (merged.page > 1) params.set("page", String(merged.page));

  return params.toString();
}

/** Ringkasan filter (tanpa halaman) untuk dicatat bersama ekspor. */
export function auditFiltersSummary(f: AuditFilters) {
  const parts = [
    f.q && `kata kunci="${f.q}"`,
    f.action && `aksi=${f.action}`,
    f.object && `objek=${f.object}`,
    f.role && `peran=${f.role}`,
    f.from && `dari=${f.from}`,
    f.to && `sampai=${f.to}`,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join("; ") : "(tanpa saringan)";
}

const asText = (value: unknown) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);

  return JSON.stringify(value).slice(0, 300);
};

/** Ubah kolom jsonb `changes` menjadi daftar perubahan yang aman; bentuk tak dikenal diabaikan. */
export function parseAuditChanges(value: unknown): AuditChange[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];

    const row = item as Record<string, unknown>;

    return typeof row.field === "string" ? [{ field: row.field, before: asText(row.before), after: asText(row.after) }] : [];
  });
}

/** Teks ringkas perubahan untuk CSV: "Role: staff → notulis; ..." */
export function auditChangesText(value: unknown) {
  return parseAuditChanges(value)
    .map((c) => `${c.field}: ${c.before ?? "—"} → ${c.after ?? "—"}`)
    .join("; ");
}

/**
 * Menetralkan sel CSV agar tidak dieksekusi sebagai rumus di Excel/Sheets
 * (CSV injection): sel yang diawali = + - @ diberi awalan apostrof.
 */
export function csvCell(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;

  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Nilai aksi/objek audit disimpan apa adanya (baris `audit_logs` yang ada memakai nilai ini), jadi yang diterjemahkan
 * hanya tampilannya ke pengguna.
 */
const AUDIT_TERMS: Record<string, string> = { "Ubah role": "Ubah peran", "Action item": "Tindak Lanjut", "Audit log": "Log audit" };

export const auditTerm = (value: string) => AUDIT_TERMS[value] ?? value;
