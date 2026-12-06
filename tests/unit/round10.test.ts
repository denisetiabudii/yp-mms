import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createScrollLockManager, insideScrollableModal, isScrollKey, type ScrollEnv } from "@/components/feedback/scroll-lock";
import { setNotificationsRead } from "@/domain/commands/notifications";
import { resolveDemoTarget } from "@/domain/notification-target";
import { selectNotifications } from "@/domain/notification-selectors";
import { buildSeed } from "@/data/demo/seed";
import { buildPrintHtml, escapeHtml, printOrientation } from "@/lib/print-document";
import { parseNotificationHref, prototypeResolver } from "@/lib/notification-target";
import type { Actor, DemoDb } from "@/domain/types";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const actorOf = (db: DemoDb, id: string): Actor => ({ id, role: db.profiles.find((p) => p.id === id)!.role });

/* ------------------------------------------------------------------ 2. scroll lock */

type Listener = (event: { type: string; key?: string; target: unknown; preventDefault: () => void }) => void;

function fakeEnv() {
  const listeners = new Map<string, Listener[]>();
  const box = () => ({ style: { overflow: "", paddingRight: "", overscrollBehavior: "" } });
  const main = box();
  const env = {
    doc: { documentElement: { ...box(), clientWidth: 985 }, body: box(), querySelectorAll: () => [main] },
    win: {
      scrollX: 0,
      scrollY: 320,
      innerWidth: 1000,
      scrolledTo: null as null | [number, number],
      scrollTo(x: number, y: number) {
        this.scrolledTo = [x, y];
      },
      addEventListener(type: string, listener: Listener) {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
      removeEventListener(type: string, listener: Listener) {
        listeners.set(type, (listeners.get(type) ?? []).filter((l) => l !== listener));
      },
    },
  };
  const fire = (type: string, init: { key?: string; target?: unknown } = {}) => {
    let prevented = false;

    for (const l of listeners.get(type) ?? []) l({ type, key: init.key, target: init.target ?? {}, preventDefault: () => void (prevented = true) });

    return prevented;
  };

  return { env: env as unknown as ScrollEnv & typeof env, fire, main, listeners };
}

describe("scroll lock: every blocking modal freezes the page and everything scrollable inside it", () => {
  it("locks document + app scroll container, compensates the scrollbar, and restores everything (incl. scroll position)", () => {
    const { env, main } = fakeEnv();
    const lock = createScrollLockManager(env);
    const release = lock.acquire();

    expect(env.doc.documentElement.style.overflow).toBe("hidden");
    expect(env.doc.body.style.overflow).toBe("hidden");
    expect(main.style.overflow).toBe("hidden"); // nested scroll container (main) is locked too
    expect(env.doc.body.style.paddingRight).toContain("15px"); // 1000 - 985: no layout shift when the scrollbar disappears
    release();
    expect(env.doc.documentElement.style.overflow).toBe("");
    expect(env.doc.body.style.overflow).toBe("");
    expect(env.doc.body.style.paddingRight).toBe("");
    expect(main.style.overflow).toBe("");
    expect(env.win.scrolledTo).toEqual([0, 320]);
  });

  it("blocks wheel/trackpad and touch scrolling outside the modal card, but lets a scrollable card scroll", () => {
    const { env, fire } = fakeEnv();
    const lock = createScrollLockManager(env);
    const release = lock.acquire();
    const inCard = { closest: () => ({ scrollHeight: 900, clientHeight: 400 }) };
    const inShortCard = { closest: () => ({ scrollHeight: 300, clientHeight: 400 }) };

    expect(fire("wheel")).toBe(true); // backdrop / background
    expect(fire("touchmove")).toBe(true);
    expect(fire("wheel", { target: inShortCard })).toBe(true); // a card that does not overflow must not chain scroll to the page
    expect(fire("wheel", { target: inCard })).toBe(false); // an overflowing card keeps its own scroll
    release();
    expect(fire("wheel")).toBe(false); // nothing is blocked after release
  });

  it("blocks keyboard scrolling (arrows, PageUp/Down, Home/End, Space on the page) but not Space/Enter on a button", () => {
    expect(["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].every((k) => isScrollKey(k, { tagName: "BUTTON" }))).toBe(true);
    expect(isScrollKey(" ", { tagName: "BODY" })).toBe(true);
    expect(isScrollKey(" ", { tagName: "BUTTON" })).toBe(false);
    expect(isScrollKey("Enter", { tagName: "BODY" })).toBe(false);
    expect(insideScrollableModal(null)).toBe(false);

    const { env, fire } = fakeEnv();
    const release = createScrollLockManager(env).acquire();

    expect(fire("keydown", { key: "PageDown" })).toBe(true);
    release();
  });

  it("is reference counted: queued/stacked modals never release the lock early", () => {
    const { env, listeners } = fakeEnv();
    const lock = createScrollLockManager(env);
    const first = lock.acquire();
    const second = lock.acquire(); // e.g. a confirmation dialog followed by the feedback modal

    first();
    expect(lock.active).toBe(1);
    expect(env.doc.body.style.overflow).toBe("hidden");
    expect((listeners.get("wheel") ?? []).length).toBe(1);
    first(); // releasing twice is harmless
    expect(lock.active).toBe(1);
    second();
    expect(lock.active).toBe(0);
    expect(env.doc.body.style.overflow).toBe("");
    expect((listeners.get("wheel") ?? []).length).toBe(0);
  });

  it("is used by every blocking modal (feedback, confirmation) and the feedback queue keeps one continuous lock", () => {
    for (const f of ["src/components/feedback/feedback-modal.tsx", "src/components/feedback/confirm-dialog.tsx"]) {
      expect(read(f), f).toContain("acquireScrollLock()");
      expect(read(f), f).toContain("unlockScroll()");
    }

    const modal = read("src/components/feedback/feedback-modal.tsx");

    expect(modal).toContain("}, [open]"); // effect keyed on open: a queued next item keeps the same lock
    expect(modal).toContain("touch-none");
    expect(modal).toContain("overscroll-contain");
  });
});

/* ------------------------------------------------------------------ 3. notifications */

describe("notification expandable-card workflow", () => {
  const view = read("src/app/(dashboard)/notifications/notifications-view.tsx");
  const detail = read("src/app/(dashboard)/notifications/notification-detail.tsx");

  it("clicking a notification card expands its detail inline and does not navigate or mark it read", () => {
    expect(view).toContain("toggleOpen(n.id)");
    expect(view).toContain("aria-expanded={open}");
    expect(view).not.toMatch(/<Link/); // the row is no longer a link
    expect(view).not.toContain("markRead");
    // the only navigation in the whole view is inside perform(), after the explicit button
    expect(view.match(/router\.push/g)?.length).toBe(1);
    expect(view.indexOf("router.push")).toBeGreaterThan(view.indexOf("function perform"));
    expect(view).toContain("onAct={() => perform(n)}");
  });

  it("offers the specified Indonesian actions; no redundant mark-as-read for read items; related action only for valid targets", () => {
    expect(detail).toContain("Tandai Sudah Dibaca");
    expect(detail).toContain("Tandai Belum Dibaca");
    expect(detail).not.toContain("Lakukan Tindakan"); // tindakan memakai label spesifik dari matriks (lib/notification-actions)
    expect(detail).toMatch(/read \? "Tandai Belum Dibaca" : "Tandai Sudah Dibaca"/);
    expect(detail).toMatch(/\{target\.ok && action && \(\s*<button[\s\S]*?\{action\}/); // tombol hanya bila ada tindakan bermakna dan tujuan sah
    expect(detail).toContain("Ciutkan");
    expect(detail).not.toContain('aria-modal'); // inline, not a modal
    expect(view).toContain("Escape");
  });

  it("revalidates access at click time and explains an unavailable target instead of navigating", () => {
    const perform = view.slice(view.indexOf("function perform"), view.indexOf("function perform") + 700);

    expect(perform).toContain("resolveTarget(n.href)");
    expect(perform).toContain("toast.error");
    expect(perform).toContain("Data terkait sudah tidak tersedia");
  });

  it("demo page: explicit mutations only, exact Indonesian feedback, no feedback for opening/closing", () => {
    const page = read("src/app/demo/(app)/notifications/page.tsx");

    expect(page).toContain("Notifikasi berhasil ditandai sudah dibaca.");
    expect(page).toContain("Notifikasi berhasil ditandai belum dibaca.");
    expect(page).toContain("Semua notifikasi berhasil ditandai sudah dibaca.");
    expect(page).toContain("Gagal memperbarui status notifikasi.");
    expect(page).toContain("resolveTarget");
  });

  it("target resolver: parses links, authorizes with the existing policy, and never leaks restricted details", () => {
    expect(parseNotificationHref("/meetings/mtg-1")).toEqual({ type: "meeting", id: "mtg-1" });
    expect(parseNotificationHref("/action-items/act-1")).toEqual({ type: "action", id: "act-1" });
    expect(parseNotificationHref("https://evil.example/x")).toBeNull();
    expect(parseNotificationHref("/users/usr-1")).toBeNull();
    expect(prototypeResolver("/minutes/mtg-1").ok).toBe(true);
    expect(prototypeResolver("javascript:alert(1)").ok).toBe(false);

    const db = buildSeed();
    const manager = actorOf(db, "demo-manager");
    const mine = selectNotifications(db, manager, "2026-11-10");

    expect(mine.length).toBeGreaterThan(0);
    // every notification the user can see resolves to a visible target (meeting / minutes / action)
    for (const n of mine) expect(resolveDemoTarget(db, manager, n.href).ok, n.href).toBe(true);

    // a meeting the user cannot see: only a generic message, no title/context
    const outsider = actorOf(db, "demo-kepala-divisi");
    const hidden = resolveDemoTarget(db, outsider, "/meetings/mtg-203");

    if (!hidden.ok) {
      expect(hidden.reason).toBe("forbidden");
      expect(JSON.stringify(hidden)).not.toMatch(/Koordinasi|Penyaluran/);
    }

    expect(resolveDemoTarget(db, manager, "/meetings/does-not-exist")).toMatchObject({ ok: false, reason: "missing" });
    expect(resolveDemoTarget(db, manager, "/action-items/nope")).toMatchObject({ ok: false, reason: "missing" });
    expect(resolveDemoTarget(db, manager, "/anything-else")).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("mark read / unread update the unread count, and only the owner's notifications are touched", () => {
    const db = buildSeed();
    const manager = actorOf(db, "demo-manager");
    const before = selectNotifications(db, manager, "2026-11-10");
    const target = before.find((n) => !n.read)!;
    const marked = setNotificationsRead(db, manager, [target.id], true);

    if (!marked.ok) throw new Error("expected ok");

    const after = selectNotifications(marked.db, manager, "2026-11-10");

    expect(after.filter((n) => !n.read).length).toBe(before.filter((n) => !n.read).length - 1);
    expect(marked.data.changed).toBe(1);

    const back = setNotificationsRead(marked.db, manager, [target.id], false);

    if (!back.ok) throw new Error("expected ok");
    expect(selectNotifications(back.db, manager, "2026-11-10").filter((n) => !n.read).length).toBe(before.filter((n) => !n.read).length);

    // another user's stored notification id is ignored (changed = 0)
    const theirs = db.notifications.find((n) => n.recipientId !== manager.id)!;
    const ignored = setNotificationsRead(db, manager, [theirs.id], true);

    expect(ignored.ok && ignored.data.changed).toBe(0);
  });
});

/* ------------------------------------------------------------------ 1. print */

describe("print / PDF output", () => {
  const css = read("src/app/globals.css");
  const print = css.slice(css.indexOf("@media print"));

  it("removes the application chrome and keeps only the document", () => {
    for (const hidden of [".fixed", '[data-slot="sidebar"]', '[data-slot="sidebar-gap"]', '[data-slot="sidebar-container"]', '[data-sidebar="trigger"]', "[data-feedback-modal]", '[role="dialog"]']) expect(print, hidden).toContain(hidden);
    expect(print).toMatch(/\.fixed,[\s\S]*display: none !important/);
    expect(read("src/components/layout/app-header.tsx")).toMatch(/<header className="fixed /); // the header is `fixed`, covered by the rule above
    expect(read("src/components/demo/demo-banner.tsx")).toContain("fixed");
    expect(read("src/components/demo/demo-controller.tsx")).toContain("print:hidden");
  });

  it("uses a white page, dark text, A4 margins, page numbers, repeated table headers and unsplit rows", () => {
    expect(print).toContain("size: A4 portrait");
    expect(print).toContain("color-scheme: light !important");
    expect(print).toContain("background: #fff !important");
    expect(print).toContain("counter(page)");
    expect(print).toContain("thead { display: table-header-group; }");
    expect(print).toMatch(/tr, img, figure \{ break-inside: avoid/);
    expect(print).toContain("field-sizing: content"); // form fields print as full text (never clipped)
    expect(print).toContain("break-after: avoid"); // headings stay with their content
  });

  it("forces light colours for printing even in dark mode, then restores the screen theme", () => {
    const sync = read("src/components/theme/theme-switcher.tsx");

    expect(sync).toContain('"beforeprint"');
    expect(sync).toContain('"afterprint"');
    expect(sync).toContain('classList.remove("dark")');
    expect(sync).toContain('classList.add("dark")');
  });

  it("report print document: only the document, escaped, header repeats, orientation follows the table width", () => {
    const html = buildPrintHtml({ title: "Laporan <b>X</b>", subtitle: "Periode & unit", columns: ["A", "B", "C", "D", "E", "F"], rows: [["<script>alert(1)</script>", "1", "2", "3", "4", "5"]], printedOn: "10 Nov 2026" });

    expect(html).toContain("size: A4 landscape"); // 6 columns -> landscape
    expect(printOrientation(3)).toBe("portrait");
    expect(printOrientation(12)).toBe("landscape");
    expect(html).toContain("thead { display: table-header-group; }");
    expect(html).toContain("break-inside: avoid");
    expect(html).toContain("counter(page)");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("Laporan &lt;b&gt;X&lt;/b&gt;");
    expect(html).toContain("Dicetak pada 10 Nov 2026");
    expect(html).not.toMatch(/<header|<nav|sidebar/i); // no application chrome; the official letterhead is a div, not the app header
    expect(html).toContain("Yuk Peduli Grup");
    expect(html).not.toContain("<img"); // no logo URL was given: text-only letterhead
    expect(escapeHtml(`"'&<>`)).toBe("&quot;&#39;&amp;&lt;&gt;");
    expect(read("src/app/(dashboard)/reports/reports-view.tsx")).toContain("buildPrintHtml(");
  });
});

/* ------------------------------------------------------------------ 4. language */

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);

    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

describe("Bahasa Indonesia consistency of user-facing text", () => {
  const files = walk("src");
  const all = files.map((f) => ({ f, text: readFileSync(f, "utf8") }));

  it("no English term variants remain in user-facing strings for the unified vocabulary", () => {
    const banned: [RegExp, string][] = [
      [/["'`>][^"'`<>{}\n]*\bAction [Ii]tems?\b[^"'`<>{}\n]*["'`<]/, "Action Item -> Tindak Lanjut"],
      [/>\s*Dashboard\s*</, "Dashboard -> Dasbor"],
      [/["'`]Menunggu Review["'`]/, "Menunggu Review -> Menunggu Tinjauan"],
      [/["'`]Draft["'`]/, "Draft -> Draf"],
      [/aria-label="Filter /, "Filter -> Saring"],
      [/>\s*Role\s*</, "Role -> Peran"],
      [/>\s*Deadline\s*</, "Deadline -> Batas Waktu"],
    ];

    for (const { f, text } of all) {
      if (f.includes("data") && f.includes("seed")) continue;

      for (const [rx, why] of banned) {
        const hit = text.split(/\r?\n/).find((line) => rx.test(line) && !/objectType|audit\(|^const AUDIT_TERMS|^\s*"Action item",\s*$|^\s*(\/\/|\*)/.test(line));

        expect(hit, `${f}: ${why}`).toBeUndefined();
      }
    }
  });

  it("uses the agreed vocabulary", () => {
    expect(read("src/app/(dashboard)/dashboard/dashboard-view.tsx")).toContain(">Dasbor<");
    expect(read("src/components/layout/app-sidebar.tsx")).toContain('title: "Dasbor"');
    expect(read("src/app/(dashboard)/action-items/new/new-action-item-view.tsx")).toContain("Simpan Tindak Lanjut");
    expect(read("src/lib/meetings.ts")).toContain("Menunggu Tinjauan");
    expect(read("src/lib/notifications.ts")).toContain("Batas waktu mendekat");
    expect(read("src/components/ui/sheet.tsx")).toContain(">Tutup<");
  });

  it("generated messages (domain commands + notifications) are Indonesian", () => {
    const db = buildSeed();
    const manager = actorOf(db, "demo-manager");

    for (const n of selectNotifications(db, manager, "2026-11-10")) {
      expect(`${n.title} ${n.body}`, n.id).not.toMatch(/\b(deadline|action item|review|draft|overdue|pending)\b/i);
    }
  });

  it("keeps product, organisation and technical identifiers untouched", () => {
    expect(read("src/app/layout.tsx")).toContain("YP-MMS | Meeting Management System"); // official product name
    expect(read("src/app/login/login-form.tsx")).toContain("Yuk Peduli Meeting Management System");
    expect(read("src/lib/audit.ts")).toContain('"Ubah role"'); // stored audit action key (existing audit_logs rows)
    expect(read("src/lib/audit.ts")).toContain('"Ubah role": "Ubah peran"'); // ...displayed in Indonesian
    expect(read("src/lib/auth/session.ts")).toContain("full_name, role, is_active"); // database columns
    expect(read("src/domain/commands/actions.ts")).toContain('objectType: "Action item"'); // stored audit object type
    expect(read("src/lib/users-db.ts")).toContain("Dashboard Supabase"); // third-party product name
  });
});

describe("report print document letterhead", () => {
  const input = { title: "Laporan", subtitle: "Periode", columns: ["A"], rows: [["1"]] };

  it("shows the official logo, cropped like the application logo, only for an http(s) URL", () => {
    const html = buildPrintHtml({ ...input, logoUrl: "https://app.example/yuk-peduli-logo.png" });

    expect(html).toContain('<img src="https://app.example/yuk-peduli-logo.png"');
    expect(html).toContain("aspect-ratio: 174 / 100");
    expect(html).toContain("left:-22.413793103448278%");
    for (const bad of ["javascript:alert(1)", 'https://x/"><script>1</script>', "data:image/png;base64,AAAA", "//evil.example/x.png", "/relative.png"]) expect(buildPrintHtml({ ...input, logoUrl: bad }), bad).not.toContain("<img");
  });

  it("the report window waits for the logo before printing", () => {
    const view = readFileSync(join(process.cwd(), "src/app/(dashboard)/reports/reports-view.tsx"), "utf8");

    expect(view).toContain("logoUrl: `${window.location.origin}/yuk-peduli-logo.png`");
    expect(view).toMatch(/addEventListener\("load"/);
  });
});

describe("print stylesheet never forces framed boxes to stay whole", () => {
  it("has no break-inside: avoid on bordered boxes or marked blocks (measured: it left a near-blank page in a long minute)", () => {
    const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
    const printBlock = css.slice(css.indexOf("@media print"));

    expect(printBlock).not.toMatch(/\.rounded-lg\.border[^{]*\{[^}]*break-inside:\s*avoid/);
    expect(printBlock).not.toMatch(/\[data-print-block\][^{]*\{[^}]*break-inside:\s*avoid/);
    expect(printBlock).toMatch(/tr,\s*img,\s*figure\s*\{[^}]*break-inside:\s*avoid/); // table rows and images are still kept whole
  });
});
