import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createConfirmFlow } from "@/components/feedback/confirm-flow";
import { acknowledgeItem, createFeedbackQueue, pushItem } from "@/components/feedback/feedback-queue";
import { lockBackground, lockScroll, type ElementLike } from "@/components/feedback/modal-lock";
import { saveRoster } from "@/domain/commands/meetings";
import { buildSeed } from "@/data/demo/seed";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

function fakeElement(attrs: Record<string, string> = {}): ElementLike & { attrs: Record<string, string> } {
  const el = { attrs: { ...attrs }, hasAttribute: (n: string) => n in el.attrs, setAttribute: (n: string, v: string) => void (el.attrs[n] = v), removeAttribute: (n: string) => void delete el.attrs[n] };

  return el;
}

describe("feedback queue: sequential, never lost, never auto-dismissed", () => {
  it("shows one message at a time, keeps the next ones waiting, and only an acknowledgement advances", () => {
    const q = createFeedbackQueue();

    expect(q.current()).toBeNull();
    q.push("success", "Rapat berhasil dibuat.");
    q.push("error", "Peserta tidak valid.");
    q.push("info", "Informasi.");
    expect(q.current()?.message).toBe("Rapat berhasil dibuat.");
    expect(q.pending()).toBe(2);
    expect(q.current()?.message).toBe("Rapat berhasil dibuat."); // still the same: nothing dismisses it by itself

    q.acknowledge();
    expect(q.current()).toMatchObject({ tone: "error", message: "Peserta tidak valid." });
    q.acknowledge();
    expect(q.current()?.tone).toBe("info");
    q.acknowledge();
    expect(q.current()).toBeNull();
    expect(q.acknowledge()).toBeNull(); // extra acknowledgement is harmless
  });

  it("the pure reducers used by the React provider behave the same and never overwrite pending items", () => {
    let items = pushItem([], 1, "success", "A");

    items = pushItem(items, 2, "error", "B");
    expect(items.map((i) => i.message)).toEqual(["A", "B"]);
    expect(acknowledgeItem(items).map((i) => i.message)).toEqual(["B"]);
    expect(items).toHaveLength(2); // immutable
  });

  it("has no timers: the overlay can only be closed by the explicit acknowledgement", () => {
    for (const file of ["src/components/feedback/feedback-queue.ts", "src/components/feedback/feedback-modal.tsx", "src/components/feedback/modal-lock.ts"]) {
      expect(read(file), file).not.toMatch(/setTimeout|setInterval/);
    }
  });
});

describe("background blocking and scroll lock", () => {
  it("marks every sibling inert + aria-hidden and restores exactly what it changed (does not undo pre-existing inert)", () => {
    const app = fakeElement();
    const fab = fakeElement();
    const alreadyInert = fakeElement({ inert: "" });
    const restore = lockBackground([app, fab, alreadyInert]);

    for (const el of [app, fab, alreadyInert]) {
      expect(el.hasAttribute("inert")).toBe(true);
      expect(el.attrs["aria-hidden"]).toBe("true");
    }

    restore();
    expect(app.attrs).toEqual({});
    expect(fab.attrs).toEqual({});
    expect(alreadyInert.attrs).toEqual({ inert: "" });
  });

  it("locks and restores document scrolling", () => {
    const doc = { documentElement: { style: { overflow: "" } }, body: { style: { overflow: "auto" } } };
    const unlock = lockScroll(doc);

    expect(doc.documentElement.style.overflow).toBe("hidden");
    expect(doc.body.style.overflow).toBe("hidden");
    unlock();
    expect(doc.documentElement.style.overflow).toBe("");
    expect(doc.body.style.overflow).toBe("auto");
  });
});

describe("feedback overlay component contract (static)", () => {
  const modal = read("src/components/feedback/feedback-modal.tsx");

  it("is centered, uses a dark backdrop, and offers only the explicit Mengerti acknowledgement", () => {
    expect(modal).toContain("fixed inset-0");
    expect(modal).toContain("items-center justify-center");
    expect(modal).toContain("bg-black/60");
    expect(modal).toContain("Mengerti");
    expect(modal).toContain("onClick={onAcknowledge}");
    // the backdrop host has no click handler: clicking outside cannot dismiss
    expect(modal.match(/data-feedback-modal[^>]*>/)![0]).not.toMatch(/onClick|onMouseDown|onPointerDown/);
  });

  it("Escape never dismisses; background keys are swallowed; Tab cannot leave the dialog", () => {
    expect(modal).toContain('event.key === "Escape"');
    const keyHandler = modal.slice(modal.indexOf("const onKey"), modal.indexOf("window.addEventListener"));

    expect(keyHandler).not.toContain("onAcknowledge"); // no key can acknowledge/dismiss

    expect(modal).toContain("event.preventDefault()");
    expect(modal).toContain("event.stopPropagation()");
    expect(modal).toContain('window.addEventListener("keydown", onKey, true)'); // capture phase: runs before any page shortcut
    expect(modal).toContain('event.key === "Tab"');
  });

  it("makes the background genuinely inert, locks scroll, moves focus in and restores it after", () => {
    expect(modal).toContain("lockBackground(siblings)");
    expect(modal).toContain("acquireScrollLock()");
    expect(modal).toContain("buttonRef.current?.focus()");
    expect(modal).toContain("previous.focus()");
    expect(modal).toContain('aria-modal="true"');
  });

  it("uses semantic colours per tone and is readable in both themes (classes that have dark mappings)", () => {
    const css = read("src/app/globals.css");

    for (const tone of ["emerald", "red", "amber", "blue"]) expect(modal).toContain(`border-${tone}-300`);
    for (const cls of ["bg-white", "text-slate-900", "text-slate-700", "text-slate-500"]) expect(css, cls).toContain(`.dark .${cls}`);
  });

  it("Demo and Production shells use the same toast feedback (UI parity); failures stay until closed", () => {
    expect(read("src/app/demo/(app)/layout.tsx")).toContain("<ToastProvider>");
    expect(read("src/app/(dashboard)/layout.tsx")).toContain("<ToastProvider>");
    const toast = read("src/components/feedback/toast-provider.tsx");

    expect(toast).toContain('from "sonner"');
    expect(toast).toMatch(/const sticky = \{ duration: Number\.POSITIVE_INFINITY \}/);
    expect(toast).toContain('toast.error("Tidak berhasil", { ...sticky');
    expect(read("src/components/demo/demo-controller.tsx")).toContain("<FeedbackModal");
  });

  it("navigation, filtering, sorting and searching do not produce mutation feedback", () => {
    const search = read("src/domain/global-search.ts") + read("src/components/layout/search-suggestions.tsx");

    expect(search).not.toMatch(/toast|useToast|FeedbackModal/);
    // opening a notification no longer marks it read at all: only the explicit buttons mutate (and give feedback)
    expect(read("src/app/(dashboard)/notifications/notifications-view.tsx")).not.toContain("markRead");
    expect(read("src/app/demo/(app)/notifications/page.tsx")).not.toContain("useDemoRun");
  });
});

describe("destructive actions: participants and cancellation behaviour", () => {
  it("removing a participant asks for confirmation in Demo Mode (Hapus Peserta) and keeps the old behaviour in the prototype", () => {
    const view = read("src/app/(dashboard)/participants/participants-view.tsx");

    expect(view).toContain("requestRemoveParticipant(row.name)");
    expect(view).toContain('confirmLabel: "Hapus Peserta"');
    expect(view).toMatch(/if \(!onSave\) \{\s*removeParticipant\(name\);/);
    expect(view).toContain("{onSave && confirm.dialog}");
  });

  it("the confirm dialog: Batal is neutral, the action is red, Escape and outside-click cancel, focus is trapped", () => {
    const dialog = read("src/components/feedback/confirm-dialog.tsx");

    expect(dialog).toContain("btn-neutral");
    expect(dialog).toContain("btn-danger");
    expect(dialog).toContain('event.key === "Escape") onCancel()');
    expect(dialog).toContain("event.target === event.currentTarget && onCancel()");
    expect(dialog).toContain('event.key === "Tab"');
  });

  it("cancel, Escape and outside click all map to cancel (no execute); confirm executes once", () => {
    let runs = 0;
    const flow = createConfirmFlow();
    const spec = { title: "t", itemLabel: "i", warning: "w", confirmLabel: "c", execute: () => void (runs += 1) };

    flow.request(spec);
    flow.cancel(); // Batal / Escape / outside click all call cancel()
    expect(runs).toBe(0);
    flow.request(spec);
    expect(flow.confirm()).toBe(true);
    expect(flow.confirm()).toBe(false);
    expect(runs).toBe(1);
  });

  it("existing authorization still rejects roster changes by someone who cannot manage and is not a participant", () => {
    const db = buildSeed();
    const outsider = { id: "demo-kepala-divisi", role: "kepala_divisi" as const };
    const result = saveRoster(db, outsider, "mtg-203", db.participants.filter((p) => p.meetingId === "mtg-203").map((p) => ({ userId: p.userId, attendanceStatus: "Hadir", absenceNote: "" })));

    expect(result.ok).toBe(false);
  });
});

describe("header logo", () => {
  const css = read("src/app/globals.css");

  it("has no separate background container in light or dark mode, and the artwork component is untouched", () => {
    const rule = css.slice(css.indexOf("/* Logo di header"));
    const block = rule.slice(rule.indexOf("{"), rule.indexOf("}") + 1);

    expect(block).toContain("filter: drop-shadow"); // only a thin light edge on dark
    expect(block).not.toMatch(/background|box-shadow|padding|border-radius|overflow/);
    expect(css).not.toMatch(/\[role="img"\]\[aria-label="Yuk Peduli"\]\s*\{[^}]*background-color/);

    const logo = read("src/components/brand-logo.tsx");

    expect(logo).toContain("canvasW: 300");
    expect(logo).toContain("aspectRatio");
    expect(logo).toContain("/yuk-peduli-logo.png");
    expect(read("src/components/layout/app-header.tsx")).toContain("<BrandLogo");
  });
});

describe("daftar peserta: akses pengelola (Mode Demo)", () => {
  it("menyembunyikan hapus/tambah peserta bagi non-pengelola dan menjaga perilaku produksi", () => {
    const view = read("src/app/(dashboard)/participants/participants-view.tsx");

    expect(view).toContain("export type RosterAccess");
    expect(view).toContain("const manage = access ? access.canManage(meetingId) : true"); // tanpa access = perilaku lama
    expect(view).toMatch(/\{manage \? \(\s*<button[\s\S]*?requestRemoveParticipant/);
    expect(view).toMatch(/\{manage \? \(\s*<div className="flex flex-wrap items-center gap-2">\s*<label htmlFor="add-participant"/);
    expect(view).toContain("row.name === access?.selfName");

    const page = read("src/app/demo/(app)/participants/page.tsx");

    expect(page).toContain("canManageMeeting(db, session.actor, rec)");
    expect(page).toContain("access={access}");
  });
});
