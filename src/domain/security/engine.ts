/**
 * Mesin evaluasi simulasi keamanan (murni, deterministik, tanpa I/O).
 *
 * Prinsip kejujuran:
 *  - Mode "reality": hanya kemampuan yang BENAR-BENAR ada pada produksi saat ini yang dapat mendeteksi atau memblokir.
 *  - Mode "hypothetical": kontrol yang belum ada (not_implemented/unknown) dianggap berfungsi, tetapi hasilnya selalu
 *    ditandai basis "simulated". Kemampuan "not_supported" (lapisan memang tidak dapat mengamati) TIDAK pernah dianggap ada.
 *  - "Titik buta" (E) tidak pernah ditampilkan sebagai pemblokiran yang sukses.
 *  - Pengetahuan simulator (groundTruth) dipisahkan dari apa yang dapat dilihat sistem nyata.
 */

import type {
  CapabilityStatus,
  DetectionConfidence,
  DetectionLayer,
  EvidenceStatus,
  EventOutcome,
  IndependentLogStatus,
  LayerResult,
  LayerResults,
  LayerSpec,
  NormalAuditStatus,
  OutcomeCode,
  ResponseItem,
  ResultBasis,
  ScenarioDef,
  SecurityEventRec,
  Severity,
  SimEnv,
  SourceLayer,
} from "@/domain/security/types";
import { SEVERITY_RANK } from "@/domain/security/types";

const LAYERS: DetectionLayer[] = ["application", "database", "infrastructure"];

const LAYER_NAME: Record<DetectionLayer, string> = { application: "Aplikasi", database: "Basis data", infrastructure: "Pemantauan independen" };

export const OUTCOME_LABEL: Record<OutcomeCode, string> = {
  A: "Terdeteksi dan diblokir",
  B: "Terdeteksi, pencatatan normal terdegradasi",
  C: "Kemungkinan kontrol dilewati",
  D: "Integritas audit terkompromi",
  E: "Titik buta pemantauan",
  F: "Dugaan kompromi berhasil",
  G: "Terdeteksi saja",
};

/** Prioritas hasil terburuk (kecil = lebih buruk). */
const OUTCOME_PRIORITY: OutcomeCode[] = ["D", "E", "F", "C", "B", "A", "G"];

export function worstOutcome(codes: OutcomeCode[]): OutcomeCode {
  return [...codes].sort((a, b) => OUTCOME_PRIORITY.indexOf(a) - OUTCOME_PRIORITY.indexOf(b))[0] ?? "G";
}

const isReal = (s: CapabilityStatus) => s === "supported" || s === "partial";
/** Hanya kemampuan yang belum ada/belum terbukti yang dapat dihipotesiskan. "not_supported" tidak pernah. */
const isHypothesizable = (s: CapabilityStatus) => s === "not_implemented" || s === "unknown";

type Effective = { works: boolean; basis: ResultBasis };

/** Apakah kemampuan berfungsi pada mode simulasi ini, dan atas dasar apa. */
function effective(status: CapabilityStatus, env: SimEnv): Effective {
  if (isReal(status)) return { works: true, basis: status === "supported" ? "implemented" : "partial" };
  if (env.mode === "hypothetical" && isHypothesizable(status)) return { works: true, basis: "simulated" };

  return { works: false, basis: "none" };
}

/** Redaksi: kata sandi, token mentah, dan rahasia tidak boleh masuk catatan atau konteks. */
const SECRET_PATTERNS: RegExp[] = [
  /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}/g,
  /\b(sb|sk|pk|ghp|gho|xox[abp])[-_][A-Za-z0-9_-]{16,}/g,
  /\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(password|passwd|kata\s*sandi|secret|token|api[_-]?key|apikey|service[_-]?role)\s*[:=]\s*\S+/gi,
];

export function redact(text: string): string {
  return SECRET_PATTERNS.reduce((acc, re) => acc.replace(re, "[DISEMBUNYIKAN]"), text);
}

const bump = (s: Severity): Severity => (s === "low" ? "medium" : s === "medium" ? "high" : "critical");

function adjustSeverity(base: Severity, outcome: OutcomeCode): Severity {
  if (outcome === "D" || outcome === "F") return "critical" === base ? base : bump(base);
  if (outcome === "E" && SEVERITY_RANK[base] < SEVERITY_RANK.high) return "high";

  return base;
}

function evaluateLayer(layer: DetectionLayer, spec: LayerSpec, env: SimEnv): LayerResult {
  const name = LAYER_NAME[layer];

  if (!spec.observe) {
    return { result: "unavailable", basis: "none", recorded: false, capability: "not_supported", note: `${name} tidak dapat mengamati kejadian ini. ${spec.limitation}` };
  }

  if (layer === "infrastructure") {
    if (env.mode === "reality" || !isReal(spec.detection) && !isHypothesizable(spec.detection)) {
      return { result: "unavailable", basis: "none", recorded: false, capability: spec.detection, note: "Pemantauan independen belum ada; tidak ada deteksi nyata. " + spec.limitation };
    }

    if (env.independent === "down") {
      return { result: "unavailable", basis: "none", recorded: false, capability: spec.detection, note: "Pipeline pemantauan independen sedang mati: tidak ada peristiwa yang direkam. Ini TITIK BUTA." };
    }
  }

  // Kontrol pencegahan: dapat gagal atau dilewati.
  const controlOk = layer === "application" ? env.appControl === "effective" : layer === "database" ? env.dbControl === "effective" : true;
  const prev = spec.blocks ? effective(spec.prevention, env) : { works: false, basis: "none" as ResultBasis };
  const det = effective(spec.detection, env);
  const blocked = spec.blocks && controlOk && prev.works;
  const recorded = det.works;

  const compromised = layer === "application" ? env.appControl === "bypassed" : layer === "database" ? env.dbControl === "failed" : false;
  const compromisedNote = compromised ? (layer === "application" ? " Kontrol aplikasi dilewati dalam skenario ini." : " Kontrol basis data gagal dalam skenario ini.") : "";

  let result: LayerResult["result"];
  let basis: ResultBasis;

  if (blocked) {
    result = "blocked";
    // Dasar mengikuti apa yang benar-benar tercatat: pemblokiran nyata yang tidak direkam tetap bernilai nyata,
    // tetapi peristiwa yang direkam hanya hipotetis bila deteksinya hipotetis.
    basis = recorded ? det.basis : prev.basis;
  } else if (recorded) {
    result = "detected";
    basis = det.basis;
  } else {
    result = "not_detected";
    basis = "none";
  }

  const parts: string[] = [];

  if (blocked) parts.push(`Diblokir oleh kontrol (${spec.signal}).`);
  else if (spec.blocks && !controlOk) parts.push(`Kontrol pencegahan tidak efektif.`);
  else if (spec.blocks && !prev.works) parts.push(`Kontrol pencegahan belum ada (${spec.prevention}).`);

  if (recorded) parts.push(`Meninggalkan peristiwa: ${spec.signal}.`);
  else parts.push(`Tidak meninggalkan peristiwa keamanan (deteksi: ${spec.detection}).`);

  if (basis === "simulated") parts.push("Hasil HIPOTESIS: kemampuan ini belum ada di produksi.");

  return { result, basis, recorded, capability: spec.detection, note: parts.join(" ") + compromisedNote + " Batasan: " + spec.limitation };
}

export type Evaluation = {
  outcome: OutcomeCode;
  severity: Severity;
  layerResults: LayerResults;
  normalAuditStatus: NormalAuditStatus;
  independentLogStatus: IndependentLogStatus;
  evidenceStatus: EvidenceStatus;
  confidence: DetectionConfidence;
  visibility: "full" | "partial" | "blind";
  groundTruth: { mayHaveSucceeded: boolean; note: string };
  potentiallyAffected: string[];
  availableEvidence: string[];
  missingEvidence: string[];
  containment: string[];
  escalationAdvice: "dba" | "it_security" | "both" | null;
  recommendedResponse: ResponseItem[];
};

export function evaluateScenario(def: ScenarioDef, env: SimEnv): Evaluation {
  const layerResults = {} as LayerResults;

  for (const l of LAYERS) layerResults[l] = evaluateLayer(l, def.layers[l], env);

  const results = LAYERS.map((l) => layerResults[l]);
  const anyBlocked = results.some((r) => r.result === "blocked");
  const recordedLayers = LAYERS.filter((l) => layerResults[l].recorded);
  const anyRecorded = recordedLayers.length > 0;
  const infraRecorded = layerResults.infrastructure.recorded;

  const dbHolds = layerResults.database.result === "blocked";
  const tamperSucceeded = def.kind === "audit_tamper" && !dbHolds;
  const mayHaveSucceeded = def.kind === "audit_tamper" ? tamperSucceeded : def.mayBreach && !anyBlocked;
  const appBypassed = env.appControl === "bypassed" && def.layers.application.blocks;

  let outcome: OutcomeCode;

  if (tamperSucceeded) outcome = "D";
  else if (!anyRecorded) outcome = "E";
  else if (mayHaveSucceeded) outcome = "F";
  else if (appBypassed) outcome = "C";
  else if (env.auditLog === "failed") outcome = "B";
  else if (anyBlocked) outcome = "A";
  else outcome = "G";

  // Pada E, bila hanya aplikasi/db memblokir tanpa merekam, tidak ada yang dapat diselidiki: bukan "diblokir" yang sukses.
  const normalAuditStatus: NormalAuditStatus = !def.businessAudit
    ? "not_applicable"
    : env.auditLog === "failed"
      ? "failed"
      : tamperSucceeded
        ? "suspect"
        : "recorded";

  const independentLogStatus: IndependentLogStatus =
    env.mode === "reality" ? "not_implemented" : env.independent === "down" ? "pipeline_down" : infraRecorded ? "recorded" : "not_recorded";

  const evidenceStatus: EvidenceStatus = !anyRecorded ? "missing" : tamperSucceeded ? "unreliable" : infraRecorded && normalAuditStatus !== "failed" ? "preserved" : "partial";

  const score = LAYERS.reduce((n, l) => (layerResults[l].recorded ? n + (layerResults[l].basis === "simulated" ? 1 : 2) : n), 0);
  const confidence: DetectionConfidence = score >= 4 ? "high" : score >= 2 ? "medium" : score === 1 ? "low" : "none";
  const visibility: Evaluation["visibility"] = !anyRecorded ? "blind" : recordedLayers.length >= 2 && infraRecorded ? "full" : "partial";

  const severity = adjustSeverity(def.severity, outcome);

  const groundTruth = {
    mayHaveSucceeded,
    note: mayHaveSucceeded
      ? "Pengetahuan simulator: serangan ini dapat berhasil karena tidak ada kontrol yang memblokirnya. Sistem nyata TIDAK mengetahui hal ini."
      : anyBlocked
        ? "Pengetahuan simulator: serangan diblokir oleh setidaknya satu kontrol."
        : "Pengetahuan simulator: tidak ada indikasi serangan berhasil pada skenario ini.",
  };

  const available: string[] = [];
  const missing: string[] = [];

  for (const l of LAYERS) {
    const r = layerResults[l];
    const label = LAYER_NAME[l];

    if (r.recorded) available.push(`${label}: ${def.layers[l].signal}${r.basis === "simulated" ? " (HIPOTESIS)" : ""}`);
    else if (def.layers[l].observe) missing.push(`${label}: ${def.layers[l].signal} (tidak tersedia: ${r.capability})`);
  }

  if (normalAuditStatus === "failed") missing.push("Audit log bisnis: penulisan gagal");
  if (normalAuditStatus === "suspect") missing.push("Audit log bisnis: keutuhan diragukan");
  if (independentLogStatus === "not_implemented") missing.push("Salinan log independen: belum ada di produksi");
  if (independentLogStatus === "pipeline_down") missing.push("Salinan log independen: pipeline mati");

  const affected = [def.resource];
  if (def.mayBreach && mayHaveSucceeded) affected.push("Cakupan sebenarnya tidak dapat dipastikan dari bukti yang ada");

  const containment: string[] = [];
  if (outcome === "A") containment.push("Kontrol yang ada sudah menahan kejadian; pantau pengulangan.");
  if (outcome === "F" || outcome === "D" || outcome === "C") containment.push("Batasi sementara akun/sesi terkait (tindakan manual; Mode Demo tidak dapat melakukannya).");
  if (outcome === "D" || outcome === "E") containment.push("Amankan salinan log sebelum ada perubahan lain.");

  const escalationAdvice: Evaluation["escalationAdvice"] =
    outcome === "D" || outcome === "F" ? "both" : outcome === "E" ? "it_security" : outcome === "C" || outcome === "B" ? "dba" : null;

  return {
    outcome,
    severity,
    layerResults,
    normalAuditStatus,
    independentLogStatus,
    evidenceStatus,
    confidence,
    visibility,
    groundTruth,
    potentiallyAffected: affected,
    availableEvidence: available,
    missingEvidence: missing,
    containment,
    escalationAdvice,
    recommendedResponse: def.response,
  };
}

/* ------------------------------ Peristiwa ------------------------------ */

const OUTCOME_EVENT: Record<OutcomeCode, EventOutcome> = {
  A: "blocked",
  B: "detected",
  C: "detected",
  D: "integrity_suspect",
  E: "visibility_gap",
  F: "possible_compromise",
  G: "detected",
};

export type EventIds = { next: () => string; incidentId: string; correlationId: string };

/**
 * Bangun peristiwa keamanan dari hasil evaluasi: satu per lapisan yang merekam, ditambah satu peristiwa "simulator"
 * bila tidak ada lapisan yang merekam (titik buta). Waktu `at` diberikan pemanggil (jam simulasi).
 */
export function buildEvents(def: ScenarioDef, env: SimEnv, ev: Evaluation, ids: EventIds, at: string, stepIndex: number | null): SecurityEventRec[] {
  const base = (sourceLayer: SourceLayer, basis: ResultBasis, source: string, signal: string, outcome: EventOutcome, confidence: DetectionConfidence): SecurityEventRec => ({
    eventId: ids.next(),
    incidentId: ids.incidentId,
    timestamp: at,
    severity: ev.severity,
    category: def.category,
    sourceLayer,
    detectionSource: source,
    actorReference: def.attacker.reference,
    affectedUser: def.attacker.kind === "internal" ? "Akun demo (fiktif)" : null,
    affectedRole: null,
    targetResource: def.resource,
    operationType: def.operation,
    outcome,
    detectionConfidence: confidence,
    evidenceStatus: ev.evidenceStatus,
    normalAuditStatus: ev.normalAuditStatus,
    independentLogStatus: ev.independentLogStatus,
    investigationStatus: "new",
    correlationId: ids.correlationId,
    technicalContext: {
      mode: env.mode,
      scenario: def.id,
      komponen: def.component,
      sinyal: redact(signal),
      appControl: env.appControl,
      dbControl: env.dbControl,
      auditLog: env.auditLog,
      independent: env.independent,
    },
    recommendedResponse: ev.recommendedResponse[0]?.text ?? "Tinjau secara manual",
    createdAt: at,
    acknowledgedAt: null,
    resolvedAt: null,
    simulated: true,
    scenarioId: def.id,
    stepIndex,
    basis,
  });

  const events: SecurityEventRec[] = [];

  for (const l of LAYERS) {
    const r = ev.layerResults[l];

    if (!r.recorded) continue;

    const outcome: EventOutcome = r.result === "blocked" && (ev.outcome === "A" || ev.outcome === "B" || ev.outcome === "C" || ev.outcome === "G") ? "blocked" : OUTCOME_EVENT[ev.outcome];

    events.push(base(l, r.basis, `${LAYER_NAME[l]}: ${def.layers[l].signal}`, def.layers[l].signal, outcome, ev.confidence));
  }

  if (events.length === 0) {
    events.push(base("simulator", "none", "Simulator (pengetahuan di luar sistem; tidak ada lapisan yang merekam)", "tidak ada sinyal", "visibility_gap", "none"));
  }

  return events;
}

export const CAMPAIGN_CORRELATION_PREFIX = "COR";
