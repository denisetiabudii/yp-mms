/**
 * Penyajian audit keamanan (logika murni): pengelompokan prioritas, waktu kejadian (WIB), dan saringan waktu.
 * Hanya presentasi: tidak pernah mengubah peristiwa atau insiden tersimpan, dan tidak mengubah logika deteksi/klasifikasi.
 *
 * Waktu "sekarang" adalah JAM SIMULASI Mode Demo (clockIso), bukan jam perangkat, agar rentang relatif konsisten dengan data demo.
 * Semua batas hari dan format memakai zona Asia/Jakarta (WIB, UTC+7 tanpa DST).
 */

import { filterEvents, type IncidentFilter } from "@/domain/security/selectors";
import type { SecurityEventRec, SecurityIncidentRec, Severity } from "@/domain/security/types";
import type { DemoDb } from "@/domain/types";

export const TZ = "Asia/Jakarta";
const HOUR = 3_600_000;

/* ------------------------------ Waktu ------------------------------ */

/** Milidetik waktu kejadian; null bila kosong atau tidak valid (tidak pernah dikarang). */
export function parseTime(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== "string") return null;

  const ms = Date.parse(iso);

  return Number.isNaN(ms) ? null : ms;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** Bagian tanggal-waktu pada zona WIB. */
function wibParts(ms: number) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );

  return { y: parts.year!, m: parts.month!, d: parts.day!, hh: parts.hour!, mm: parts.minute! };
}

/** Tanggal kalender WIB (YYYY-MM-DD). */
export function wibDate(ms: number): string {
  const p = wibParts(ms);

  return `${p.y}-${p.m}-${p.d}`;
}

/** Mis. `02 Des 2026, 10:35 WIB`. Tanpa waktu valid: penjelasan eksplisit, bukan nilai karangan. */
export function formatWib(iso: string | null | undefined): string {
  const ms = parseTime(iso);

  if (ms === null) return iso ? "Waktu tidak valid" : "Waktu tidak tersedia";

  const p = wibParts(ms);

  return `${p.d} ${MONTHS[Number(p.m) - 1]} ${p.y}, ${p.hh}:${p.mm} WIB`;
}

export type TimeFilterKind = "all" | "today" | "24h" | "7d" | "30d" | "custom" | "undated";
export type TimeFilter = { kind: TimeFilterKind; from?: string; to?: string };

export const TIME_FILTER_LABEL: Record<TimeFilterKind, string> = {
  all: "Semua waktu",
  today: "Hari ini",
  "24h": "24 jam terakhir",
  "7d": "7 hari terakhir",
  "30d": "30 hari terakhir",
  custom: "Rentang tanggal kustom",
  undated: "Tanpa waktu valid",
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string) => DATE_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00+07:00`)) && wibDate(Date.parse(`${s}T00:00:00+07:00`)) === s;

/** Galat validasi rentang kustom, atau null bila sah. Salah satu ujung boleh kosong, tetapi tidak keduanya. */
export function validateRange(from: string | undefined, to: string | undefined): string | null {
  if (!from && !to) return "Pilih tanggal mulai dan/atau tanggal akhir.";
  if (from && !validDate(from)) return "Tanggal mulai tidak valid.";
  if (to && !validDate(to)) return "Tanggal akhir tidak valid.";
  if (from && to && from > to) return "Tanggal mulai tidak boleh setelah tanggal akhir.";

  return null;
}

/**
 * Batas inklusif: awal hari tanggal mulai (00:00:00.000 WIB) sampai akhir hari tanggal akhir (23:59:59.999 WIB).
 * "Hari ini" = tanggal kalender WIB yang sama dengan sekarang. "24 jam/7 hari/30 hari terakhir" = jendela bergulir
 * (24, 168, 720 jam) yang berakhir pada sekarang, batas awalnya inklusif.
 */
export function matchesTime(ms: number | null, f: TimeFilter, nowMs: number): boolean {
  if (f.kind === "all") return true;
  if (f.kind === "undated") return ms === null;
  if (ms === null) return false; // tidak pernah ditempatkan diam-diam pada rentang tanggal

  switch (f.kind) {
    case "today":
      return wibDate(ms) === wibDate(nowMs);
    case "24h":
      return ms >= nowMs - 24 * HOUR && ms <= nowMs;
    case "7d":
      return ms >= nowMs - 7 * 24 * HOUR && ms <= nowMs;
    case "30d":
      return ms >= nowMs - 30 * 24 * HOUR && ms <= nowMs;
    case "custom": {
      if (validateRange(f.from, f.to)) return false;

      const start = f.from ? Date.parse(`${f.from}T00:00:00.000+07:00`) : -Infinity;
      const end = f.to ? Date.parse(`${f.to}T23:59:59.999+07:00`) : Infinity;

      return ms >= start && ms <= end;
    }
  }
}

/* ------------------------------ Prioritas ------------------------------ */

export type PriorityGroup = "review" | "critical" | "high" | "medium" | "low" | "informational";

export const GROUP_ORDER: PriorityGroup[] = ["review", "critical", "high", "medium", "low", "informational"];

export const GROUP_META: Record<PriorityGroup, { label: string; description: string; defaultOpen: boolean }> = {
  review: { label: "Perlu tinjauan — keparahan atau urgensi tidak jelas", description: "Data keparahan/urgensi tidak lengkap atau tidak dikenali; diperlakukan perlu ditinjau, bukan aman.", defaultOpen: true },
  critical: { label: "Kritis — respons segera", description: "Dugaan kompromi, integritas audit terganggu, atau ancaman kritis lain. Tangani sekarang.", defaultOpen: true },
  high: { label: "Tinggi — prioritas tinggi", description: "Akses tidak sah serius, eskalasi hak, pelanggaran lintas unit, atau dugaan eksploitasi. Tangani hari ini.", defaultOpen: true },
  medium: { label: "Sedang — perlu penyelidikan", description: "Aktivitas mencurigakan, pola akses tidak lazim, atau kegagalan berulang yang perlu diselidiki.", defaultOpen: false },
  low: { label: "Rendah — pemantauan", description: "Percobaan yang diblokir dan kejadian berdampak terbatas tanpa indikasi kompromi lanjutan.", defaultOpen: false },
  informational: { label: "Informasional — aktivitas tercatat", description: "Tercatat untuk kesadaran dan pemantauan; tidak memerlukan respons insiden segera.", defaultOpen: false },
};

const SEVERITY_GROUP: Record<Severity, Exclude<PriorityGroup, "review" | "informational">> = { critical: "critical", high: "high", medium: "medium", low: "low" };
const GROUP_RANK: Record<Exclude<PriorityGroup, "review" | "informational">, number> = { low: 1, medium: 2, high: 3, critical: 4 };

/** Urgensi respons yang TERTURUNKAN dari hasil peristiwa yang sudah ada (tidak disimpan, tidak ditulis ulang). */
export const URGENCY: Record<string, { label: string; floor: Exclude<PriorityGroup, "review" | "informational"> | "informational" }> = {
  integrity_suspect: { label: "Segera", floor: "critical" },
  possible_compromise: { label: "Segera", floor: "critical" },
  visibility_gap: { label: "Perlu tindak lanjut", floor: "high" },
  detected: { label: "Perlu ditinjau", floor: "medium" },
  blocked: { label: "Pantau", floor: "low" },
  response: { label: "Dicatat", floor: "informational" },
};

export function urgencyOf(e: Pick<SecurityEventRec, "outcome">): string {
  return URGENCY[e.outcome]?.label ?? "Tidak jelas";
}

/**
 * Kelompok tampilan: gabungan keparahan DAN urgensi (yang lebih berat menang). Peristiwa "response" (langkah respons yang
 * dicatat) bersifat informasional. Keparahan atau urgensi yang tidak dikenali -> "Perlu tinjauan", bukan dianggap aman.
 */
export function displayGroup(e: Pick<SecurityEventRec, "severity" | "outcome">): PriorityGroup {
  const urgency = URGENCY[e.outcome];

  if (!urgency || !(e.severity in SEVERITY_GROUP)) return "review";
  if (urgency.floor === "informational") return "informational";

  const bySeverity = SEVERITY_GROUP[e.severity];

  return GROUP_RANK[bySeverity] >= GROUP_RANK[urgency.floor] ? bySeverity : urgency.floor;
}

/* ------------------------------ Saringan gabungan ------------------------------ */

export type AuditFilter = {
  base: Omit<IncidentFilter, "from" | "to">;
  search: string;
  time: TimeFilter;
};

export const emptyAuditFilter = (): AuditFilter => ({ base: {}, search: "", time: { kind: "all" } });

export function incidentOf(db: DemoDb, e: SecurityEventRec): SecurityIncidentRec | undefined {
  return db.securityIncidents?.find((i) => i.incidentId === e.incidentId);
}

/** Saringan keparahan/kategori/lapisan/status yang sudah ada + pencarian + waktu kejadian. Tidak mengubah data tersimpan. */
export function filterAuditEvents(db: DemoDb, f: AuditFilter, nowMs: number): SecurityEventRec[] {
  const keyword = f.search.trim().toLowerCase();

  return filterEvents(db, f.base).filter((e) => {
    if (!matchesTime(parseTime(e.timestamp), f.time, nowMs)) return false;
    if (!keyword) return true;

    const incident = incidentOf(db, e);

    return [e.eventId, e.incidentId, e.scenarioId, e.detectionSource, e.targetResource, e.operationType, e.actorReference, incident?.title ?? ""].join(" ").toLowerCase().includes(keyword);
  });
}

export type GroupBucket = { group: PriorityGroup; events: SecurityEventRec[] };

/** Kelompokkan hasil yang sudah disaring; kelompok kosong tidak dikembalikan. Urut waktu kejadian terbaru dahulu (tanpa waktu di akhir). */
export function groupAuditEvents(events: SecurityEventRec[]): GroupBucket[] {
  const buckets = new Map<PriorityGroup, SecurityEventRec[]>();

  for (const e of events) {
    const g = displayGroup(e);

    buckets.set(g, [...(buckets.get(g) ?? []), e]);
  }

  const byTime = (a: SecurityEventRec, b: SecurityEventRec) => {
    const ta = parseTime(a.timestamp);
    const tb = parseTime(b.timestamp);

    if (ta === null && tb === null) return a.eventId.localeCompare(b.eventId);
    if (ta === null) return 1;
    if (tb === null) return -1;

    return tb - ta || b.eventId.localeCompare(a.eventId);
  };

  return GROUP_ORDER.filter((g) => (buckets.get(g)?.length ?? 0) > 0).map((g) => ({ group: g, events: [...buckets.get(g)!].sort(byTime) }));
}

/** Terbuka secara bawaan: kelompok yang bawaannya terbuka dan berisi peristiwa; pilihan pengguna menimpa bawaan. */
export function isGroupOpen(group: PriorityGroup, count: number, override: Partial<Record<PriorityGroup, boolean>>): boolean {
  if (count === 0) return false;

  return override[group] ?? GROUP_META[group].defaultOpen;
}

/** Informasi waktu tambahan dari peristiwa dan insiden, hanya yang ada. Waktu kejadian dan terdeteksi dibedakan bila berbeda. */
export function timeDetails(e: SecurityEventRec, incident: SecurityIncidentRec | undefined): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [{ label: "Waktu kejadian", value: formatWib(e.timestamp) }];
  const occurred = parseTime(e.timestamp);
  const detected = parseTime(e.createdAt);

  if (e.createdAt && (detected === null || detected !== occurred)) rows.push({ label: "Waktu terdeteksi/dicatat", value: formatWib(e.createdAt) });
  if (e.acknowledgedAt) rows.push({ label: "Waktu diakui", value: formatWib(e.acknowledgedAt) });

  for (const [to, label] of [["investigating", "Waktu mulai diselidiki"], ["contained", "Waktu terkendali"]] as const) {
    const h = incident?.history.find((x) => x.to === to);

    if (h) rows.push({ label, value: formatWib(h.at) });
  }

  if (e.resolvedAt) rows.push({ label: "Waktu selesai", value: formatWib(e.resolvedAt) });

  return rows;
}
