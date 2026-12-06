import { readFileSync } from "node:fs";
import { join } from "node:path";

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { NotificationDetail } from "@/app/(dashboard)/notifications/notification-detail";
import { buildSeed } from "@/data/demo/seed";
import { setNotificationsRead } from "@/domain/commands/notifications";
import { selectNotifications } from "@/domain/notification-selectors";
import { runScenario } from "@/domain/security/commands";
import type { Actor, DemoDb } from "@/domain/types";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const view = read("src/app/(dashboard)/notifications/notifications-view.tsx");
const TODAY = "2026-11-10";

describe("Kartu notifikasi (semua peran)", () => {
  it("setiap notifikasi adalah kartu individual dengan jarak dan batas sendiri (bukan satu wadah bersama)", () => {
    expect(view).toContain("data-notification-card");
    expect(view).toMatch(/<ul className="space-y-3">/);
    expect(view).toContain("rounded-xl border shadow-sm");
    expect(view).not.toContain("divide-y"); // tidak lagi satu daftar bersekat dalam satu Card
    expect(view).not.toMatch(/<Card className="gap-0 overflow-hidden/);
  });

  it("keadaan ciut hanya memuat judul dan indikator baca; rincian hanya dirender saat kartu dibuka", () => {
    const start = view.indexOf("data-notification-card");
    const card = view.slice(start, view.indexOf("</li>", start));
    const headerEnd = card.indexOf("{open && (");

    expect(headerEnd).toBeGreaterThan(0);

    const collapsed = card.slice(0, headerEnd);

    expect(collapsed).toContain("{n.title}");
    expect(collapsed).toContain("Tandai sudah dibaca"); // indikator baca/belum dibaca yang sudah ada
    for (const forbidden of ["n.body", "n.at", "formatDateTime", "n.category", "Penting", "n.href"]) expect(collapsed, forbidden).not.toContain(forbidden);
    expect(card.slice(headerEnd)).toContain("<NotificationDetail");
  });

  it("rincian memuat deskripsi, waktu, kategori, objek terkait, dan aksi; Ciutkan tersedia", () => {
    const html = renderToStaticMarkup(
      React.createElement(NotificationDetail, {
        id: "p1",
        labelledBy: "t1",
        notification: { id: "x", kind: "tugas-baru", category: "Tugas", title: "Judul", body: "Isi rincian notifikasi", at: "2026-11-10T09:00:00+07:00", href: "/action-items/a1", urgent: true },
        read: false,
        target: { ok: true, href: "/action-items/a1", typeLabel: "Tindak Lanjut", label: "ACT-1 — Uji", context: "Batas waktu 2026-11-12" },
        action: "Perbarui Tugas",
        onCollapse: () => {},
        onToggleRead: () => {},
        onAct: () => {},
      }),
    );

    for (const part of ["Isi rincian notifikasi", "Tugas", "Penting", "Belum dibaca", "Tindak Lanjut: ACT-1 — Uji", "Batas waktu 2026-11-12", "Ciutkan", "Tandai Sudah Dibaca", "Perbarui Tugas"]) expect(html, part).toContain(part);
    expect(html).not.toContain("Lakukan Tindakan"); // label generik tidak dipakai lagi
    expect(html).toContain('role="region"');
    expect(html).not.toContain("aria-modal");
  });

  it("tiap kartu dibuka sendiri-sendiri: status buka per ID, bukan satu bendera untuk semua", () => {
    expect(view).toMatch(/useState<string\[\]>\(\[\]\)/);
    expect(view).toContain("cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]");
    expect(view).toContain("aria-expanded={open}");
    expect(view).toContain("aria-controls={panelId}");
    expect(view).toContain('event.key === "Escape" && open');
  });

  it("tombol pemicu adalah <button> asli (Enter/Spasi bawaan) dan tata letak aman untuk layar sempit", () => {
    expect(view).toMatch(/<button\s+type="button"\s+data-notification-toggle/);
    expect(view).toContain("min-w-0");
    expect(view).toContain("break-words");
    expect(view).not.toMatch(/\bw-\[\d+px\]|min-w-\[\d+px\]/);
    expect(read("src/app/(dashboard)/notifications/notification-detail.tsx")).toContain("break-words");
  });

  it("membuka/menutup tidak mengubah status baca, status insiden, atau data lain; navigasi tetap hanya lewat 'Lakukan Tindakan'", () => {
    const toggleOpen = view.slice(view.indexOf("const toggleOpen"), view.indexOf("const collapse"));

    expect(toggleOpen).not.toMatch(/onSetRead|setReadIds|toggle\(|demo\.|securityIncidents|router/);
    expect(view.match(/router\.push/g)?.length).toBe(1);
    expect(view.indexOf("router.push")).toBeGreaterThan(view.indexOf("function perform"));
    // halaman demo: satu-satunya mutasi adalah status baca; tidak menyentuh insiden
    const page = read("src/app/demo/(app)/notifications/page.tsx");

    expect(page).not.toMatch(/transitionIncident|runScenario|securityIncidents/);
  });

  it("status insiden keamanan tidak berubah karena notifikasinya diperlakukan (dibaca) dan tetap terpisah", () => {
    const db0 = buildSeed();
    const a: Actor = { id: "demo-super-admin", role: "super_admin" };
    const r = runScenario(db0, a, { scenarioId: "SEC-20" });

    if (!r.ok) throw new Error("run");

    const n = selectNotifications(r.db, a, TODAY).find((x) => x.kind === "keamanan")!;
    const before = JSON.stringify(r.db.securityIncidents);

    // "membuka" = tidak ada perintah sama sekali; "membaca" = satu-satunya perintah
    const marked = setNotificationsRead(r.db, a, [n.id], true);

    if (!marked.ok) throw new Error("read");
    expect(JSON.stringify(marked.db.securityIncidents)).toBe(before);
  });

  it("setiap peran yang dapat membuka halaman memakai tampilan kartu yang sama dengan data yang sama", () => {
    const db = buildSeed();

    expect(read("src/app/demo/(app)/notifications/page.tsx")).toContain("NotificationsView");
    expect(read("src/app/(dashboard)/notifications/page.tsx")).toContain("NotificationsView");

    for (const p of db.profiles) {
      const list = selectNotifications(db, { id: p.id, role: p.role }, TODAY);

      for (const n of list) {
        expect(n.title.length, `${p.role} ${n.id}`).toBeGreaterThan(0);
        expect(typeof n.read).toBe("boolean");
      }
    }
  });

  it("status baca tetap benar setelah muat ulang (serialisasi) untuk setiap peran", () => {
    for (const p of buildSeed().profiles) {
      const a: Actor = { id: p.id, role: p.role };
      let db: DemoDb = buildSeed();
      const first = selectNotifications(db, a, TODAY).find((n) => !n.read);

      if (!first) continue;

      const r = setNotificationsRead(db, a, [first.id], true);

      if (!r.ok) throw new Error("read");
      db = JSON.parse(JSON.stringify(r.db)) as DemoDb;
      expect(selectNotifications(db, a, TODAY).find((n) => n.id === first.id)!.read, p.role).toBe(true);
    }
  });
});
