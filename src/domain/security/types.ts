/**
 * Model Simulasi Serangan dan Konsol Pemantauan Keamanan (Mode Demo).
 *
 * PENTING: ini SIMULASI lokal pada data demo. Bukan alat uji penetrasi, bukan pemantauan infrastruktur nyata, dan tidak
 * membuktikan bahwa YP-MMS mampu mendeteksi serangan apa pun. Tujuannya membuat deteksi, pengumpulan bukti, kegagalan
 * pencatatan, titik buta pemantauan, dan respons insiden terlihat dan dapat diuji SEBELUM produksi.
 *
 * Peristiwa keamanan SENGAJA terpisah dari audit log bisnis (`DemoDb.audit`). Perintah keamanan tidak pernah menulis ke
 * audit bisnis, dan sebaliknya.
 *
 * Kerangka rujukan: OWASP Top 10:2025, MITRE ATT&CK Enterprise, dan panduan pemantauan serta respons insiden CISA
 * (rujukan konseptual; pemetaan di katalog perlu diverifikasi terhadap versi resmi yang dipakai).
 */

export type Iso = string;

export type Severity = "critical" | "high" | "medium" | "low";

export type ThreatCategory = "authentication" | "authorization" | "database" | "audit_integrity" | "data_protection";

/**
 * Lapisan yang mengamati kejadian. "simulator" = pengetahuan simulator (ground truth) yang TIDAK akan tersedia di sistem
 * nyata; dipakai hanya untuk menampilkan titik buta secara eksplisit.
 */
export type SourceLayer = "application" | "database" | "infrastructure" | "simulator";

/** Lapisan deteksi nyata (tanpa simulator). */
export type DetectionLayer = "application" | "database" | "infrastructure";

/** Status kemampuan pada sistem PRODUKSI saat ini (bukan hasil simulasi). */
export type CapabilityStatus = "supported" | "partial" | "not_supported" | "not_implemented" | "unknown";

/**
 * Hasil simulasi per skenario (A-F sesuai permintaan; G = terdeteksi saja, tanpa pemblokiran dan tanpa potensi kompromi).
 *  A terdeteksi dan diblokir · B terdeteksi tetapi pencatatan normal gagal · C kontrol aplikasi dilewati tetapi lapisan lain
 *  melihat · D integritas audit terkompromi · E titik buta pemantauan · F dugaan kompromi berhasil · G terdeteksi saja.
 */
export type OutcomeCode = "A" | "B" | "C" | "D" | "E" | "F" | "G";

export type LayerResultKind = "blocked" | "detected" | "not_detected" | "unavailable" | "not_reached";

/** Dasar hasil: kemampuan nyata (implemented/partial), hipotesis (simulated), atau tidak ada kemampuan (none). */
export type ResultBasis = "implemented" | "partial" | "simulated" | "none";

export type IncidentStatus = "new" | "acknowledged" | "investigating" | "contained" | "resolved" | "false_positive";

export type EvidenceStatus = "preserved" | "partial" | "missing" | "unreliable";
export type NormalAuditStatus = "recorded" | "not_applicable" | "failed" | "suspect";
export type IndependentLogStatus = "recorded" | "not_recorded" | "pipeline_down" | "not_implemented";
export type DetectionConfidence = "high" | "medium" | "low" | "none";

export type EventOutcome = "blocked" | "detected" | "visibility_gap" | "integrity_suspect" | "possible_compromise" | "response";

/** Kondisi lingkungan simulasi. "reality" = hanya kemampuan yang ada sekarang; "hypothetical" = kontrol yang direncanakan dianggap ada. */
export type SimEnv = {
  mode: "reality" | "hypothetical";
  appControl: "effective" | "bypassed";
  dbControl: "effective" | "failed";
  auditLog: "available" | "failed";
  /** Hanya berarti pada mode hypothetical; pada reality pemantauan independen belum ada. */
  independent: "available" | "down";
};

export type LayerSpec = {
  /** Apakah lapisan ini secara teknis DAPAT mengamati kejadian ini (jika kemampuannya dibangun). */
  observe: boolean;
  /** Apakah lapisan ini memiliki kontrol pencegahan yang memblokir kejadian ini. */
  blocks: boolean;
  /** Status kontrol pencegahan pada produksi saat ini. */
  prevention: CapabilityStatus;
  /** Status kemampuan MENDETEKSI dan MENCATAT kejadian sebagai peristiwa keamanan pada produksi saat ini. */
  detection: CapabilityStatus;
  /** Sinyal yang dicatat lapisan ini. */
  signal: string;
  /** Batasan nyata lapisan ini untuk kejadian ini. */
  limitation: string;
};

export type ResponseType = "automated" | "admin_action" | "dba_security_required";

export type ResponseItem = {
  type: ResponseType;
  text: string;
  /** Hanya untuk "automated": apakah kontrol ini BENAR-BENAR ada di produksi saat ini (bukan sekadar rencana). */
  existsToday?: boolean;
};

export type ScenarioDef = {
  id: string;
  group: "A" | "B" | "C" | "D" | "E";
  category: ThreatCategory;
  title: string;
  owasp: string[];
  mitre: string[];
  severity: Severity;
  attacker: { reference: string; kind: "eksternal" | "internal" | "otomasi" };
  component: string;
  resource: string;
  operation: string;
  description: string;
  detectionMethod: string;
  expectedDefense: string;
  layers: Record<DetectionLayer, LayerSpec>;
  /** Bila tidak ada yang memblokir, apakah data/akses dapat terkompromi? */
  mayBreach: boolean;
  /** Skenario yang menyerang integritas audit atau pipeline pencatatan itu sendiri. */
  kind?: "audit_tamper" | "pipeline" | "config";
  /** Apakah kejadian normalnya ikut tercatat di audit log bisnis. */
  businessAudit: boolean;
  /** Kemampuan RESPONS (pencegahan otomatis, peringatan, runbook) pada produksi saat ini. */
  responseCapability: CapabilityStatus;
  response: ResponseItem[];
  limitations: string;
  /** Kondisi bawaan saat tombol "Jalankan" ditekan: dipilih untuk memperlihatkan hasil yang paling instruktif. */
  showcase: SimEnv;
};

export type LayerResult = {
  result: LayerResultKind;
  basis: ResultBasis;
  /** Apakah lapisan ini meninggalkan peristiwa keamanan yang dapat diselidiki. */
  recorded: boolean;
  capability: CapabilityStatus;
  note: string;
};

export type LayerResults = Record<DetectionLayer, LayerResult>;

export type SecurityEventRec = {
  eventId: string;
  incidentId: string;
  timestamp: Iso;
  severity: Severity;
  category: ThreatCategory;
  sourceLayer: SourceLayer;
  detectionSource: string;
  /** Rujukan aktor yang disamarkan (mis. alamat dokumentasi TEST-NET, bukan alamat nyata). Tidak berisi kredensial. */
  actorReference: string;
  affectedUser: string | null;
  affectedRole: string | null;
  targetResource: string;
  operationType: string;
  outcome: EventOutcome;
  detectionConfidence: DetectionConfidence;
  evidenceStatus: EvidenceStatus;
  normalAuditStatus: NormalAuditStatus;
  independentLogStatus: IndependentLogStatus;
  investigationStatus: IncidentStatus;
  correlationId: string;
  /** Metadata aman (tanpa kata sandi, token mentah, atau rahasia). Sudah melalui redaksi. */
  technicalContext: Record<string, string | number | boolean>;
  recommendedResponse: string;
  createdAt: Iso;
  acknowledgedAt: Iso | null;
  resolvedAt: Iso | null;
  /** Selalu true: setiap peristiwa pada data demo adalah SIMULASI. */
  simulated: true;
  scenarioId: string;
  stepIndex: number | null;
  /** Dasar hasil lapisan ini (nyata, parsial, atau hanya simulasi). */
  basis: ResultBasis;
};

export type IncidentNote = { id: string; at: Iso; byId: string; text: string };
export type IncidentEscalation = { id: string; at: Iso; byId: string; target: "dba" | "it_security"; note: string };
export type IncidentTransition = { at: Iso; from: IncidentStatus | null; to: IncidentStatus; byId: string };

export type CampaignStepResult = {
  stepIndex: number;
  scenarioId: string | null;
  label: string;
  env: SimEnv | null;
  outcome: OutcomeCode | null;
  layerResults: LayerResults | null;
  eventIds: string[];
};

export type SecurityIncidentRec = {
  incidentId: string;
  correlationId: string;
  createdAt: Iso;
  kind: "single" | "campaign";
  scenarioIds: string[];
  title: string;
  category: ThreatCategory;
  severity: Severity;
  outcome: OutcomeCode;
  env: SimEnv | null;
  /** Hasil per lapisan (skenario tunggal). Pada kampanye, lihat `steps`. */
  layerResults: LayerResults | null;
  steps: CampaignStepResult[];
  status: IncidentStatus;
  history: IncidentTransition[];
  notes: IncidentNote[];
  escalations: IncidentEscalation[];
  acknowledgedAt: Iso | null;
  resolvedAt: Iso | null;
  normalAuditStatus: NormalAuditStatus;
  independentLogStatus: IndependentLogStatus;
  evidenceStatus: EvidenceStatus;
  confidence: DetectionConfidence;
  visibility: "full" | "partial" | "blind";
  /** Pengetahuan simulator: hanya ada pada simulasi, tidak tersedia pada sistem nyata. */
  groundTruth: { mayHaveSucceeded: boolean; note: string };
  potentiallyAffected: string[];
  availableEvidence: string[];
  missingEvidence: string[];
  containment: string[];
  recommendedResponse: ResponseItem[];
  escalationAdvice: "dba" | "it_security" | "both" | null;
  simulated: true;
};

export const SEVERITY_RANK: Record<Severity, number> = { low: 1, medium: 2, high: 3, critical: 4 };
