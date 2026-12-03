/**
 * Perintah simulasi keamanan (Mode Demo). Hanya Super Admin. TIDAK PERNAH menulis ke audit bisnis (`db.audit`) dan
 * tidak menyentuh data bisnis: hanya `securityEvents` dan `securityIncidents`.
 */

import { begin, clockIso, fail, forbidden, nextId, notFound, ok } from "@/domain/core";
import { isAdmin } from "@/domain/policy";
import { CAMPAIGN_ID, CAMPAIGN_STEPS, CAMPAIGN_TITLE, SCENARIO_BY_ID } from "@/domain/security/catalog";
import { buildEvents, evaluateScenario, redact, worstOutcome } from "@/domain/security/engine";
import type {
  CampaignStepResult,
  IncidentStatus,
  OutcomeCode,
  ResponseItem,
  SecurityEventRec,
  SecurityIncidentRec,
  SimEnv,
} from "@/domain/security/types";
import { SEVERITY_RANK } from "@/domain/security/types";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

const MAX_NOTE = 1000;

/** Transisi status yang diizinkan. Acknowledged BUKAN mitigasi: tidak otomatis menuju Contained/Resolved. */
export const INCIDENT_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  new: ["acknowledged", "investigating", "false_positive"],
  acknowledged: ["investigating", "contained", "resolved", "false_positive"],
  investigating: ["contained", "resolved", "false_positive"],
  contained: ["investigating", "resolved"],
  resolved: ["investigating"],
  false_positive: ["investigating"],
};

export const STATUS_LABEL: Record<IncidentStatus, string> = {
  new: "Baru",
  acknowledged: "Diakui",
  investigating: "Diselidiki",
  contained: "Terkendali",
  resolved: "Selesai",
  false_positive: "Positif palsu",
};

const guard = (db: DemoDb, actor: Actor) => (isAdmin(db, actor) ? null : forbidden());

function ensure(db: DemoDb) {
  db.securityEvents ??= [];
  db.securityIncidents ??= [];
}

export function runScenario(db: DemoDb, actor: Actor, input: { scenarioId: string; env?: SimEnv }): CommandResult<{ incidentId: string }> {
  const denied = guard(db, actor);
  if (denied) return denied;

  const def = SCENARIO_BY_ID[input.scenarioId];
  if (!def) return notFound("Skenario");

  const env = input.env ?? def.showcase;
  const work = begin(db);

  ensure(work.db);

  const evaluation = evaluateScenario(def, env);
  const incidentId = nextId(work.db, "INC");
  const correlationId = `COR-${incidentId.slice(4)}`;
  const events = buildEvents(def, env, evaluation, { next: () => nextId(work.db, "SEV"), incidentId, correlationId }, work.now, null);

  work.db.securityEvents!.push(...events);
  work.db.securityIncidents!.push({
    incidentId,
    correlationId,
    createdAt: work.now,
    kind: "single",
    scenarioIds: [def.id],
    title: def.title,
    category: def.category,
    severity: evaluation.severity,
    outcome: evaluation.outcome,
    env,
    layerResults: evaluation.layerResults,
    steps: [],
    status: "new",
    history: [{ at: work.now, from: null, to: "new", byId: actor.id }],
    notes: [],
    escalations: [],
    acknowledgedAt: null,
    resolvedAt: null,
    normalAuditStatus: evaluation.normalAuditStatus,
    independentLogStatus: evaluation.independentLogStatus,
    evidenceStatus: evaluation.evidenceStatus,
    confidence: evaluation.confidence,
    visibility: evaluation.visibility,
    groundTruth: evaluation.groundTruth,
    potentiallyAffected: evaluation.potentiallyAffected,
    availableEvidence: evaluation.availableEvidence,
    missingEvidence: evaluation.missingEvidence,
    containment: evaluation.containment,
    recommendedResponse: evaluation.recommendedResponse,
    escalationAdvice: evaluation.escalationAdvice,
    simulated: true,
  });

  return ok(work.db, { incidentId });
}

export function runCampaign(db: DemoDb, actor: Actor): CommandResult<{ incidentId: string }> {
  const denied = guard(db, actor);
  if (denied) return denied;

  const work = begin(db);

  ensure(work.db);

  const incidentId = nextId(work.db, "INC");
  const correlationId = `COR-${incidentId.slice(4)}`;
  const steps: CampaignStepResult[] = [];
  const codes: OutcomeCode[] = [];
  let maxSeverity: SecurityIncidentRec["severity"] = "low";
  const available: string[] = [];
  const missing: string[] = [];
  const affected: string[] = [];
  let anyD = false;
  let anyE = false;
  let anyF = false;

  CAMPAIGN_STEPS.forEach((step, index) => {
    // Setiap tahap memajukan jam simulasi satu menit sehingga urutan waktu tegas dan terurut.
    const at = index === 0 ? work.now : ((work.db.counters.clock = (work.db.counters.clock ?? 0) + 1), clockIso(work.db));

    if (step.kind === "response") {
      const ev: SecurityEventRec = {
        eventId: nextId(work.db, "SEV"),
        incidentId,
        timestamp: at,
        severity: maxSeverity,
        category: "audit_integrity",
        sourceLayer: "simulator",
        detectionSource: "Simulator: tahap respons insiden (peninjauan manual)",
        actorReference: "Super Admin (Mode Demo)",
        affectedUser: null,
        affectedRole: null,
        targetResource: "Proses respons insiden",
        operationType: "incident.response_started",
        outcome: "response",
        detectionConfidence: "none",
        evidenceStatus: missing.length > 0 ? "partial" : "preserved",
        normalAuditStatus: "not_applicable",
        independentLogStatus: "not_implemented",
        investigationStatus: "new",
        correlationId,
        technicalContext: { catatan: "Mode Demo tidak dapat menjalankan penahanan nyata", tahap: step.label },
        recommendedResponse: "Eskalasi ke DBA/IT-Security; amankan bukti; tinjau semua tahap",
        createdAt: at,
        acknowledgedAt: null,
        resolvedAt: null,
        simulated: true,
        scenarioId: CAMPAIGN_ID,
        stepIndex: index,
        basis: "none",
      };

      work.db.securityEvents!.push(ev);
      steps.push({ stepIndex: index, scenarioId: null, label: step.label, env: null, outcome: null, layerResults: null, eventIds: [ev.eventId] });

      return;
    }

    const def = SCENARIO_BY_ID[step.scenarioId]!;
    const evaluation = evaluateScenario(def, step.env);
    const events = buildEvents(def, step.env, evaluation, { next: () => nextId(work.db, "SEV"), incidentId, correlationId }, at, index);

    work.db.securityEvents!.push(...events);
    codes.push(evaluation.outcome);
    if (SEVERITY_RANK[evaluation.severity] > SEVERITY_RANK[maxSeverity]) maxSeverity = evaluation.severity;
    anyD ||= evaluation.outcome === "D";
    anyE ||= evaluation.outcome === "E";
    anyF ||= evaluation.outcome === "F";
    available.push(...evaluation.availableEvidence.map((x) => `[${index + 1}] ${x}`));
    missing.push(...evaluation.missingEvidence.map((x) => `[${index + 1}] ${x}`));
    affected.push(...evaluation.potentiallyAffected.map((x) => `[${index + 1}] ${x}`));
    steps.push({ stepIndex: index, scenarioId: def.id, label: step.label, env: step.env, outcome: evaluation.outcome, layerResults: evaluation.layerResults, eventIds: events.map((e) => e.eventId) });
  });

  const outcome = worstOutcome(codes);
  const lastEnv = null;
  const response: ResponseItem[] = [
    { type: "admin_action", text: "Bekukan akun dan sesi yang terlibat; kumpulkan bukti dari semua lapisan" },
    { type: "dba_security_required", text: "Eskalasi ke DBA dan IT-Security; tinjau integritas audit_logs terhadap cadangan" },
    { type: "dba_security_required", text: "Bangun garis waktu independen; jangan menyimpulkan pelaku dari bukti yang tidak lengkap" },
  ];

  work.db.securityIncidents!.push({
    incidentId,
    correlationId,
    createdAt: work.now,
    kind: "campaign",
    scenarioIds: [CAMPAIGN_ID, ...steps.flatMap((s) => (s.scenarioId ? [s.scenarioId] : []))],
    title: CAMPAIGN_TITLE,
    category: "authentication",
    severity: anyD || anyF ? "critical" : maxSeverity,
    outcome,
    env: lastEnv,
    layerResults: null,
    steps,
    status: "new",
    history: [{ at: work.now, from: null, to: "new", byId: actor.id }],
    notes: [],
    escalations: [],
    acknowledgedAt: null,
    resolvedAt: null,
    normalAuditStatus: anyD ? "suspect" : "not_applicable",
    independentLogStatus: "not_implemented",
    evidenceStatus: anyD ? "unreliable" : anyE ? "partial" : "partial",
    confidence: anyE ? "low" : "medium",
    visibility: anyE ? "partial" : "full",
    groundTruth: { mayHaveSucceeded: anyD || anyF, note: "Pengetahuan simulator: sebagian tahap dapat berhasil; sistem nyata tidak mengetahui cakupan penuhnya. Atribusi pelaku TIDAK dapat disimpulkan." },
    potentiallyAffected: affected,
    availableEvidence: available,
    missingEvidence: missing,
    containment: ["Mode Demo tidak dapat menjalankan penahanan nyata. Pembekuan akun/sesi dan pengamanan bukti harus dilakukan manual."],
    recommendedResponse: response,
    escalationAdvice: "both",
    simulated: true,
  });

  return ok(work.db, { incidentId });
}

function findIncident(db: DemoDb, id: string) {
  return db.securityIncidents?.find((i) => i.incidentId === id);
}

export function transitionIncident(db: DemoDb, actor: Actor, input: { incidentId: string; to: IncidentStatus }): CommandResult<void> {
  const denied = guard(db, actor);
  if (denied) return denied;
  if (!findIncident(db, input.incidentId)) return notFound("Insiden");

  const current = findIncident(db, input.incidentId)!;

  if (!INCIDENT_TRANSITIONS[current.status].includes(input.to)) {
    return fail("invalid_transition", `Status ${STATUS_LABEL[current.status]} tidak dapat langsung menjadi ${STATUS_LABEL[input.to]}.`);
  }

  const work = begin(db);
  const inc = findIncident(work.db, input.incidentId)!;

  inc.history.push({ at: work.now, from: inc.status, to: input.to, byId: actor.id });
  inc.status = input.to;
  if (input.to === "acknowledged" && !inc.acknowledgedAt) inc.acknowledgedAt = work.now;
  if (input.to === "resolved" || input.to === "false_positive") inc.resolvedAt = work.now;
  else if (input.to === "investigating") inc.resolvedAt = null;

  for (const e of work.db.securityEvents ?? []) {
    if (e.incidentId !== inc.incidentId) continue;
    e.investigationStatus = inc.status;
    if (input.to === "acknowledged" && !e.acknowledgedAt) e.acknowledgedAt = work.now;
    e.resolvedAt = inc.resolvedAt;
  }

  return ok(work.db, undefined);
}

export function addIncidentNote(db: DemoDb, actor: Actor, input: { incidentId: string; text: string }): CommandResult<void> {
  const denied = guard(db, actor);
  if (denied) return denied;
  if (!findIncident(db, input.incidentId)) return notFound("Insiden");

  const text = redact(input.text.trim());

  if (!text) return fail("validation", "Catatan wajib diisi.", "text");
  if (text.length > MAX_NOTE) return fail("validation", `Catatan maksimal ${MAX_NOTE} karakter.`, "text");

  const work = begin(db);
  const inc = findIncident(work.db, input.incidentId)!;

  inc.notes.push({ id: nextId(work.db, "NOTE"), at: work.now, byId: actor.id, text });

  return ok(work.db, undefined);
}

export function escalateIncident(db: DemoDb, actor: Actor, input: { incidentId: string; target: "dba" | "it_security"; note?: string }): CommandResult<void> {
  const denied = guard(db, actor);
  if (denied) return denied;
  if (!findIncident(db, input.incidentId)) return notFound("Insiden");

  const work = begin(db);
  const inc = findIncident(work.db, input.incidentId)!;

  inc.escalations.push({
    id: nextId(work.db, "ESC"),
    at: work.now,
    byId: actor.id,
    target: input.target,
    note: redact((input.note ?? "").trim().slice(0, MAX_NOTE)) || "Eskalasi dicatat di Mode Demo. Tidak ada pesan yang dikirim.",
  });

  return ok(work.db, undefined);
}

/** Hapus semua data simulasi keamanan. Tidak menyentuh data bisnis maupun audit bisnis. */
export function clearSecuritySimulation(db: DemoDb, actor: Actor): CommandResult<void> {
  const denied = guard(db, actor);
  if (denied) return denied;

  const work = begin(db);

  work.db.securityEvents = [];
  work.db.securityIncidents = [];

  return ok(work.db, undefined);
}
