import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { buildSeed } from "@/data/demo/seed";
import { setNotificationsRead } from "@/domain/commands/notifications";
import { resolveDemoTarget } from "@/domain/notification-target";
import { selectNotifications } from "@/domain/notification-selectors";
import { runCampaign, runScenario, transitionIncident } from "@/domain/security/commands";
import { ENV_HYPOTHETICAL, ENV_REALITY, SCENARIOS } from "@/domain/security/catalog";
import { notificationGroups, parseSecurityHref, warrantsNotification } from "@/domain/security/notifications";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

const TODAY = "2026-11-10";
const admin = (db: DemoDb): Actor => ({ id: "demo-super-admin", role: db.profiles.find((p) => p.id === "demo-super-admin")!.role });
const must = <T,>(r: CommandResult<T>) => {
  if (!r.ok) throw new Error(r.error.message);

  return r;
};
const sec = (db: DemoDb, a: Actor) => selectNotifications(db, a, TODAY).filter((n) => n.kind === "keamanan");
const run = (db: DemoDb, id: string, env = SCENARIOS.find((s) => s.id === id)!.showcase) => must(runScenario(db, admin(db), { scenarioId: id, env })).db;

describe("Notifikasi insiden keamanan untuk Super Admin", () => {
  it("insiden kritis menghasilkan notifikasi dengan keparahan, status simulasi, dan konten wajib", () => {
    const db = run(buildSeed(), "SEC-20");
    const [n] = sec(db, admin(db));

    expect(n).toBeDefined();
    expect(n!.title).toMatch(/^KRITIS — /);
    expect(n!.urgent).toBe(true);
    expect(n!.body).toContain("SIMULATED EVENT");
    for (const part of ["Kategori:", "Komponen:", "Terdeteksi:", "Bukti", "Tindakan segera:"]) expect(n!.body, part).toContain(part);
    expect(n!.read).toBe(false);
    expect(n!.at).toBe(db.securityIncidents![0]!.createdAt);
  });

  it("insiden berkeparahan tinggi dan hasil bermasalah (titik buta, pencatatan gagal) diberi notifikasi; yang rendah-diblokir tidak", () => {
    let db = run(buildSeed(), "SEC-01", ENV_REALITY); // tinggi, titik buta
    db = run(db, "SEC-23"); // pencatatan gagal
    db = run(db, "SEC-24", { ...ENV_HYPOTHETICAL, independent: "down" }); // pipeline terputus

    const titles = sec(db, admin(db)).map((n) => n.title);

    expect(titles.some((t) => t.startsWith("TINGGI — "))).toBe(true);
    expect(sec(db, admin(db)).length).toBe(3);

    // Selektor kelayakan: medium dengan hasil A/G tidak layak.
    const low = { severity: "medium", outcome: "A", kind: "single" } as never;

    expect(warrantsNotification(low)).toBe(false);
  });

  it("kampanye multi-tahap menghasilkan satu notifikasi insiden, bukan satu per peristiwa", () => {
    const db = must(runCampaign(buildSeed(), admin(buildSeed()))).db;

    expect(db.securityEvents!.length).toBeGreaterThan(8);
    expect(sec(db, admin(db))).toHaveLength(1);
    expect(sec(db, admin(db))[0]!.body).toContain("Kampanye 7 tahap");
  });

  it("tautan memuat ID insiden yang stabil dan membuka insiden yang tepat", () => {
    let db = run(buildSeed(), "SEC-20");

    db = run(db, "SEC-26");

    for (const n of sec(db, admin(db))) {
      const id = parseSecurityHref(n.href)!;
      const target = resolveDemoTarget(db, admin(db), n.href);

      expect(n.id).toBe(`keamanan:${id}`);
      expect(target.ok).toBe(true);
      if (target.ok) expect(target.label.startsWith(id)).toBe(true);
    }

    expect(new Set(sec(db, admin(db)).map((n) => n.href)).size).toBe(2);
    expect(resolveDemoTarget(db, admin(db), "/security?incident=INC-999")).toMatchObject({ ok: false, reason: "missing" });
  });

  it("lencana menghitung notifikasi belum dibaca dan berubah menurut aksi baca", () => {
    const db0 = buildSeed();
    const base = selectNotifications(db0, admin(db0), TODAY).filter((n) => !n.read).length;
    let db = run(run(db0, "SEC-20"), "SEC-26");

    expect(selectNotifications(db, admin(db), TODAY).filter((n) => !n.read).length).toBe(base + 2);

    const ids = sec(db, admin(db)).map((n) => n.id);

    db = must(setNotificationsRead(db, admin(db), [ids[0]!], true)).db;
    expect(selectNotifications(db, admin(db), TODAY).filter((n) => !n.read).length).toBe(base + 1);
    expect(sec(db, admin(db)).find((n) => n.id === ids[0])!.read).toBe(true);

    db = must(setNotificationsRead(db, admin(db), [ids[0]!], false)).db;
    expect(selectNotifications(db, admin(db), TODAY).filter((n) => !n.read).length).toBe(base + 2);
  });

  it("membaca notifikasi tidak mengakui atau menyelesaikan insiden; mengakui insiden tidak menandai notifikasi dibaca", () => {
    let db = run(run(buildSeed(), "SEC-20"), "SEC-26");
    const [first, second] = [...db.securityIncidents!];
    const keyOf = (id: string) => `keamanan:${id}`;

    db = must(setNotificationsRead(db, admin(db), [keyOf(first!.incidentId), keyOf(second!.incidentId)], true)).db;
    for (const i of db.securityIncidents!) {
      expect(i.status).toBe("new");
      expect(i.acknowledgedAt).toBeNull();
      expect(i.resolvedAt).toBeNull();
    }

    // Kembalikan ke belum dibaca, lalu akui satu insiden: tidak ada notifikasi yang berubah status baca.
    db = must(setNotificationsRead(db, admin(db), [keyOf(first!.incidentId), keyOf(second!.incidentId)], false)).db;
    db = must(transitionIncident(db, admin(db), { incidentId: first!.incidentId, to: "acknowledged" })).db;
    expect(sec(db, admin(db)).every((n) => !n.read)).toBe(true);
    expect(db.notificationReads ?? []).toHaveLength(0);
  });

  it("notifikasi dan status baca bertahan setelah muat ulang (serialisasi) dan konsisten dengan insiden", () => {
    let db = run(buildSeed(), "SEC-20");
    const id = sec(db, admin(db))[0]!.id;

    db = must(setNotificationsRead(db, admin(db), [id], true)).db;

    const reloaded = JSON.parse(JSON.stringify(db)) as DemoDb;
    const [n] = sec(reloaded, admin(reloaded));

    expect(n!.id).toBe(id);
    expect(n!.read).toBe(true);
    expect(reloaded.securityIncidents!.some((i) => `keamanan:${i.incidentId}` === n!.id)).toBe(true);
  });

  it("duplikasi terkendali: menjalankan ulang skenario identik selama insiden terbuka digabung dengan hitungan", () => {
    let db = run(buildSeed(), "SEC-20");

    db = run(db, "SEC-20");
    db = run(db, "SEC-20");
    expect(db.securityIncidents).toHaveLength(3);

    const list = sec(db, admin(db));

    expect(list).toHaveLength(1);
    expect(list[0]!.id).toBe(`keamanan:${db.securityIncidents![0]!.incidentId}`);
    expect(list[0]!.body).toContain("Terulang 3 kali");
    expect(notificationGroups(db)[0]!.members).toHaveLength(3);

    // Skenario atau kondisi berbeda tidak digabung.
    db = run(db, "SEC-20", { ...ENV_HYPOTHETICAL, dbControl: "effective" });
    expect(sec(db, admin(db))).toHaveLength(2);

    // Setelah insiden pertama diselesaikan, pengulangan baru mendapat notifikasi baru.
    const first = db.securityIncidents![0]!.incidentId;

    for (const to of ["investigating", "resolved"] as const) db = must(transitionIncident(db, admin(db), { incidentId: first, to })).db;
    db = run(db, "SEC-20");
    expect(sec(db, admin(db)).length).toBeGreaterThanOrEqual(3);
  });

  it("peran lain tidak menerima atau dapat mengakses notifikasi keamanan (data dan rute)", () => {
    let db = run(run(buildSeed(), "SEC-20"), "SEC-26");
    const id = db.securityIncidents![0]!.incidentId;

    for (const p of db.profiles.filter((x) => x.role !== "super_admin")) {
      const a: Actor = { id: p.id, role: p.role };

      expect(sec(db, a), p.role).toHaveLength(0);
      expect(resolveDemoTarget(db, a, `/security?incident=${id}`), p.role).toMatchObject({ ok: false, reason: "forbidden" });
      // Mencoba menandai baca kunci keamanan: tidak menyimpan apa pun.
      db = must(setNotificationsRead(db, a, [`keamanan:${id}`], true)).db;
    }

    expect((db.notificationReads ?? []).filter((r) => r.key.startsWith("keamanan:"))).toHaveLength(0);
    // Konten rahasia tidak muncul pada daftar peran lain.
    const staff = selectNotifications(db, { id: "demo-staff", role: "staff" }, TODAY);

    expect(JSON.stringify(staff)).not.toMatch(/SIMULATED EVENT|INC-\d+|keamanan/i);
  });

  it("notifikasi biasa tidak terpengaruh", () => {
    const db0 = buildSeed();
    const db = run(run(db0, "SEC-20"), "SEC-26");

    for (const p of db0.profiles) {
      const a: Actor = { id: p.id, role: p.role };
      const before = selectNotifications(db0, a, TODAY);
      const after = selectNotifications(db, a, TODAY).filter((n) => n.kind !== "keamanan");

      expect(after.map((n) => n.id)).toEqual(before.map((n) => n.id));
      expect(after.map((n) => n.read)).toEqual(before.map((n) => n.read));
    }
  });

  it("tidak ada permintaan Supabase atau jaringan pada modul notifikasi keamanan", () => {
    const text = readFileSync(join(process.cwd(), "src/domain/security/notifications.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

    expect(text).not.toMatch(/from\s+["'][^"']*supabase|createClient|fetch\(|XMLHttpRequest|WebSocket|sendBeacon/i);
  });
});
