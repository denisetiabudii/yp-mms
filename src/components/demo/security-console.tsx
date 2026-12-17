"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";

import { clockIso } from "@/domain/core";
import { DemoAdminOnly } from "@/components/demo/admin-guard";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { useDemoDb } from "@/components/demo/use-demo";
import {
  CAMPAIGN_STEPS,
  ENV_PRESETS,
  GROUP_LABELS,
  LAYER_LABELS,
  PLATFORM_CAPABILITIES,
  SCENARIOS,
  SCENARIO_BY_ID,
} from "@/domain/security/catalog";
import { addIncidentNote, clearSecuritySimulation, escalateIncident, INCIDENT_TRANSITIONS, runCampaign, runScenario, STATUS_LABEL, transitionIncident } from "@/domain/security/commands";
import { emptyAuditFilter, filterAuditEvents, formatWib, GROUP_META, groupAuditEvents, incidentOf, isGroupOpen, parseTime, TIME_FILTER_LABEL, timeDetails, urgencyOf, validateRange, type AuditFilter, type GroupBucket, type PriorityGroup, type TimeFilter } from "@/domain/security/audit-view";
import { OUTCOME_LABEL } from "@/domain/security/engine";
import {
  CAPABILITY_LABEL,
  coverageMatrix,
  coverageSummary,
  filterEvents,
  filterIncidents,
  healthSummary,
  incidentTimeline,
  incidentsOf,
  overview,
  type IncidentFilter,
} from "@/domain/security/selectors";
import type { CapabilityStatus, IncidentStatus, LayerResult, SecurityEventRec, SecurityIncidentRec, SimEnv } from "@/domain/security/types";

const field = "h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700";
const btn = "inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const btnPrimary = "inline-flex h-9 items-center rounded-lg bg-rose-600 px-3 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50";

const SEV_STYLE: Record<string, string> = {
  critical: "bg-rose-100 text-rose-800",
  high: "bg-orange-100 text-orange-800",
  medium: "bg-amber-100 text-amber-800",
  low: "bg-slate-100 text-slate-700",
};
const SEV_LABEL: Record<string, string> = { critical: "Kritis", high: "Tinggi", medium: "Sedang", low: "Rendah" };
const CAT_LABEL: Record<string, string> = { authentication: "Autentikasi", authorization: "Otorisasi", database: "Basis data / aplikasi", audit_integrity: "Integritas audit", data_protection: "Perlindungan data" };
const CAP_STYLE: Record<CapabilityStatus, string> = {
  supported: "bg-emerald-100 text-emerald-800",
  partial: "bg-amber-100 text-amber-800",
  not_supported: "bg-slate-200 text-slate-700",
  not_implemented: "bg-rose-100 text-rose-800",
  unknown: "bg-violet-100 text-violet-800",
};
const BASIS_LABEL: Record<string, string> = { implemented: "kemampuan nyata", partial: "kemampuan nyata (sebagian)", simulated: "HIPOTESIS (belum ada)", none: "tidak ada kemampuan" };
const RESULT_LABEL: Record<LayerResult["result"], string> = { blocked: "Diblokir", detected: "Terdeteksi/terekam", not_detected: "Tidak terdeteksi", unavailable: "Tidak tersedia", not_reached: "Tidak tercapai" };
const RESP_LABEL = { automated: "Otomatis", admin_action: "Tindakan admin", dba_security_required: "Perlu DBA/IT-Security" } as const;

const Chip = ({ cls, children }: { cls: string; children: React.ReactNode }) => <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
const Sim = () => <Chip cls="bg-fuchsia-100 text-fuchsia-800">SIMULATED EVENT</Chip>;
const Cap = ({ s }: { s: CapabilityStatus }) => <Chip cls={CAP_STYLE[s]}>{CAPABILITY_LABEL[s]}</Chip>;
const stamp = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;

type Tab = "ringkasan" | "skenario" | "kampanye" | "insiden" | "cakupan";
const TABS: { id: Tab; label: string }[] = [
  { id: "ringkasan", label: "Ringkasan" },
  { id: "skenario", label: "Skenario" },
  { id: "kampanye", label: "Kampanye" },
  { id: "insiden", label: "Insiden & peristiwa" },
  { id: "cakupan", label: "Cakupan & kemampuan" },
];

export function SecurityConsole() {
  const db = useDemoDb();
  const act = useDemoAction();
  // Tautan notifikasi: /security?incident=INC-001 membuka rincian insiden yang tepat (ID stabil).
  const param = useSearchParams().get("incident");
  const linked = param && /^INC-\d+$/.test(param) ? param : null;
  const [tab, setTab] = React.useState<Tab>(linked ? "insiden" : "ringkasan");
  const [selected, setSelected] = React.useState<string | null>(linked);
  const [seenLink, setSeenLink] = React.useState<string | null>(linked);

  // Parameter tautan berubah (mis. membuka notifikasi lain): sinkronkan pada render, bukan lewat efek.
  if (linked !== seenLink) {
    setSeenLink(linked);

    if (linked) {
      setSelected(linked);
      setTab("insiden");
    }
  }

  if (!db) return null;

  const openIncident = (id: string) => {
    setSelected(id);
    setTab("insiden");
  };

  return (
    <DemoAdminOnly>
      <div className="space-y-5" data-testid="security-console">
        <div className="rounded-lg border-2 border-fuchsia-300 bg-fuchsia-50 p-4 text-sm text-fuchsia-900" role="note">
          <p className="font-semibold">Simulasi Keamanan · Mode Demo · SIMULATED EVENT</p>
          <p className="mt-1">
            Semua peristiwa di halaman ini adalah SIMULASI lokal pada data demo. Ini bukan alat uji penetrasi, bukan pemantauan infrastruktur nyata, tidak mengirim permintaan ke Supabase, dan tidak membuktikan bahwa YP-MMS mendeteksi serangan apa pun.
            Tujuannya membuat deteksi, bukti, kegagalan pencatatan, dan titik buta terlihat sebelum produksi. Peristiwa keamanan terpisah dari Audit Log bisnis.
          </p>
        </div>

        <h1 className="text-2xl font-bold tracking-tight">Konsol Pemantauan Keamanan (Simulasi)</h1>

        <div role="tablist" className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`${btn} ${tab === t.id ? "!border-rose-500 !bg-rose-50 !text-rose-800" : ""}`}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === "ringkasan" && <OverviewTab onOpen={openIncident} />}
        {tab === "skenario" && (
          <ScenariosTab
            onRun={(scenarioId, env) =>
              act((d, a) => runScenario(d, a, { scenarioId, env }), { success: (r) => `Simulasi berhasil dijalankan (insiden ${r.incidentId}). Tidak ada serangan nyata.`, dedupeKey: `sec-run-${scenarioId}` })
            }
            onOpen={openIncident}
          />
        )}
        {tab === "kampanye" && <CampaignTab onRun={() => act((d, a) => runCampaign(d, a), { success: (r) => `Kampanye simulasi berhasil dijalankan (insiden ${r.incidentId}).`, dedupeKey: "sec-campaign" })} onOpen={openIncident} />}
        {tab === "insiden" && <IncidentsTab selected={selected} onSelect={setSelected} />}
        {tab === "cakupan" && <CoverageTab />}
      </div>
    </DemoAdminOnly>
  );
}

/* ------------------------------ Ringkasan ------------------------------ */

function Stat({ label, value, tone = "" }: { label: string; value: number | string; tone?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-2xl font-bold ${tone}`}>{value}</p>
    </div>
  );
}

function IncidentRow({ i, onOpen }: { i: SecurityIncidentRec; onOpen: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onOpen(i.incidentId)} className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3 text-left text-sm hover:bg-slate-50">
      <span className="font-mono text-xs">{i.incidentId}</span>
      <Chip cls={SEV_STYLE[i.severity]}>{SEV_LABEL[i.severity]}</Chip>
      <span className="font-medium">{i.title}</span>
      <Chip cls="bg-slate-100 text-slate-700">Hasil {i.outcome}: {OUTCOME_LABEL[i.outcome]}</Chip>
      <Chip cls="bg-sky-100 text-sky-800">{STATUS_LABEL[i.status]}</Chip>
      <Sim />
    </button>
  );
}

function OverviewTab({ onOpen }: { onOpen: (id: string) => void }) {
  const db = useDemoDb()!;
  const act = useDemoAction();
  const o = overview(db);
  const h = healthSummary(db);
  const all = incidentsOf(db);
  const recent = [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.incidentId.localeCompare(a.incidentId)).slice(0, 8);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Insiden terbuka" value={o.open} />
        <Stat label="Kritis (terbuka)" value={o.critical} tone="text-rose-700" />
        <Stat label="Belum diakui" value={o.unacknowledged} />
        <Stat label="Sedang diselidiki" value={o.investigating.length} />
        <Stat label="Titik buta (E)" value={o.blindSpots} tone="text-violet-700" />
        <Stat label="Audit terkompromi (D)" value={o.auditCompromised} tone="text-rose-700" />
        <Stat label="Pencatatan terdegradasi (B)" value={o.loggingDegraded} />
        <Stat label="Dugaan kompromi (F)" value={o.suspectedCompromise} tone="text-rose-700" />
      </div>

      {all.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">Belum ada insiden simulasi. Jalankan skenario pada tab Skenario atau Kampanye.</p>}

      <section>
        <h2 className="mb-2 font-semibold">Peringatan kritis dan insiden berisiko tinggi</h2>
        <div className="space-y-2">{o.highRisk.length === 0 ? <p className="text-sm text-slate-500">Tidak ada.</p> : o.highRisk.map((i) => <IncidentRow key={i.incidentId} i={i} onOpen={onOpen} />)}</div>
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Insiden terbaru</h2>
        <div className="space-y-2">{recent.map((i) => <IncidentRow key={i.incidentId} i={i} onOpen={onOpen} />)}</div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-2 font-semibold">Kesehatan pencatatan (produksi nyata)</h2>
          <ul className="space-y-2 text-sm">
            {h.production.map((c) => (
              <li key={c.id} className="flex flex-col gap-1">
                <span className="flex items-center gap-2"><Cap s={c.status} /> {c.capability}</span>
                <span className="text-xs text-slate-500">{c.evidence}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-2 font-semibold">Kesehatan pemantauan (dari simulasi sesi ini)</h2>
          <ul className="space-y-1 text-sm">
            <li>Insiden dengan pencatatan audit normal gagal: <b>{h.simulated.loggingFailed}</b></li>
            <li>Insiden dengan pipeline independen mati: <b>{h.simulated.pipelineDown}</b></li>
            <li>Insiden tanpa visibilitas (titik buta): <b>{h.simulated.blind}</b></li>
            <li>Bukti hilang: <b>{h.simulated.evidenceMissing}</b> · bukti tidak andal: <b>{h.simulated.evidenceUnreliable}</b></li>
          </ul>
          <p className="mt-2 text-xs text-slate-500">Angka ini berasal dari simulasi, bukan pengukuran sistem produksi.</p>
        </div>
      </section>

      <button type="button" className={btn} onClick={() => act((d, a) => clearSecuritySimulation(d, a), { success: "Data simulasi keamanan berhasil dihapus. Data bisnis dan Audit Log tidak berubah." })}>
        Hapus data simulasi keamanan
      </button>
    </div>
  );
}

/* ------------------------------ Skenario ------------------------------ */

function ScenariosTab({ onRun, onOpen }: { onRun: (id: string, env: SimEnv) => unknown; onOpen: (id: string) => void }) {
  const db = useDemoDb()!;
  const [open, setOpen] = React.useState<string | null>(null);
  const [preset, setPreset] = React.useState<Record<string, string>>({});
  const lastBy = (sid: string) => [...incidentsOf(db)].reverse().find((i) => i.kind === "single" && i.scenarioIds[0] === sid);

  return (
    <div className="space-y-6">
      {(["A", "B", "C", "D", "E"] as const).map((g) => (
        <section key={g}>
          <h2 className="mb-2 font-semibold">{GROUP_LABELS[g]}</h2>
          <div className="space-y-2">
            {SCENARIOS.filter((s) => s.group === g).map((s) => {
              const isOpen = open === s.id;
              const presetId = preset[s.id];
              const env = presetId ? ENV_PRESETS.find((p) => p.id === presetId)!.env : s.showcase;
              const last = lastBy(s.id);

              return (
                <div key={s.id} className="rounded-lg border border-slate-200 bg-white" data-scenario={s.id}>
                  <div className="flex flex-wrap items-center gap-2 p-3">
                    <span className="font-mono text-xs">{s.id}</span>
                    <Chip cls={SEV_STYLE[s.severity]}>{SEV_LABEL[s.severity]}</Chip>
                    <button type="button" className="text-left text-sm font-medium hover:underline" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}>
                      {s.title}
                    </button>
                    <span className="ml-auto flex items-center gap-2">
                      {last && <button type="button" className="text-xs text-sky-700 underline" onClick={() => onOpen(last.incidentId)}>Hasil terakhir: {last.outcome}</button>}
                      <button type="button" className={btnPrimary} onClick={() => onRun(s.id, env)}>Jalankan simulasi</button>
                    </span>
                  </div>

                  {isOpen && (
                    <div className="space-y-3 border-t border-slate-100 p-3 text-sm">
                      <p>{s.description}</p>
                      <dl className="grid gap-x-4 gap-y-1 md:grid-cols-2">
                        <Dt k="Kategori" v={CAT_LABEL[s.category]} />
                        <Dt k="OWASP Top 10:2025" v={s.owasp.join("; ")} />
                        <Dt k="MITRE ATT&CK" v={s.mitre.join("; ")} />
                        <Dt k="Sumber penyerang (simulasi)" v={`${s.attacker.reference} · ${s.attacker.kind}`} />
                        <Dt k="Komponen sasaran" v={s.component} />
                        <Dt k="Sumber daya basis data" v={s.resource} />
                        <Dt k="Metode deteksi" v={s.detectionMethod} />
                        <Dt k="Perilaku bertahan yang diharapkan" v={s.expectedDefense} />
                        <Dt k="Audit bisnis terpengaruh" v={s.businessAudit ? "Ya (jalur sah tercatat)" : "Tidak"} />
                        <Dt k="Batasan" v={s.limitations} />
                      </dl>
                      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel yang dapat digulir">
                        <table className="w-full text-left text-xs">
                          <thead><tr className="border-b"><th className="py-1 pr-2">Lapisan</th><th className="pr-2">Dapat mengamati</th><th className="pr-2">Pencegahan (produksi)</th><th className="pr-2">Deteksi/pencatatan (produksi)</th><th>Sinyal dan batasan</th></tr></thead>
                          <tbody>
                            {(["application", "database", "infrastructure"] as const).map((l) => (
                              <tr key={l} className="border-b align-top">
                                <td className="py-1 pr-2 font-medium">{LAYER_LABELS[l]}</td>
                                <td className="pr-2">{s.layers[l].observe ? "Ya" : "Tidak"}</td>
                                <td className="pr-2">{s.layers[l].blocks ? <Cap s={s.layers[l].prevention} /> : "—"}</td>
                                <td className="pr-2"><Cap s={s.layers[l].detection} /></td>
                                <td>{s.layers[l].signal}. {s.layers[l].limitation}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div>
                        <label className="text-xs text-slate-600">Kondisi simulasi{" "}
                          <select className={field} value={presetId ?? ""} onChange={(e) => setPreset((p) => ({ ...p, [s.id]: e.target.value }))} aria-label={`Kondisi ${s.id}`}>
                            <option value="">Bawaan skenario ({describeEnv(s.showcase)})</option>
                            {ENV_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                          </select>
                        </label>
                      </div>
                      <ResponseList items={s.response} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function describeEnv(e: SimEnv) {
  return `${e.mode === "reality" ? "kondisi saat ini" : "hipotesis"}${e.appControl === "bypassed" ? ", aplikasi dilewati" : ""}${e.dbControl === "failed" ? ", kontrol DB gagal" : ""}${e.auditLog === "failed" ? ", audit gagal" : ""}${e.mode === "hypothetical" && e.independent === "down" ? ", pemantauan independen mati" : ""}`;
}

const Dt = ({ k, v }: { k: string; v: string }) => (
  <div>
    <dt className="text-xs text-slate-500">{k}</dt>
    <dd>{v}</dd>
  </div>
);

function ResponseList({ items }: { items: SecurityIncidentRec["recommendedResponse"] }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">Panduan respons</h3>
      <ul className="space-y-1 text-sm">
        {items.map((r, idx) => (
          <li key={idx} className="flex flex-wrap items-center gap-2">
            <Chip cls={r.type === "automated" ? "bg-emerald-100 text-emerald-800" : r.type === "admin_action" ? "bg-sky-100 text-sky-800" : "bg-rose-100 text-rose-800"}>{RESP_LABEL[r.type]}</Chip>
            <span>{r.text}</span>
            {r.type === "automated" && <span className="text-xs text-slate-500">{r.existsToday ? "(ada di produksi)" : "(belum ada di produksi)"}</span>}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-slate-500">Mode Demo tidak dapat menjalankan penahanan nyata. Tindakan di atas harus dilakukan manual oleh pihak berwenang.</p>
    </div>
  );
}

/* ------------------------------ Kampanye ------------------------------ */

function CampaignTab({ onRun, onOpen }: { onRun: () => unknown; onOpen: (id: string) => void }) {
  const db = useDemoDb()!;
  const runs = incidentsOf(db).filter((i) => i.kind === "campaign");

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
        <h2 className="mb-2 font-semibold">Kampanye multi-tahap (simulasi)</h2>
        <ol className="list-decimal space-y-1 pl-5">
          {CAMPAIGN_STEPS.map((s, i) => <li key={i}>{s.label}{s.kind === "scenario" ? ` — ${SCENARIO_BY_ID[s.scenarioId]!.title} (${s.scenarioId}; ${describeEnv(s.env)})` : ""}</li>)}
        </ol>
        <p className="mt-2 text-xs text-slate-500">Setiap tahap dievaluasi per lapisan dengan kondisi berbeda sehingga terlihat tahap yang terdeteksi, yang gagal dicatat, dan yang menjadi titik buta. Tidak ada muatan, eksploit, atau permintaan nyata.</p>
        <button type="button" className={`${btnPrimary} mt-3`} onClick={() => onRun()}>Jalankan kampanye</button>
      </div>
      {runs.slice().reverse().map((i) => (
        <div key={i.incidentId} className="space-y-2">
          <IncidentRow i={i} onOpen={onOpen} />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------ Insiden ------------------------------ */

function LayerTable({ results }: { results: Record<string, LayerResult> }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel yang dapat digulir">
      <table className="w-full text-left text-xs">
        <thead><tr className="border-b"><th className="py-1 pr-2">Lapisan</th><th className="pr-2">Hasil</th><th className="pr-2">Dasar</th><th className="pr-2">Merekam</th><th>Catatan</th></tr></thead>
        <tbody>
          {(["application", "database", "infrastructure"] as const).map((l) => (
            <tr key={l} className="border-b align-top">
              <td className="py-1 pr-2 font-medium">{LAYER_LABELS[l]}</td>
              <td className="pr-2">{RESULT_LABEL[results[l]!.result]}</td>
              <td className="pr-2">{BASIS_LABEL[results[l]!.basis]}</td>
              <td className="pr-2">{results[l]!.recorded ? "Ya" : "Tidak"}</td>
              <td>{results[l]!.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const GROUP_ICON: Record<PriorityGroup, string> = { review: "?", critical: "!!", high: "!", medium: "●", low: "○", informational: "i" };

function TimeFilterControl({ value, onChange, undatedCount }: { value: TimeFilter; onChange: (v: TimeFilter) => void; undatedCount: number }) {
  const error = value.kind === "custom" ? validateRange(value.from, value.to) : null;

  return (
    <fieldset className="min-w-0 space-y-2 rounded-lg border border-slate-200 bg-white p-3">
      <legend className="px-1 text-xs font-semibold text-slate-600">Waktu kejadian (WIB)</legend>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <select aria-label="Saring waktu kejadian" className={`${field} min-w-0 max-w-full`} value={value.kind} onChange={(e) => onChange({ kind: e.target.value as TimeFilter["kind"], from: value.from, to: value.to })}>
          {(Object.keys(TIME_FILTER_LABEL) as TimeFilter["kind"][]).map((k) => (
            <option key={k} value={k}>{TIME_FILTER_LABEL[k]}{k === "undated" ? ` (${undatedCount})` : ""}</option>
          ))}
        </select>
        {value.kind === "custom" && (
          <>
            <label className="flex min-w-0 items-center gap-1 text-xs text-slate-600">Dari
              <input aria-label="Dari tanggal" type="date" className={`${field} min-w-0`} value={value.from ?? ""} onChange={(e) => onChange({ ...value, from: e.target.value })} />
            </label>
            <label className="flex min-w-0 items-center gap-1 text-xs text-slate-600">Sampai
              <input aria-label="Sampai tanggal" type="date" className={`${field} min-w-0`} value={value.to ?? ""} onChange={(e) => onChange({ ...value, to: e.target.value })} />
            </label>
          </>
        )}
        <button type="button" className={btn} onClick={() => onChange({ kind: "all" })} disabled={value.kind === "all"}>Atur ulang ke semua waktu</button>
      </div>
      {error && <p role="alert" data-form-error className="text-xs text-rose-700">{error} Rentang tidak diterapkan sampai valid.</p>}
      <p className="text-xs text-slate-500">Batas tanggal inklusif (00:00 hingga 23:59 WIB). &quot;Hari ini&quot; dan rentang relatif memakai jam simulasi Mode Demo. Peristiwa tanpa waktu valid hanya muncul pada &quot;Semua waktu&quot; dan &quot;Tanpa waktu valid&quot;.</p>
    </fieldset>
  );
}

function EventCard({ e }: { e: SecurityEventRec }) {
  const db = useDemoDb()!;
  const [open, setOpen] = React.useState(false);
  const incident = incidentOf(db, e);
  const detailId = `evt-detail-${e.eventId}`;
  const sev = SEV_LABEL[e.severity] ?? "Tidak jelas";

  return (
    <li data-event-card={e.eventId} className="min-w-0 rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="min-w-0 space-y-1 p-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-mono text-xs">{e.eventId}</span>
          <Chip cls={SEV_STYLE[e.severity] ?? "bg-violet-100 text-violet-800"}>Keparahan: {sev}</Chip>
          <Chip cls="bg-slate-100 text-slate-700">Urgensi: {urgencyOf(e)}</Chip>
          <Sim />
        </div>
        <p data-event-time className="text-sm font-medium"><span className="text-xs font-normal text-slate-500">Waktu kejadian: </span>{formatWib(e.timestamp)}</p>
        <p className="break-words text-xs text-slate-600">{e.detectionSource} · sasaran: {e.targetResource}</p>
        <button type="button" aria-expanded={open} aria-controls={detailId} onClick={() => setOpen((v) => !v)} className="text-xs font-medium text-sky-700 underline">
          {open ? "Sembunyikan rincian" : "Tampilkan rincian"}
        </button>
      </div>
      {open && (
        <div id={detailId} role="region" aria-label={`Rincian ${e.eventId}`} className="min-w-0 space-y-2 border-t border-slate-100 p-3 text-xs">
          <dl className="grid min-w-0 gap-x-4 gap-y-1 sm:grid-cols-2">
            <Dt k="Keparahan (asli)" v={e.severity} />
            <Dt k="Urgensi (turunan dari hasil)" v={`${urgencyOf(e)} (hasil: ${e.outcome})`} />
            <Dt k="Insiden" v={`${e.incidentId} · status: ${incident ? STATUS_LABEL[incident.status] : STATUS_LABEL[e.investigationStatus]}`} />
            <Dt k="Kategori" v={CAT_LABEL[e.category] ?? e.category} />
            <Dt k="Lapisan" v={e.sourceLayer === "simulator" ? "Simulator" : LAYER_LABELS[e.sourceLayer]} />
            <Dt k="Bukti" v={e.evidenceStatus} />
            <Dt k="Audit normal" v={e.normalAuditStatus} />
            <Dt k="Log independen" v={e.independentLogStatus} />
            {timeDetails(e, incident).map((t) => <Dt key={t.label} k={t.label} v={t.value} />)}
            <Dt k="Zona waktu asli" v={e.timestamp || "—"} />
          </dl>
        </div>
      )}
    </li>
  );
}

function AuditAccordion({ groups }: { groups: GroupBucket[] }) {
  const [override, setOverride] = React.useState<Partial<Record<PriorityGroup, boolean>>>({});

  if (groups.length === 0) return <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">Tidak ada peristiwa yang cocok dengan saringan saat ini.</p>;

  return (
    <div className="space-y-3">
      {groups.map(({ group, events }) => {
        const open = isGroupOpen(group, events.length, override);
        const meta = GROUP_META[group];
        const panelId = `audit-group-${group}`;

        return (
          <section key={group} data-audit-group={group} data-open={open ? "true" : "false"} className="min-w-0 rounded-lg border border-slate-200 bg-slate-50">
            <h3>
              <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOverride((o) => ({ ...o, [group]: !open }))} className="flex w-full min-w-0 items-start gap-2 p-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400">
                <span aria-hidden="true" className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded bg-slate-200 text-xs font-bold">{open ? "−" : "+"}</span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold"><span aria-hidden="true" className="mr-1 font-mono text-xs">{GROUP_ICON[group]}</span>{meta.label}<span data-group-count className="ml-2 rounded-full bg-white px-2 py-0.5 text-xs font-medium">{events.length} peristiwa</span></span>
                  <span className="block break-words text-xs text-slate-600">{meta.description}</span>
                </span>
              </button>
            </h3>
            {open && (
              <ul id={panelId} className="space-y-2 px-3 pb-3">
                {events.map((e) => <EventCard key={e.eventId} e={e} />)}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function IncidentsTab({ selected, onSelect }: { selected: string | null; onSelect: (id: string | null) => void }) {
  const db = useDemoDb()!;
  const [f, setF] = React.useState<AuditFilter>(emptyAuditFilter());
  const setBase = (patch: Partial<AuditFilter["base"]>) => setF((p) => ({ ...p, base: { ...p.base, ...patch } }));
  const nowMs = Date.parse(clockIso(db));
  const events = filterAuditEvents(db, f, nowMs);
  const groups = groupAuditEvents(events);
  const matched = new Set(events.map((e) => e.incidentId));
  const incidents = filterIncidents(db, { status: f.base.status }).filter((i) => matched.has(i.incidentId));
  const undated = filterEvents(db, f.base).filter((e) => parseTime(e.timestamp) === null).length;
  const current = selected ? incidentsOf(db).find((i) => i.incidentId === selected) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex min-w-0 flex-wrap gap-3">
        <input aria-label="Cari peristiwa" type="search" className={`${field} min-w-0 flex-1 basis-56`} placeholder="Cari ID, insiden, sumber, sasaran…" value={f.search} onChange={(e) => setF((p) => ({ ...p, search: e.target.value }))} />
        <select aria-label="Saring tingkat keparahan" className={field} value={f.base.severity ?? ""} onChange={(e) => setBase({ severity: e.target.value as IncidentFilter["severity"] })}>
          <option value="">Semua keparahan</option>{Object.entries(SEV_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select aria-label="Saring kategori" className={field} value={f.base.category ?? ""} onChange={(e) => setBase({ category: e.target.value as IncidentFilter["category"] })}>
          <option value="">Semua kategori</option>{Object.entries(CAT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select aria-label="Saring lapisan deteksi" className={field} value={f.base.layer ?? ""} onChange={(e) => setBase({ layer: e.target.value as IncidentFilter["layer"] })}>
          <option value="">Semua lapisan</option>{Object.entries(LAYER_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}<option value="simulator">Simulator (tanpa rekaman)</option>
        </select>
        <select aria-label="Saring status" className={field} value={f.base.status ?? ""} onChange={(e) => setBase({ status: e.target.value as IncidentFilter["status"] })}>
          <option value="">Semua status</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      <TimeFilterControl value={f.time} onChange={(time) => setF((p) => ({ ...p, time }))} undatedCount={undated} />

      {current && <IncidentDetail key={current.incidentId} i={current} onClose={() => onSelect(null)} />}

      <section>
        <h2 className="mb-2 font-semibold">Peristiwa keamanan menurut prioritas ({events.length})</h2>
        <AuditAccordion groups={groups} />
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Riwayat insiden ({incidents.length})</h2>
        <div className="space-y-2">{incidents.length === 0 ? <p className="text-sm text-slate-500">Tidak ada insiden yang cocok.</p> : incidents.map((i) => <IncidentRow key={i.incidentId} i={i} onOpen={onSelect} />)}</div>
      </section>
    </div>
  );
}

function IncidentDetail({ i, onClose }: { i: SecurityIncidentRec; onClose: () => void }) {
  const db = useDemoDb()!;
  const act = useDemoAction();
  const [note, setNote] = React.useState("");
  const timeline = incidentTimeline(db, i.incidentId);
  const who = (id: string) => db.profiles.find((p) => p.id === id)?.fullName ?? id;

  return (
    <section className="space-y-4 rounded-lg border-2 border-rose-200 bg-white p-4 text-sm" data-testid="incident-detail">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{i.incidentId} · {i.title}</h2>
        <Chip cls={SEV_STYLE[i.severity]}>{SEV_LABEL[i.severity]}</Chip>
        <Chip cls="bg-sky-100 text-sky-800">Status: {STATUS_LABEL[i.status]}</Chip>
        <Sim />
        <button type="button" className={`${btn} ml-auto`} onClick={onClose}>Tutup</button>
      </div>

      <p><b>Hasil {i.outcome}:</b> {OUTCOME_LABEL[i.outcome]} · Keyakinan deteksi: {i.confidence} · Visibilitas: {i.visibility}</p>
      <div className="grid gap-2 md:grid-cols-3">
        <Dt k="Audit log normal" v={i.normalAuditStatus} />
        <Dt k="Log independen" v={i.independentLogStatus} />
        <Dt k="Status bukti" v={i.evidenceStatus} />
      </div>
      {i.status === "acknowledged" && <p className="rounded bg-amber-50 p-2 text-amber-900">Diakui bukan berarti dimitigasi. Insiden ini belum terkendali dan belum selesai.</p>}

      {i.layerResults && <LayerTable results={i.layerResults} />}

      {i.steps.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold">Tahap kampanye (berurutan)</h3>
          <ol className="space-y-2">
            {i.steps.map((s) => (
              <li key={s.stepIndex} className="rounded border border-slate-200 p-2">
                <p className="font-medium">{s.label}{s.outcome ? ` — hasil ${s.outcome}: ${OUTCOME_LABEL[s.outcome]}` : ""}</p>
                {s.layerResults && <LayerTable results={s.layerResults} />}
              </li>
            ))}
          </ol>
        </div>
      )}

      <div>
        <h3 className="font-semibold">Garis waktu peristiwa</h3>
        <ol className="mt-1 space-y-1">
          {timeline.map((e) => (
            <li key={e.eventId} className="flex flex-wrap gap-2 text-xs">
              <span className="font-mono">{stamp(e.timestamp)}</span><span className="font-mono">{e.eventId}</span>
              <span>{e.stepIndex !== null ? `Tahap ${e.stepIndex + 1} · ` : ""}{e.sourceLayer === "simulator" ? "Simulator" : LAYER_LABELS[e.sourceLayer]} — {e.detectionSource}</span>
              <span>({e.outcome}; dasar: {BASIS_LABEL[e.basis]})</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <List title="Bukti yang tersedia" items={i.availableEvidence} empty="Tidak ada bukti yang dapat diselidiki." />
        <List title="Bukti yang hilang" items={i.missingEvidence} empty="—" />
        <List title="Sumber daya yang mungkin terdampak" items={i.potentiallyAffected} empty="—" />
        <List title="Penahanan" items={i.containment} empty="—" />
      </div>
      <p className="rounded bg-slate-50 p-2 text-xs text-slate-600"><b>Pengetahuan simulator (tidak tersedia di sistem nyata):</b> {i.groundTruth.note} Tidak ada atribusi pelaku yang dapat disimpulkan.</p>
      {i.escalationAdvice && <p className="text-sm">Saran eskalasi: <b>{i.escalationAdvice === "both" ? "DBA dan IT-Security" : i.escalationAdvice === "dba" ? "DBA" : "IT-Security"}</b></p>}
      <ResponseList items={i.recommendedResponse} />

      <div className="space-y-2">
        <h3 className="font-semibold">Tindakan (Mode Demo)</h3>
        <div className="flex flex-wrap gap-2">
          {INCIDENT_TRANSITIONS[i.status].map((to: IncidentStatus) => (
            <button key={to} type="button" className={btn} onClick={() => act((d, a) => transitionIncident(d, a, { incidentId: i.incidentId, to }), { success: `Status berhasil diubah menjadi ${STATUS_LABEL[to]}.`, dedupeKey: `sec-tr-${i.incidentId}-${to}` })}>
              {to === "acknowledged" ? "Akui (bukan mitigasi)" : to === "investigating" ? "Tandai diselidiki" : to === "contained" ? "Tandai terkendali" : to === "resolved" ? "Selesaikan" : "Positif palsu"}
            </button>
          ))}
          {(["dba", "it_security"] as const).map((t) => (
            <button key={t} type="button" className={btn} onClick={() => act((d, a) => escalateIncident(d, a, { incidentId: i.incidentId, target: t }), { success: `Eskalasi ke ${t === "dba" ? "DBA" : "IT-Security"} berhasil dicatat. Tidak ada pesan yang dikirim.`, dedupeKey: `sec-esc-${i.incidentId}-${t}` })}>
              Eskalasi ke {t === "dba" ? "DBA" : "IT-Security"}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">Mode Demo hanya mencatat status; tidak ada penahanan atau pemberitahuan nyata.</p>
        {i.escalations.length > 0 && <ul className="text-xs">{i.escalations.map((e) => <li key={e.id}>{stamp(e.at)} — eskalasi ke {e.target === "dba" ? "DBA" : "IT-Security"} oleh {who(e.byId)}: {e.note}</li>)}</ul>}

        <div className="flex flex-wrap gap-2">
          <input aria-label="Catatan investigasi" className={`${field} min-w-64 flex-1`} placeholder="Catatan investigasi (jangan memasukkan kata sandi atau token)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className={btn} disabled={!note.trim()} onClick={() => { const r = act((d, a) => addIncidentNote(d, a, { incidentId: i.incidentId, text: note }), { success: "Catatan berhasil disimpan." }); if (r.ok) setNote(""); }}>Tambah catatan</button>
        </div>
        {i.notes.length > 0 && <ul className="space-y-1 text-xs">{i.notes.map((n) => <li key={n.id}>{stamp(n.at)} · {who(n.byId)}: {n.text}</li>)}</ul>}
        {i.history.length > 0 && <p className="text-xs text-slate-500">Riwayat status: {i.history.map((h) => `${stamp(h.at)} ${STATUS_LABEL[h.to]}`).join(" → ")}</p>}
      </div>
    </section>
  );
}

function List({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <div>
      <h3 className="font-semibold">{title}</h3>
      {items.length === 0 ? <p className="text-xs text-slate-500">{empty}</p> : <ul className="list-disc pl-5 text-xs">{items.map((x, idx) => <li key={idx}>{x}</li>)}</ul>}
    </div>
  );
}

/* ------------------------------ Cakupan ------------------------------ */

function CoverageTab() {
  const rows = React.useMemo(() => coverageMatrix(), []);
  const sum = React.useMemo(() => coverageSummary(rows), [rows]);

  return (
    <div className="space-y-5">
      <p className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
        Matriks ini menggambarkan kemampuan produksi YP-MMS saat ini menurut hasil pemeriksaan kode dan konfigurasi. Menjalankan simulasi TIDAK mengubah satu pun sel menjadi &quot;Didukung&quot;. YP-MMS tidak mengklaim mendeteksi semua serangan.
      </p>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead><tr className="border-b bg-slate-50"><th className="p-2">Ancaman</th><th>Deteksi aplikasi</th><th>Deteksi basis data</th><th>Pemantauan independen</th><th>Bukti</th><th>Respons</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.scenarioId} className="border-b align-top">
                <td className="p-2"><span className="font-mono">{r.scenarioId}</span> {r.threat}</td>
                <td><Cap s={r.application} /></td><td><Cap s={r.database} /></td><td><Cap s={r.independent} /></td><td><Cap s={r.evidence} /></td><td><Cap s={r.response} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 md:grid-cols-5">
        {(["application", "database", "independent", "evidence", "response"] as const).map((k) => (
          <div key={k} className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
            <p className="mb-1 font-semibold capitalize">{k === "application" ? "Aplikasi" : k === "database" ? "Basis data" : k === "independent" ? "Independen" : k === "evidence" ? "Bukti" : "Respons"}</p>
            {(Object.keys(sum[k]) as CapabilityStatus[]).map((s) => <p key={s}>{CAPABILITY_LABEL[s]}: <b>{sum[k][s]}</b></p>)}
          </div>
        ))}
      </div>

      <section>
        <h2 className="mb-2 font-semibold">Kemampuan platform yang diperiksa</h2>
        <ul className="space-y-2 text-sm">
          {PLATFORM_CAPABILITIES.map((c) => (
            <li key={c.id} className="rounded-lg border border-slate-200 bg-white p-3">
              <span className="mr-2 text-xs text-slate-500">{c.area}</span><Cap s={c.status} /> <span className="font-medium">{c.capability}</span>
              <p className="text-xs text-slate-500">{c.evidence}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
