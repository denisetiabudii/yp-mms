import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { buildSeed } from "@/data/demo/seed";
import { clockIso } from "@/domain/core";
import {
  displayGroup,
  emptyAuditFilter,
  filterAuditEvents,
  formatWib,
  groupAuditEvents,
  isGroupOpen,
  matchesTime,
  parseTime,
  timeDetails,
  urgencyOf,
  validateRange,
  wibDate,
  type AuditFilter,
} from "@/domain/security/audit-view";
import { runCampaign, runScenario, transitionIncident } from "@/domain/security/commands";
import { eventsOf } from "@/domain/security/selectors";
import type { SecurityEventRec } from "@/domain/security/types";
import type { Actor, DemoDb } from "@/domain/types";
import { selectNotifications } from "@/domain/notification-selectors";

const admin: Actor = { id: "demo-super-admin", role: "super_admin" };
const must = (r: { ok: boolean; db?: DemoDb; error?: { message: string } }) => {
  if (!r.ok) throw new Error(r.error?.message);

  return r.db!;
};
const run = (db: DemoDb, id: string, env?: Parameters<typeof runScenario>[2]["env"]) => must(runScenario(db, admin, { scenarioId: id, env }));
const withAll = () => {
  let db = buildSeed();

  for (const id of ["SEC-20", "SEC-09", "SEC-24", "SEC-01", "SEC-12", "SEC-27"]) db = run(db, id);

  return must(runCampaign(db, admin));
};
const mk = (over: Partial<SecurityEventRec>): SecurityEventRec => ({ ...(eventsOf(run(buildSeed(), "SEC-09"))[0] as SecurityEventRec), ...over });
const NOW = Date.parse("2026-11-10T12:00:00+07:00");
const T = (iso: string) => parseTime(iso);

describe("Pengelompokan prioritas", () => {
  it("setiap peristiwa masuk tepat satu kelompok; jumlah kelompok = jumlah peristiwa; kelompok kosong tidak muncul", () => {
    const db = withAll();
    const events = filterAuditEvents(db, emptyAuditFilter(), NOW + 10 * 86_400_000);
    const groups = groupAuditEvents(events);

    expect(groups.reduce((n, g) => n + g.events.length, 0)).toBe(events.length);
    expect(new Set(groups.map((g) => g.group)).size).toBe(groups.length);
    for (const g of groups) {
      expect(g.events.length).toBeGreaterThan(0);
      for (const e of g.events) expect(displayGroup(e)).toBe(g.group);
    }

    expect(groupAuditEvents([])).toEqual([]);
  });

  it("memakai keparahan DAN urgensi: yang lebih berat menang; respons = informasional; tidak dikenal = perlu tinjauan", () => {
    expect(displayGroup({ severity: "low", outcome: "possible_compromise" })).toBe("critical"); // urgensi menaikkan
    expect(displayGroup({ severity: "critical", outcome: "blocked" })).toBe("critical"); // keparahan tetap
    expect(displayGroup({ severity: "medium", outcome: "visibility_gap" })).toBe("high");
    expect(displayGroup({ severity: "low", outcome: "detected" })).toBe("medium");
    expect(displayGroup({ severity: "low", outcome: "blocked" })).toBe("low");
    expect(displayGroup({ severity: "critical", outcome: "response" })).toBe("informational");
    expect(displayGroup({ severity: "bogus" as never, outcome: "blocked" })).toBe("review");
    expect(displayGroup({ severity: "high", outcome: "???" as never })).toBe("review");
    expect(urgencyOf({ outcome: "???" as never })).toBe("Tidak jelas");
  });

  it("bawaan: Kritis, Tinggi, dan Perlu tinjauan terbuka bila berisi; lainnya tertutup; kosong tidak pernah terbuka; pilihan pengguna menimpa", () => {
    expect(isGroupOpen("critical", 2, {})).toBe(true);
    expect(isGroupOpen("high", 1, {})).toBe(true);
    expect(isGroupOpen("review", 1, {})).toBe(true);
    for (const g of ["medium", "low", "informational"] as const) expect(isGroupOpen(g, 3, {})).toBe(false);
    expect(isGroupOpen("critical", 0, {})).toBe(false);
    expect(isGroupOpen("critical", 2, { critical: false })).toBe(false);
    expect(isGroupOpen("low", 2, { low: true })).toBe(true);
  });

  it("peristiwa tidak berubah: keparahan, waktu, dan status insiden asli tetap setelah pengelompokan dan penyaringan", () => {
    const db = withAll();
    const before = JSON.stringify([db.securityEvents, db.securityIncidents]);

    groupAuditEvents(filterAuditEvents(db, { ...emptyAuditFilter(), time: { kind: "7d" }, search: "audit" }, NOW));
    expect(JSON.stringify([db.securityEvents, db.securityIncidents])).toBe(before);
  });
});

describe("Waktu kejadian dan WIB", () => {
  it("format `02 Des 2026, 10:35 WIB` memakai waktu kejadian tercatat", () => {
    expect(formatWib("2026-12-02T10:35:00+07:00")).toBe("02 Des 2026, 10:35 WIB");
    expect(formatWib("2026-12-02T03:35:00Z")).toBe("02 Des 2026, 10:35 WIB"); // UTC dikonversi ke WIB
  });

  it("batas tanggal: 17:00 UTC sudah hari berikutnya di WIB", () => {
    expect(wibDate(T("2026-12-01T16:59:59Z")!)).toBe("2026-12-01");
    expect(wibDate(T("2026-12-01T17:00:00Z")!)).toBe("2026-12-02");
    expect(formatWib("2026-12-31T17:30:00Z")).toBe("01 Jan 2027, 00:30 WIB");
  });

  it("waktu kosong atau tidak valid diidentifikasi, tidak dikarang", () => {
    expect(formatWib("")).toBe("Waktu tidak tersedia");
    expect(formatWib(null)).toBe("Waktu tidak tersedia");
    expect(formatWib("bukan-tanggal")).toBe("Waktu tidak valid");
    expect(parseTime("bukan-tanggal")).toBeNull();
    expect(parseTime("")).toBeNull();
  });

  it("waktu kejadian dan waktu terdeteksi dibedakan hanya bila berbeda; waktu tambahan hanya bila ada", () => {
    const same = mk({ timestamp: "2026-11-10T09:00:00+07:00", createdAt: "2026-11-10T09:00:00+07:00", acknowledgedAt: null, resolvedAt: null });
    const diff = mk({ timestamp: "2026-11-10T09:00:00+07:00", createdAt: "2026-11-10T09:05:00+07:00", acknowledgedAt: "2026-11-10T09:10:00+07:00", resolvedAt: "2026-11-10T10:00:00+07:00" });

    expect(timeDetails(same, undefined).map((r) => r.label)).toEqual(["Waktu kejadian"]);
    expect(timeDetails(diff, undefined).map((r) => r.label)).toEqual(["Waktu kejadian", "Waktu terdeteksi/dicatat", "Waktu diakui", "Waktu selesai"]);
    expect(timeDetails(diff, undefined)[0]!.value).toBe("10 Nov 2026, 09:00 WIB");
  });

  it("waktu investigasi dan terkendali berasal dari riwayat insiden", () => {
    let db = run(buildSeed(), "SEC-20");
    const id = db.securityIncidents![0]!.incidentId;

    for (const to of ["investigating", "contained"] as const) db = must(transitionIncident(db, admin, { incidentId: id, to }));

    const labels = timeDetails(db.securityEvents![0]!, db.securityIncidents![0]).map((r) => r.label);

    expect(labels).toContain("Waktu mulai diselidiki");
    expect(labels).toContain("Waktu terkendali");
  });
});

describe("Saringan waktu", () => {
  const at = (iso: string) => T(iso)!;

  it("Hari ini = tanggal kalender WIB yang sama dengan sekarang (simulasi)", () => {
    expect(matchesTime(at("2026-11-10T00:00:00+07:00"), { kind: "today" }, NOW)).toBe(true);
    expect(matchesTime(at("2026-11-09T23:59:59+07:00"), { kind: "today" }, NOW)).toBe(false);
    expect(matchesTime(at("2026-11-09T17:00:00Z"), { kind: "today" }, NOW)).toBe(true); // 00:00 WIB tanggal 10
  });

  it("24 jam, 7 hari, 30 hari: jendela bergulir, batas awal inklusif, masa depan dikecualikan", () => {
    expect(matchesTime(NOW - 24 * 3_600_000, { kind: "24h" }, NOW)).toBe(true);
    expect(matchesTime(NOW - 24 * 3_600_000 - 1, { kind: "24h" }, NOW)).toBe(false);
    expect(matchesTime(NOW - 7 * 86_400_000, { kind: "7d" }, NOW)).toBe(true);
    expect(matchesTime(NOW - 7 * 86_400_000 - 1, { kind: "7d" }, NOW)).toBe(false);
    expect(matchesTime(NOW - 30 * 86_400_000, { kind: "30d" }, NOW)).toBe(true);
    expect(matchesTime(NOW - 30 * 86_400_000 - 1, { kind: "30d" }, NOW)).toBe(false);
    expect(matchesTime(NOW + 1, { kind: "24h" }, NOW)).toBe(false);
  });

  it("rentang kustom inklusif pada awal dan akhir hari WIB; satu ujung terbuka diperbolehkan", () => {
    const f = { kind: "custom" as const, from: "2026-11-05", to: "2026-11-07" };

    expect(matchesTime(at("2026-11-05T00:00:00+07:00"), f, NOW)).toBe(true);
    expect(matchesTime(at("2026-11-04T23:59:59.999+07:00"), f, NOW)).toBe(false);
    expect(matchesTime(at("2026-11-07T23:59:59+07:00"), f, NOW)).toBe(true);
    expect(matchesTime(at("2026-11-08T00:00:00+07:00"), f, NOW)).toBe(false);
    expect(matchesTime(at("2026-11-07T16:59:59Z"), f, NOW)).toBe(true); // 23:59:59 WIB tanggal 7
    expect(matchesTime(at("2026-11-07T17:00:00Z"), f, NOW)).toBe(false); // 00:00 WIB tanggal 8
    expect(matchesTime(at("2026-11-20T00:00:00+07:00"), { kind: "custom", from: "2026-11-05" }, NOW)).toBe(true);
    expect(matchesTime(at("2026-11-01T00:00:00+07:00"), { kind: "custom", to: "2026-11-05" }, NOW)).toBe(true);
  });

  it("rentang tidak valid ditolak dengan pesan dan tidak diterapkan", () => {
    expect(validateRange("2026-11-08", "2026-11-05")).toMatch(/tidak boleh setelah/);
    expect(validateRange("2026-13-40", "2026-11-05")).toMatch(/tidak valid/);
    expect(validateRange("2026-02-30", undefined)).toMatch(/tidak valid/);
    expect(validateRange("", "")).toMatch(/Pilih/);
    expect(validateRange("2026-11-05", "2026-11-05")).toBeNull(); // hari yang sama sah
    expect(matchesTime(NOW, { kind: "custom", from: "2026-11-08", to: "2026-11-05" }, NOW)).toBe(false);
  });

  it("tanpa waktu valid: tidak pernah masuk rentang apa pun; muncul pada Semua waktu dan filter eksplisit 'Tanpa waktu valid'", () => {
    for (const k of ["today", "24h", "7d", "30d"] as const) expect(matchesTime(null, { kind: k }, NOW), k).toBe(false);
    expect(matchesTime(null, { kind: "custom", from: "2000-01-01", to: "2999-01-01" }, NOW)).toBe(false);
    expect(matchesTime(null, { kind: "all" }, NOW)).toBe(true);
    expect(matchesTime(null, { kind: "undated" }, NOW)).toBe(true);
    expect(matchesTime(NOW, { kind: "undated" }, NOW)).toBe(false);

    const db = run(buildSeed(), "SEC-20");

    db.securityEvents![0]!.timestamp = "";

    const f = (time: AuditFilter["time"]) => filterAuditEvents(db, { ...emptyAuditFilter(), time }, NOW + 86_400_000 * 400);

    expect(f({ kind: "all" })).toHaveLength(db.securityEvents!.length);
    expect(f({ kind: "undated" }).map((e) => e.eventId)).toEqual([db.securityEvents![0]!.eventId]);
    expect(f({ kind: "30d" })).not.toContainEqual(expect.objectContaining({ eventId: db.securityEvents![0]!.eventId }));
  });
});

describe("Saringan gabungan dan hitungan", () => {
  it("pencarian, status, keparahan, kategori, dan waktu bekerja bersama; hitungan kelompok mengikuti hasil saringan", () => {
    const db = withAll();
    const now = Date.parse(clockIso(db));
    const all = filterAuditEvents(db, emptyAuditFilter(), now);
    const sevFilter = filterAuditEvents(db, { ...emptyAuditFilter(), base: { severity: "critical" } }, now);

    expect(sevFilter.length).toBeGreaterThan(0);
    expect(sevFilter.length).toBeLessThan(all.length);
    expect(sevFilter.every((e) => e.severity === "critical")).toBe(true);

    const searched = filterAuditEvents(db, { ...emptyAuditFilter(), search: "audit.update_attempt" }, now);

    expect(searched.length).toBeGreaterThan(0);
    expect(searched.every((e) => e.operationType === "audit.update_attempt")).toBe(true);

    // gabungan: pencarian + keparahan + waktu + status
    const first = db.securityIncidents![0]!;
    const combined = filterAuditEvents(db, { base: { status: "new", category: first.category }, search: first.scenarioIds[0]!, time: { kind: "today" } }, now);

    expect(combined.every((e) => e.scenarioId === first.scenarioIds[0] && e.category === first.category)).toBe(true);

    const counts = groupAuditEvents(combined).reduce((n, g) => n + g.events.length, 0);

    expect(counts).toBe(combined.length);

    // saringan tanpa hasil: tidak ada kelompok
    expect(groupAuditEvents(filterAuditEvents(db, { ...emptyAuditFilter(), search: "tidak-ada-yang-cocok-xyz" }, now))).toEqual([]);
  });

  it("status insiden tersaring melalui insiden asli, dan perubahan saringan tidak mengubah data", () => {
    let db = run(run(buildSeed(), "SEC-20"), "SEC-26");
    const first = db.securityIncidents![0]!.incidentId;

    db = must(transitionIncident(db, admin, { incidentId: first, to: "acknowledged" }));

    const now = Date.parse(clockIso(db));
    const ack = filterAuditEvents(db, { ...emptyAuditFilter(), base: { status: "acknowledged" } }, now);

    expect(ack.length).toBeGreaterThan(0);
    expect(ack.every((e) => e.incidentId === first)).toBe(true);
    expect(db.securityIncidents!.find((i) => i.incidentId === first)!.status).toBe("acknowledged");
  });
});

describe("Akses dan tata letak", () => {
  const ui = readFileSync(join(process.cwd(), "src/components/demo/security-console.tsx"), "utf8");

  it("hanya Super Admin: perintah menolak peran lain dan konsol dibungkus penjaga admin", () => {
    const db = buildSeed();

    for (const p of db.profiles.filter((x) => x.role !== "super_admin")) expect(runScenario(db, { id: p.id, role: p.role }, { scenarioId: "SEC-01" }).ok).toBe(false);
    expect(ui).toContain("<DemoAdminOnly>");
    // notifikasi dan akses lain tetap seperti sebelumnya
    expect(selectNotifications(db, { id: "demo-staff", role: "staff" }, "2026-11-10").some((n) => n.kind === "keamanan")).toBe(false);
  });

  it("aksesibilitas: akordeon berupa button ber-aria-expanded/controls, teks (bukan hanya warna) untuk keparahan dan urgensi", () => {
    expect(ui).toContain("aria-expanded={open}");
    expect(ui).toContain("aria-controls={panelId}");
    expect(ui).toContain("Keparahan: {sev}");
    expect(ui).toContain("Urgensi: {urgencyOf(e)}");
    expect(ui).toContain("{events.length} peristiwa");
    expect(ui).toContain('role="alert"'); // galat rentang tanggal
    expect(ui).toContain("data-event-time");
  });

  it("responsif: elemen dapat menyusut (min-w-0), teks panjang dipecah, tanpa lebar piksel tetap", () => {
    const start = ui.indexOf("function TimeFilterControl");
    const end = ui.indexOf("function IncidentDetail");
    const part = ui.slice(start, end);

    expect(part).toContain("min-w-0");
    expect(part).toContain("break-words");
    expect(part).toContain("flex-wrap");
    expect(part).not.toMatch(/\bw-\[\d+px\]|min-w-\[\d+px\]|overflow-x-auto/);
    expect(part).not.toContain("<table");
  });

  it("modul penyajian tidak mengimpor Supabase dan tidak melakukan permintaan jaringan", () => {
    const text = readFileSync(join(process.cwd(), "src/domain/security/audit-view.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

    expect(text).not.toMatch(/from\s+["'][^"']*supabase|createClient|fetch\(|XMLHttpRequest|WebSocket|sendBeacon/i);
  });
});
