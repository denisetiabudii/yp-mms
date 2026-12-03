import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { buildSeed } from "@/data/demo/seed";
import { CAMPAIGN_STEPS, ENV_HYPOTHETICAL, ENV_PRESETS, ENV_REALITY, PLATFORM_CAPABILITIES, SCENARIOS } from "@/domain/security/catalog";
import { addIncidentNote, clearSecuritySimulation, escalateIncident, runCampaign, runScenario, transitionIncident } from "@/domain/security/commands";
import { evaluateScenario, redact } from "@/domain/security/engine";
import { coverageMatrix, eventsOf, filterEvents, filterIncidents, incidentTimeline, incidentsOf, overview } from "@/domain/security/selectors";
import type { SimEnv } from "@/domain/security/types";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";
import { isNavItemAllowed, managementItems } from "@/components/layout/app-sidebar";

const admin = (db: DemoDb): Actor => ({ id: db.profiles.find((p) => p.role === "super_admin")!.id, role: "super_admin" });

function must<T>(r: CommandResult<T>): { db: DemoDb; data: T } {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);

  return { db: r.db, data: r.data };
}

const fresh = () => buildSeed();

describe("Katalog skenario", () => {
  it("memuat 30 skenario unik dengan profil lengkap", () => {
    expect(SCENARIOS).toHaveLength(30);
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(30);

    for (const s of SCENARIOS) {
      expect(s.owasp.length, s.id).toBeGreaterThan(0);
      expect(s.mitre.length, s.id).toBeGreaterThan(0);
      expect(s.description && s.detectionMethod && s.expectedDefense && s.limitations && s.component && s.resource, s.id).toBeTruthy();
      expect(s.response.length, s.id).toBeGreaterThan(0);
      expect(s.attacker.reference, s.id).toBeTruthy();
    }
  });

  it("mencakup kelompok A-E dengan jumlah sesuai permintaan", () => {
    const count = (g: string) => SCENARIOS.filter((s) => s.group === g).length;

    expect([count("A"), count("B"), count("C"), count("D"), count("E")]).toEqual([6, 6, 7, 6, 5]);
  });

  it("rujukan penyerang memakai alamat dokumentasi atau teks fiktif, bukan alamat nyata", () => {
    for (const s of SCENARIOS) {
      const ips = s.attacker.reference.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? [];

      for (const ip of ips) expect(/^(192\.0\.2|198\.51\.100|203\.0\.113)\./.test(ip), `${s.id} ${ip}`).toBe(true);
    }
  });

  it("kampanye berurutan: akses awal sampai respons insiden", () => {
    expect(CAMPAIGN_STEPS).toHaveLength(7);
    expect(CAMPAIGN_STEPS.at(-1)!.kind).toBe("response");
  });
});

describe("Mesin evaluasi: kejujuran kemampuan", () => {
  it("pada kondisi saat ini tidak ada deteksi pemantauan independen", () => {
    for (const s of SCENARIOS) {
      const ev = evaluateScenario(s, ENV_REALITY);

      expect(ev.layerResults.infrastructure.recorded, s.id).toBe(false);
      expect(ev.independentLogStatus, s.id).toBe("not_implemented");
    }
  });

  it("deteksi hipotetis selalu ditandai basis simulated, tidak pernah implemented", () => {
    for (const s of SCENARIOS) {
      const ev = evaluateScenario(s, ENV_HYPOTHETICAL);

      for (const l of ["application", "database", "infrastructure"] as const) {
        const spec = s.layers[l];
        const r = ev.layerResults[l];

        if (r.recorded && (spec.detection === "not_implemented" || spec.detection === "unknown")) expect(r.basis, `${s.id} ${l}`).toBe("simulated");
        // lapisan yang tidak dapat mengamati tidak pernah merekam, bahkan secara hipotetis
        if (!spec.observe) expect(r.recorded, `${s.id} ${l}`).toBe(false);
        if (spec.detection === "not_supported") expect(r.recorded, `${s.id} ${l}`).toBe(false);
      }
    }
  });

  it("kontrol yang tidak ada tidak memblokir pada kondisi saat ini (SEC-07 RLS rapat belum aktif)", () => {
    const ev = evaluateScenario(SCENARIOS.find((s) => s.id === "SEC-07")!, ENV_REALITY);

    expect(ev.layerResults.database.result).not.toBe("blocked");
    expect(ev.outcome).toBe("E");
  });

  it("diblokir tetapi tidak terekam adalah titik buta (E), bukan pemblokiran sukses (A)", () => {
    const ev = evaluateScenario(SCENARIOS.find((s) => s.id === "SEC-10")!, ENV_REALITY);

    expect(ev.layerResults.application.result).toBe("blocked");
    expect(ev.outcome).toBe("E");
    expect(ev.visibility).toBe("blind");
    expect(ev.evidenceStatus).toBe("missing");
  });

  it("setiap hasil A-G dapat dicapai dan konsisten dengan lapisannya", () => {
    const seen = new Set<string>();

    for (const s of SCENARIOS) for (const p of ENV_PRESETS) seen.add(evaluateScenario(s, p.env).outcome);
    for (const c of ["A", "B", "C", "D", "E", "F"]) expect(seen.has(c), `hasil ${c}`).toBe(true);

    for (const s of SCENARIOS) {
      for (const p of ENV_PRESETS) {
        const ev = evaluateScenario(s, p.env);
        const recorded = Object.values(ev.layerResults).some((r) => r.recorded);

        if (ev.outcome === "A") expect(Object.values(ev.layerResults).some((r) => r.result === "blocked") && recorded).toBe(true);
        if (ev.outcome === "E") expect(recorded).toBe(false);
        if (ev.outcome === "D") expect(s.kind).toBe("audit_tamper");
        if (ev.outcome === "F") expect(ev.groundTruth.mayHaveSucceeded).toBe(true);
      }
    }
  });

  it("kegagalan pencatatan (B) dapat dibedakan dari pencatatan berhasil dan menampilkan saluran independen", () => {
    const s = SCENARIOS.find((x) => x.id === "SEC-23")!;
    const failed = evaluateScenario(s, { ...ENV_HYPOTHETICAL, auditLog: "failed" });
    const okay = evaluateScenario(s, ENV_HYPOTHETICAL);

    expect(failed.outcome).toBe("B");
    expect(failed.normalAuditStatus).toBe("failed");
    expect(failed.independentLogStatus).toBe("recorded");
    expect(okay.normalAuditStatus).not.toBe("failed");
    expect(okay.outcome).not.toBe("B");
  });

  it("pipeline mati membuat titik buta yang terlihat", () => {
    const ev = evaluateScenario(SCENARIOS.find((s) => s.id === "SEC-24")!, { ...ENV_HYPOTHETICAL, independent: "down" });

    expect(ev.outcome).toBe("E");
    expect(ev.independentLogStatus).toBe("pipeline_down");
    expect(ev.missingEvidence.join(" ")).toMatch(/pipeline mati/);
  });

  it("perusakan audit yang lolos memberi D dan bukti tidak andal", () => {
    const ev = evaluateScenario(SCENARIOS.find((s) => s.id === "SEC-20")!, { ...ENV_HYPOTHETICAL, dbControl: "failed" });

    expect(ev.outcome).toBe("D");
    expect(ev.evidenceStatus).toBe("unreliable");
    expect(ev.normalAuditStatus).toBe("suspect");
    expect(ev.severity).toBe("critical");
  });

  it("kontrol aplikasi dilewati tetapi lapisan lain melihat memberi C", () => {
    const env: SimEnv = { ...ENV_HYPOTHETICAL, appControl: "bypassed" };
    const ev = evaluateScenario(SCENARIOS.find((s) => s.id === "SEC-06")!, env);

    expect(["C", "F"]).toContain(ev.outcome);
  });

  it("redaksi menyembunyikan kata sandi dan token", () => {
    const out = redact("password=Rahasia123 dan Bearer abcdefghijklmnop serta token: xyz987654 eyJhbGciOiJIUzI1.eyJzdWIiOiIx.abcdEFGH");

    expect(out).not.toMatch(/Rahasia123|abcdefghijklmnop|xyz987654|eyJhbGci/);
    expect(out).toContain("[DISEMBUNYIKAN]");
  });
});

describe("Perintah: peristiwa, pemisahan audit, dan persistensi", () => {
  it("setiap skenario menghasilkan peristiwa dengan field wajib dan tidak menyentuh audit bisnis", () => {
    for (const s of SCENARIOS) {
      const db0 = fresh();
      const before = JSON.stringify(db0.audit);
      const { db, data } = must(runScenario(db0, admin(db0), { scenarioId: s.id }));
      const events = eventsOf(db).filter((e) => e.incidentId === data.incidentId);

      expect(events.length, s.id).toBeGreaterThan(0);
      expect(JSON.stringify(db.audit), `audit ${s.id}`).toBe(before);

      for (const e of events) {
        expect(e.simulated).toBe(true);
        expect(e.category).toBe(s.category);
        expect(e.scenarioId).toBe(s.id);
        expect(e.eventId && e.incidentId && e.timestamp && e.correlationId && e.recommendedResponse).toBeTruthy();
        expect(JSON.stringify(e)).not.toMatch(/eyJ[A-Za-z0-9]|bearer\s+\S{8,}|(password|secret|token)\s*[:=]/i);
        expect(e.investigationStatus).toBe("new");
        expect(e.acknowledgedAt).toBeNull();
        expect(e.resolvedAt).toBeNull();
      }
    }
  });

  it("insiden dan peristiwa bertahan setelah serialisasi (muat ulang) dan tidak mengubah data bisnis", () => {
    const db0 = fresh();
    const businessBefore = JSON.stringify({ m: db0.meetings, a: db0.actions, p: db0.profiles });
    const { db } = must(runScenario(db0, admin(db0), { scenarioId: "SEC-01" }));
    const reloaded = JSON.parse(JSON.stringify(db)) as DemoDb;

    expect(incidentsOf(reloaded)).toHaveLength(1);
    expect(eventsOf(reloaded).length).toBeGreaterThan(0);
    expect(JSON.stringify({ m: reloaded.meetings, a: reloaded.actions, p: reloaded.profiles })).toBe(businessBefore);
  });

  it("data demo lama tanpa field keamanan tetap valid dan kosong", () => {
    const db = fresh();

    expect(db.securityEvents ?? []).toEqual([]);
    expect(overview(db).total).toBe(0);
  });

  it("peran selain Super Admin ditolak untuk semua perintah", () => {
    const db0 = fresh();
    const { db } = must(runScenario(db0, admin(db0), { scenarioId: "SEC-01" }));
    const id = incidentsOf(db)[0]!.incidentId;

    for (const p of db.profiles.filter((x) => x.role !== "super_admin")) {
      const a: Actor = { id: p.id, role: p.role };

      for (const r of [
        runScenario(db, a, { scenarioId: "SEC-01" }),
        runCampaign(db, a),
        transitionIncident(db, a, { incidentId: id, to: "acknowledged" }),
        addIncidentNote(db, a, { incidentId: id, text: "x" }),
        escalateIncident(db, a, { incidentId: id, target: "dba" }),
        clearSecuritySimulation(db, a),
      ]) {
        expect(r.ok).toBe(false);
      }
    }
  });

  it("menu simulasi hanya untuk Super Admin dan hanya di Mode Demo", () => {
    const item = managementItems.find((i) => i.url === "/security")!;

    expect(isNavItemAllowed(item, "super_admin", { demo: true })).toBe(true);
    expect(isNavItemAllowed(item, "super_admin")).toBe(false);
    expect(isNavItemAllowed(item, "staff", { demo: true })).toBe(false);
  });

  it("transisi status: acknowledged bukan mitigasi dan transisi tidak sah ditolak", () => {
    const db0 = fresh();
    let db = must(runScenario(db0, admin(db0), { scenarioId: "SEC-02" })).db;
    const id = incidentsOf(db)[0]!.incidentId;
    const a = admin(db);

    expect(transitionIncident(db, a, { incidentId: id, to: "resolved" }).ok).toBe(false);
    expect(transitionIncident(db, a, { incidentId: id, to: "contained" }).ok).toBe(false);

    db = must(transitionIncident(db, a, { incidentId: id, to: "acknowledged" })).db;

    const ack = incidentsOf(db)[0]!;

    expect(ack.status).toBe("acknowledged");
    expect(ack.acknowledgedAt).toBeTruthy();
    expect(ack.resolvedAt).toBeNull();
    expect(eventsOf(db).every((e) => e.resolvedAt === null && e.acknowledgedAt)).toBe(true);

    db = must(transitionIncident(db, a, { incidentId: id, to: "investigating" })).db;
    db = must(transitionIncident(db, a, { incidentId: id, to: "contained" })).db;
    db = must(transitionIncident(db, a, { incidentId: id, to: "resolved" })).db;
    expect(incidentsOf(db)[0]!.resolvedAt).toBeTruthy();
    expect(incidentsOf(db)[0]!.history.map((h) => h.to)).toEqual(["new", "acknowledged", "investigating", "contained", "resolved"]);

    db = must(transitionIncident(db, a, { incidentId: id, to: "investigating" })).db;
    expect(incidentsOf(db)[0]!.resolvedAt).toBeNull();
  });

  it("positif palsu dapat ditetapkan dari status baru", () => {
    const db0 = fresh();
    const db = must(runScenario(db0, admin(db0), { scenarioId: "SEC-03" })).db;
    const r = must(transitionIncident(db, admin(db), { incidentId: incidentsOf(db)[0]!.incidentId, to: "false_positive" }));

    expect(incidentsOf(r.db)[0]!.status).toBe("false_positive");
  });

  it("catatan tersimpan, diredaksi, dan tetap ada setelah muat ulang; eskalasi tercatat tanpa pengiriman nyata", () => {
    const db0 = fresh();
    let db = must(runScenario(db0, admin(db0), { scenarioId: "SEC-20" })).db;
    const id = incidentsOf(db)[0]!.incidentId;
    const a = admin(db);

    db = must(addIncidentNote(db, a, { incidentId: id, text: "Periksa log. password=Rahasia123" })).db;
    db = must(escalateIncident(db, a, { incidentId: id, target: "it_security" })).db;
    db = JSON.parse(JSON.stringify(db)) as DemoDb;

    const inc = incidentsOf(db)[0]!;

    expect(inc.notes).toHaveLength(1);
    expect(inc.notes[0]!.text).not.toContain("Rahasia123");
    expect(inc.escalations[0]!.target).toBe("it_security");
    expect(addIncidentNote(db, a, { incidentId: id, text: "   " }).ok).toBe(false);
  });

  it("kampanye menghasilkan garis waktu berurutan dengan hasil per tahap yang berbeda-beda", () => {
    const db0 = fresh();
    const { db, data } = must(runCampaign(db0, admin(db0)));
    const inc = incidentsOf(db).find((i) => i.incidentId === data.incidentId)!;
    const tl = incidentTimeline(db, data.incidentId);

    expect(inc.kind).toBe("campaign");
    expect(inc.steps).toHaveLength(7);
    expect(inc.steps.map((s) => s.stepIndex)).toEqual([0, 1, 2, 3, 4, 5, 6]);

    const times = tl.map((e) => e.timestamp);

    expect([...times].sort()).toEqual(times);
    expect(new Set(times).size).toBeGreaterThan(5);

    const steps = tl.map((e) => e.stepIndex ?? -1);

    expect([...steps].sort((x, y) => x - y)).toEqual(steps);
    expect(tl.at(-1)!.outcome).toBe("response");
    expect(new Set(inc.steps.flatMap((s) => (s.outcome ? [s.outcome] : []))).size).toBeGreaterThanOrEqual(3);
    expect(inc.steps.some((s) => s.outcome === "E")).toBe(true);
    expect(inc.steps.some((s) => s.outcome === "D")).toBe(true);
    expect(inc.escalationAdvice).toBe("both");
    expect(inc.groundTruth.note).toMatch(/Atribusi pelaku TIDAK/);
  });

  it("filter keparahan, kategori, lapisan, status, dan tanggal", () => {
    const db0 = fresh();
    let db = must(runScenario(db0, admin(db0), { scenarioId: "SEC-02" })).db;

    db = must(runScenario(db, admin(db), { scenarioId: "SEC-20" })).db;
    db = must(transitionIncident(db, admin(db), { incidentId: incidentsOf(db)[0]!.incidentId, to: "acknowledged" })).db;

    expect(filterIncidents(db, { category: "audit_integrity" })).toHaveLength(1);
    expect(filterIncidents(db, { status: "acknowledged" })).toHaveLength(1);
    expect(filterIncidents(db, { severity: "critical" }).every((i) => i.severity === "critical")).toBe(true);
    expect(filterEvents(db, { layer: "database" }).every((e) => e.sourceLayer === "database")).toBe(true);
    expect(filterIncidents(db, { from: "2999-01-01" })).toHaveLength(0);
    expect(overview(db).total).toBe(2);
  });

  it("menghapus data simulasi tidak menyentuh audit bisnis", () => {
    const db0 = fresh();
    const { db } = must(runScenario(db0, admin(db0), { scenarioId: "SEC-01" }));
    const cleared = must(clearSecuritySimulation(db, admin(db))).db;

    expect(incidentsOf(cleared)).toHaveLength(0);
    expect(cleared.audit).toEqual(db.audit);
  });
});

describe("Matriks cakupan dan kemampuan platform", () => {
  it("tidak ada sel Didukung yang berasal dari simulasi: nilai hanya dari katalog kemampuan", () => {
    const rows = coverageMatrix();

    expect(rows).toHaveLength(30);
    // Pemantauan independen belum ada: tidak ada baris yang boleh Didukung/Sebagian pada kolom itu.
    for (const r of rows) expect(["supported", "partial"]).not.toContain(r.independent);
    // Menjalankan simulasi tidak mengubah matriks.
    const db0 = fresh();

    must(runScenario(db0, admin(db0), { scenarioId: "SEC-01", env: ENV_HYPOTHETICAL }));
    expect(coverageMatrix()).toEqual(rows);
  });

  it("fakta platform terverifikasi dinyatakan jujur (pgaudit belum dipasang, SIEM belum ada)", () => {
    const get = (id: string) => PLATFORM_CAPABILITIES.find((c) => c.id === id)!;

    expect(get("db-pgaudit").status).toBe("not_implemented");
    expect(get("ind-monitoring").status).toBe("not_implemented");
    expect(get("ind-alerting").status).toBe("not_implemented");
    expect(get("plat-logs").status).toBe("unknown");
  });
});

describe("Batas: tanpa Supabase dan tanpa muatan serangan nyata", () => {
  const dir = join(process.cwd(), "src/domain/security");
  const files = readdirSync(dir).map((f) => ({ f, text: readFileSync(join(dir, f), "utf8") }));
  const ui = readFileSync(join(process.cwd(), "src/components/demo/security-console.tsx"), "utf8");

  it("modul simulasi tidak mengimpor Supabase dan tidak melakukan permintaan jaringan", () => {
    for (const { f, text } of [...files, { f: "security-console.tsx", text: ui }]) {
      expect(text, f).not.toMatch(/from\s+["'][^"']*supabase|createClient|fetch\(|XMLHttpRequest|WebSocket|sendBeacon/i);
    }
  });

  it("tidak ada muatan eksploit: tidak ada metakarakter SQL siap pakai atau skrip", () => {
    for (const { f, text } of files) expect(text, f).not.toMatch(/union\s+select|'\s*or\s+1\s*=\s*1|<script|drop\s+table\s+\w+\s*;/i);
  });

  it("modul keamanan tidak menulis ke audit bisnis", () => {
    const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

    for (const { f, text } of files) expect(code(text), f).not.toMatch(/db\.audit|\.audit\.push|recordEnvEvent/);
  });
});
