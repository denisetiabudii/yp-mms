/** Selektor murni untuk Konsol Pemantauan Keamanan (Mode Demo). */

import { PLATFORM_CAPABILITIES, SCENARIOS } from "@/domain/security/catalog";
import type {
  CapabilityStatus,
  DetectionLayer,
  IncidentStatus,
  SecurityEventRec,
  SecurityIncidentRec,
  Severity,
  ThreatCategory,
} from "@/domain/security/types";
import { SEVERITY_RANK } from "@/domain/security/types";
import type { DemoDb } from "@/domain/types";

export const OPEN_STATUSES: IncidentStatus[] = ["new", "acknowledged", "investigating", "contained"];

export const incidentsOf = (db: DemoDb): SecurityIncidentRec[] => db.securityIncidents ?? [];
export const eventsOf = (db: DemoDb): SecurityEventRec[] => db.securityEvents ?? [];

export type IncidentFilter = {
  severity?: Severity | "";
  category?: ThreatCategory | "";
  layer?: DetectionLayer | "simulator" | "";
  status?: IncidentStatus | "";
  from?: string;
  to?: string;
};

export function filterEvents(db: DemoDb, f: IncidentFilter): SecurityEventRec[] {
  const incidents = new Map(incidentsOf(db).map((i) => [i.incidentId, i]));

  return eventsOf(db)
    .filter((e) => (!f.severity || e.severity === f.severity) && (!f.category || e.category === f.category) && (!f.layer || e.sourceLayer === f.layer))
    .filter((e) => !f.status || incidents.get(e.incidentId)?.status === f.status)
    .filter((e) => (!f.from || e.timestamp.slice(0, 10) >= f.from) && (!f.to || e.timestamp.slice(0, 10) <= f.to))
    .sort((a, b) => (a.timestamp === b.timestamp ? b.eventId.localeCompare(a.eventId) : b.timestamp.localeCompare(a.timestamp)));
}

export function filterIncidents(db: DemoDb, f: IncidentFilter): SecurityIncidentRec[] {
  const matchEvents = new Set(filterEvents(db, f).map((e) => e.incidentId));

  return incidentsOf(db)
    .filter((i) => matchEvents.has(i.incidentId) && (!f.status || i.status === f.status))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.incidentId.localeCompare(a.incidentId));
}

export type Overview = {
  total: number;
  open: number;
  critical: number;
  highRisk: SecurityIncidentRec[];
  investigating: SecurityIncidentRec[];
  unacknowledged: number;
  blindSpots: number;
  auditCompromised: number;
  loggingDegraded: number;
  suspectedCompromise: number;
};

export function overview(db: DemoDb): Overview {
  const all = incidentsOf(db);
  const open = all.filter((i) => OPEN_STATUSES.includes(i.status));

  return {
    total: all.length,
    open: open.length,
    critical: open.filter((i) => i.severity === "critical").length,
    highRisk: open.filter((i) => SEVERITY_RANK[i.severity] >= SEVERITY_RANK.high).sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]),
    investigating: all.filter((i) => i.status === "investigating"),
    unacknowledged: all.filter((i) => i.status === "new").length,
    blindSpots: all.filter((i) => i.outcome === "E").length,
    auditCompromised: all.filter((i) => i.outcome === "D").length,
    loggingDegraded: all.filter((i) => i.outcome === "B").length,
    suspectedCompromise: all.filter((i) => i.outcome === "F").length,
  };
}

/**
 * Kesehatan pencatatan dan pemantauan. Dua baris pertama adalah kemampuan PRODUKSI nyata (statis, terverifikasi); sisanya
 * dihitung dari insiden simulasi pada sesi ini.
 */
export function healthSummary(db: DemoDb) {
  const all = incidentsOf(db);

  return {
    production: PLATFORM_CAPABILITIES.filter((c) => ["db-audit-immutable", "app-security-log", "ind-monitoring", "ind-alerting", "ind-heartbeat"].includes(c.id)),
    simulated: {
      loggingFailed: all.filter((i) => i.normalAuditStatus === "failed").length,
      pipelineDown: all.filter((i) => i.independentLogStatus === "pipeline_down").length,
      blind: all.filter((i) => i.visibility === "blind" || i.outcome === "E").length,
      evidenceMissing: all.filter((i) => i.evidenceStatus === "missing").length,
      evidenceUnreliable: all.filter((i) => i.evidenceStatus === "unreliable").length,
    },
  };
}

const rank: Record<CapabilityStatus, number> = { supported: 4, partial: 3, unknown: 2, not_implemented: 1, not_supported: 0 };
const best = (a: CapabilityStatus, b: CapabilityStatus): CapabilityStatus => (rank[a] >= rank[b] ? a : b);

export type CoverageRow = {
  scenarioId: string;
  threat: string;
  application: CapabilityStatus;
  database: CapabilityStatus;
  independent: CapabilityStatus;
  evidence: CapabilityStatus;
  response: CapabilityStatus;
};

/**
 * Matriks cakupan. Nilai berasal dari KEMAMPUAN produksi di katalog, bukan dari hasil simulasi: menjalankan simulasi
 * tidak pernah mengubah sebuah sel menjadi "supported". Kolom bukti = kemampuan terbaik dari semua lapisan yang merekam.
 */
export function coverageMatrix(): CoverageRow[] {
  return SCENARIOS.map((s) => {
    const a = s.layers.application.detection;
    const d = s.layers.database.detection;
    const i = s.layers.infrastructure.detection;

    return {
      scenarioId: s.id,
      threat: s.title,
      application: a,
      database: d,
      independent: i,
      evidence: best(best(a, d), i === "supported" || i === "partial" ? i : "not_implemented"),
      response: s.responseCapability,
    };
  });
}

export function coverageSummary(rows: CoverageRow[]) {
  const count = (pick: (r: CoverageRow) => CapabilityStatus) => {
    const out: Record<CapabilityStatus, number> = { supported: 0, partial: 0, not_supported: 0, not_implemented: 0, unknown: 0 };

    rows.forEach((r) => {
      out[pick(r)] += 1;
    });

    return out;
  };

  return {
    application: count((r) => r.application),
    database: count((r) => r.database),
    independent: count((r) => r.independent),
    evidence: count((r) => r.evidence),
    response: count((r) => r.response),
  };
}

/** Garis waktu: peristiwa satu insiden, terurut naik menurut waktu simulasi lalu urutan tahap. */
export function incidentTimeline(db: DemoDb, incidentId: string): SecurityEventRec[] {
  return eventsOf(db)
    .filter((e) => e.incidentId === incidentId)
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp) || (a.stepIndex ?? 0) - (b.stepIndex ?? 0) || a.eventId.localeCompare(b.eventId));
}

export const CAPABILITY_LABEL: Record<CapabilityStatus, string> = {
  supported: "Didukung",
  partial: "Sebagian",
  not_supported: "Tidak didukung",
  not_implemented: "Belum diimplementasikan",
  unknown: "Tidak diketahui / perlu verifikasi",
};
