import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createFeedbackRunner, DUPLICATE_WINDOW_MS, type ToastLike } from "@/components/demo/action-feedback";
import { createConfirmFlow } from "@/components/feedback/confirm-flow";
import { cancelAction } from "@/domain/commands/actions";
import { advanceMeeting, cancelMeeting, createMeeting, grantMeetingAccess, revokeMeetingAccess, saveRoster, type MeetingInput } from "@/domain/commands/meetings";
import { setUserActive, setUserAssignments, setUserRole } from "@/domain/commands/admin";
import { setNotificationsRead } from "@/domain/commands/notifications";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";
import { buildSeed as seedWithApprovals } from "@/data/demo/seed";

/** Uji ini memeriksa aturan perintahnya sendiri; penegakan persetujuan administrasi (M62) dimatikan dan diuji di demo-scoped-admin.test.ts. */
const buildSeed = (): ReturnType<typeof seedWithApprovals> => ({ ...seedWithApprovals(), approvalsOff: true });

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

function fakeToast() {
  const log: { tone: "success" | "error"; message: string }[] = [];
  const toast: ToastLike = { success: (message) => log.push({ tone: "success", message }), error: (message) => log.push({ tone: "error", message }) };

  return { toast, log };
}

/** Peniru store demo: perintah diterapkan hanya bila berhasil (sama seperti store sungguhan). */
function harness() {
  let db: DemoDb = buildSeed();
  const { toast, log } = fakeToast();
  let clock = 1_000_000;
  const runner = createFeedbackRunner(toast, () => clock);
  const actorOf = (id: string): Actor => ({ id, role: db.profiles.find((p) => p.id === id)!.role });
  let calls = 0;
  const act = <T,>(userId: string, command: (d: DemoDb, a: Actor) => CommandResult<T>, success: string, dedupeKey?: string) =>
    runner.run(
      () => {
        calls += 1;

        const result = command(db, actorOf(userId));

        if (result.ok) db = result.db;

        return result;
      },
      { success, dedupeKey },
    );

  return { act, log, get db() { return db; }, get calls() { return calls; }, advance: (ms: number) => { clock += ms; } };
}

const meetingInput: MeetingInput = { title: "UJI Umpan Balik", purpose: "", meetingTypeId: "koordinasi", orgNodeId: "laz-program", classification: "internal", mode: "luring", location: "Ruang A", meetingUrl: "", date: "2026-11-20", startTime: "09:00", endTime: "10:00", endMode: "fixed", leaderId: "demo-pimpinan", notetakerId: "demo-notulis", participantIds: ["demo-staff"], agenda: [{ topic: "Pembukaan", ownerId: null, durationMinutes: null }] };

describe("success feedback: exactly one toast, only after the operation succeeded", () => {
  it("shows one success toast for a successful mutation and the state really changed", () => {
    const h = harness();
    const before = h.db.meetings.length;
    const result = h.act("demo-manager", (d, a) => createMeeting(d, a, meetingInput), "Rapat berhasil dibuat.");

    expect(result.ok).toBe(true);
    expect(h.db.meetings.length).toBe(before + 1);
    expect(h.log).toEqual([{ tone: "success", message: "Rapat berhasil dibuat." }]);
  });

  it("every reviewed mutation reports success with its own message and changes state (create/update/cancel/start/finish/roster/access/notifications/users/org)", () => {
    const h = harness();
    const created = h.act("demo-manager", (d, a) => createMeeting(d, a, meetingInput), "Rapat berhasil dibuat.");

    if (!created.ok) throw new Error("setup");

    const id = created.data.meetingId;

    expect(h.act("demo-manager", (d, a) => advanceMeeting(d, a, id, "berlangsung"), "Rapat berhasil dimulai.").ok).toBe(true);
    expect(h.act("demo-manager", (d, a) => advanceMeeting(d, a, id, "selesai"), "Rapat berhasil diselesaikan.").ok).toBe(true);
    expect(h.act("demo-manager", (d, a) => saveRoster(d, a, id, h.db.participants.filter((p) => p.meetingId === id).map((p) => ({ userId: p.userId, attendanceStatus: "Hadir", absenceNote: "" }))), "Daftar peserta dan kehadiran berhasil disimpan.").ok).toBe(true);
    expect(h.act("demo-direktur", (d, a) => grantMeetingAccess(d, a, "mtg-103", "demo-staff", "uji"), "Izin akses berhasil diberikan.").ok).toBe(true);
    expect(h.act("demo-direktur", (d, a) => revokeMeetingAccess(d, a, "mtg-103", "demo-staff"), "Izin akses berhasil dicabut.").ok).toBe(true);

    const ids = h.db.notifications.filter((n) => n.recipientId === "demo-staff").map((n) => n.id);

    expect(h.act("demo-staff", (d, a) => setNotificationsRead(d, a, ids, true), "Notifikasi berhasil ditandai sudah dibaca.").ok).toBe(true);
    expect(h.act("demo-super-admin", (d, a) => setUserRole(d, a, "demo-staff", "super_admin"), "Role berhasil diperbarui.").ok).toBe(true);
    expect(h.act("demo-super-admin", (d, a) => setUserAssignments(d, a, "demo-staff", [{ orgNodeId: "laz-program", positionId: "pos-staff" }]), "Penugasan berhasil ditambahkan.").ok).toBe(true);
    expect(h.act("demo-manager", (d, a) => cancelMeeting(d, a, "mtg-214", "Narasumber berhalangan"), "Rapat berhasil dibatalkan.").ok).toBe(true);

    expect(h.log.every((l) => l.tone === "success")).toBe(true);
    expect(h.log).toHaveLength(10);
    expect(new Set(h.log.map((l) => l.message)).size).toBe(10); // each action has its own clear message
    expect(h.log.every((l) => /berhasil/.test(l.message))).toBe(true);
  });

  it("a failed mutation never shows a success toast: one error toast with the command's message, and data untouched", () => {
    const h = harness();
    const snapshot = JSON.stringify(h.db);
    const result = h.act("demo-staff", (d, a) => createMeeting(d, a, meetingInput), "Rapat berhasil dibuat.");

    expect(result.ok).toBe(false);
    expect(JSON.stringify(h.db)).toBe(snapshot);
    expect(h.log).toHaveLength(1);
    expect(h.log[0].tone).toBe("error");
    expect(h.log[0].message.length).toBeGreaterThan(5);
    expect(h.log.some((l) => l.tone === "success")).toBe(false);

    const invalid = h.act("demo-manager", (d, a) => createMeeting(d, a, { ...meetingInput, title: "" }), "Rapat berhasil dibuat.");

    expect(invalid.ok).toBe(false);
    expect(h.log.filter((l) => l.tone === "success")).toEqual([]);
    expect(h.log).toHaveLength(2);
  });
});

describe("duplicate submissions", () => {
  it("a repeated identical submission inside the window runs the command once and shows one toast; after the window it runs again", () => {
    const h = harness();
    const first = h.act("demo-manager", (d, a) => createMeeting(d, a, meetingInput), "Rapat berhasil dibuat.", "create:UJI");
    const second = h.act("demo-manager", (d, a) => createMeeting(d, a, meetingInput), "Rapat berhasil dibuat.", "create:UJI");

    expect(h.calls).toBe(1);
    expect(h.db.meetings.filter((m) => m.title === "UJI Umpan Balik")).toHaveLength(1);
    expect(h.log).toHaveLength(1);
    expect(second).toBe(first);

    h.advance(DUPLICATE_WINDOW_MS + 1);
    h.act("demo-manager", (d, a) => createMeeting(d, a, { ...meetingInput, title: "UJI Kedua" }), "Rapat berhasil dibuat.", "create:UJI");
    expect(h.calls).toBe(2);
  });

  it("different keys are independent", () => {
    const h = harness();

    h.act("demo-manager", (d, a) => createMeeting(d, a, meetingInput), "Rapat berhasil dibuat.", "a");
    h.act("demo-manager", (d, a) => createMeeting(d, a, { ...meetingInput, title: "UJI B" }), "Rapat berhasil dibuat.", "b");
    expect(h.calls).toBe(2);
    expect(h.log).toHaveLength(2);
  });
});

describe("destructive actions require confirmation", () => {
  function setup() {
    const h = harness();
    const flow = createConfirmFlow();
    const target = "demo-notulis"; // an active user that may be deactivated
    const request = () =>
      flow.request({
        title: "Nonaktifkan akun ini?",
        itemLabel: "Demo Notulis",
        warning: "Akun tidak dapat masuk.",
        confirmLabel: "Ya, nonaktifkan",
        execute: () => h.act("demo-super-admin", (d, a) => setUserActive(d, a, target, false), "Akun Demo Notulis berhasil dinonaktifkan.", `active:${target}`),
      });

    return { h, flow, request, target };
  }

  it("does not execute before confirmation (requesting only opens the dialog)", () => {
    const { h, flow, request, target } = setup();

    request();
    expect(flow.pending()).not.toBeNull();
    expect(h.calls).toBe(0);
    expect(h.db.profiles.find((p) => p.id === target)!.isActive).toBe(true);
    expect(h.log).toEqual([]);
  });

  it("cancelling preserves the original data and shows no toast", () => {
    const { h, flow, request, target } = setup();
    const before = JSON.stringify(h.db);

    request();
    flow.cancel();
    expect(flow.pending()).toBeNull();
    expect(flow.confirm()).toBe(false); // nothing to confirm after cancelling
    expect(JSON.stringify(h.db)).toBe(before);
    expect(h.db.profiles.find((p) => p.id === target)!.isActive).toBe(true);
    expect(h.log).toEqual([]);
  });

  it("confirming executes the existing operation once and shows exactly one success toast (double confirm is ignored)", () => {
    const { h, flow, request, target } = setup();

    request();
    expect(flow.confirm()).toBe(true);
    expect(flow.confirm()).toBe(false);
    expect(h.calls).toBe(1);
    expect(h.db.profiles.find((p) => p.id === target)!.isActive).toBe(false);
    expect(h.log).toEqual([{ tone: "success", message: "Akun Demo Notulis berhasil dinonaktifkan." }]);
  });

  it("a confirmed deletion that fails shows an error toast and no success toast; data unchanged", () => {
    const h = harness();
    const flow = createConfirmFlow();
    const before = JSON.stringify(h.db);

    // the only Super Admin cannot be deactivated (protected by the existing command)
    flow.request({ title: "Nonaktifkan akun ini?", itemLabel: "Demo Super Admin", warning: "-", confirmLabel: "Ya, nonaktifkan", execute: () => h.act("demo-super-admin", (d, a) => setUserActive(d, a, "demo-super-admin", false), "Akun berhasil dinonaktifkan.") });
    flow.confirm();
    expect(h.log).toHaveLength(1);
    expect(h.log[0].tone).toBe("error");
    expect(JSON.stringify(h.db)).toBe(before);
  });

  it("cancelling an action item after confirmation uses the existing command and reports once", () => {
    const h = harness();
    const flow = createConfirmFlow();
    const open = h.db.actions.find((a) => a.status === "belum_dimulai")!;

    flow.request({ title: "Batalkan action item ini?", itemLabel: open.title, warning: "-", confirmLabel: "Ya, batalkan action item", execute: () => h.act(open.verifierId, (d, a) => cancelAction(d, a, open.id, "Tidak diperlukan lagi"), "Action Item berhasil dibatalkan.") });
    expect(h.db.actions.find((a) => a.id === open.id)!.status).toBe("belum_dimulai");
    flow.confirm();
    expect(h.db.actions.find((a) => a.id === open.id)!.status).toBe("dibatalkan");
    expect(h.log).toEqual([{ tone: "success", message: "Action Item berhasil dibatalkan." }]);
  });
});

describe("coverage of the Demo Mode action surface (static)", () => {
  const walk = (dir: string): string[] => readdirSync(join(root, dir)).flatMap((f) => (statSync(join(root, dir, f)).isDirectory() ? walk(`${dir}/${f}`) : [`${dir}/${f}`]));
  const demoFiles = [...walk("src/app/demo"), ...walk("src/components/demo")].filter((f) => /\.tsx?$/.test(f));

  it("every demo mutation goes through the shared feedback hook (no direct useDemoRun in pages, no ad-hoc report messages)", () => {
    for (const f of demoFiles) {
      if (f.endsWith("use-demo.ts") || f.endsWith("use-demo-action.ts")) continue;
      // These two pages only bind commands for the shared editors (MinuteEditor / ActionDetail), which show the toast themselves.
      if (f.endsWith("minutes/[id]/page.tsx") || f.endsWith("action-items/[id]/page.tsx")) continue;

      expect(read(f), f).not.toMatch(/useDemoRun\(\)/);
      expect(read(f), f).not.toMatch(/function report\(/);
    }
  });

  it("every success message passed to the hook is explicit Indonesian feedback describing the action", () => {
    for (const f of demoFiles) {
      const text = read(f);

      for (const m of text.matchAll(/success: ("([^"]+)"|`([^`]+)`)/g)) expect(m[2] ?? m[3], f).toMatch(/berhasil/);
    }

    for (const m of read("src/app/demo/(app)/users/page.tsx").matchAll(/(?:run\([^\n]*?,\s*)("[^"]+"|`[^`]+`)(?=,|\))/g)) expect(m[1]).toMatch(/berhasil|Perubahan/);
  });

  it("destructive demo actions open a confirmation dialog first", () => {
    const users = read("src/app/demo/(app)/users/page.tsx");
    const org = read("src/app/demo/(app)/organization/page.tsx");
    const extras = read("src/components/demo/demo-meeting-extras.tsx");
    const action = read("src/components/actions/action-detail.tsx");

    expect(users).toContain("Nonaktifkan akun ini?");
    expect(users).toContain("Hapus penugasan ini?");
    expect(org).toMatch(/Nonaktifkan \$\{KIND_LABEL/);
    expect(extras).toContain("Cabut izin akses rapat?");
    expect(action).toMatch(/setConfirmCancel\(true\)/);
    expect(action).toContain("<ConfirmDialog");

    // the destructive command is only reachable from inside a confirm execute callback
    for (const [text, call] of [[users, "setUserActive(d, a, userId, false)"], [users, "setUserAssignments(d, ac, userId, keep.filter"], [extras, "revokeMeetingAccess"]] as const) {
      const at = text.indexOf(call);

      expect(text.lastIndexOf("execute:", at), call).toBeGreaterThan(text.lastIndexOf("ask(", at) - 1);
    }
  });

  it("the shared minute/action editors report every demo outcome with a toast (success after ok, error on failure)", () => {
    const minute = read("src/components/minutes/minute-editor.tsx");
    const action = read("src/components/actions/action-detail.tsx");

    for (const [name, text] of [["minute-editor", minute], ["action-detail", action]] as const) {
      const demoBranches = text.split(/\r?\n/).reduce<string[]>((acc, line, index, lines) => {
        if (!/^\s*if \(demo\) \{\s*$/.test(line)) return acc;

        const indent = line.match(/^\s*/)![0];
        const end = lines.findIndex((l, k) => k > index && l === `${indent}}`);

        return [...acc, lines.slice(index, end + 1).join("\n")];
      }, []);

      expect(demoBranches.length, name).toBeGreaterThan(3);

      for (const branch of demoBranches) {
        if (/outcome/.test(branch)) {
          expect(branch, `${name} failure toast`).toMatch(/toast\.error\(outcome\.message\)/);
          expect(branch, `${name} success toast`).toMatch(/toast\.success\(/);
        }
      }
    }
  });

  it("the confirmation dialog names the record, warns, and uses Cancel (neutral) and a red action; Esc cancels; focus starts on Cancel", () => {
    const dialog = read("src/components/feedback/confirm-dialog.tsx");

    expect(dialog).toContain('role="alertdialog"');
    expect(dialog).toContain("itemLabel");
    expect(dialog).toContain("btn-neutral");
    expect(dialog).toContain("btn-danger");
    expect(dialog).toContain('event.key === "Escape"');
    expect(dialog).toContain("cancelRef.current?.focus()");
  });

  it("forms are only closed or cleared after a successful operation", () => {
    const org = read("src/app/demo/(app)/organization/page.tsx");
    const extras = read("src/components/demo/demo-meeting-extras.tsx");

    expect(org).toMatch(/if \(run\([\s\S]*?renameOrgNode[\s\S]*?\)\) setMode\(null\)/);
    expect(org).toMatch(/if \(run\([\s\S]*?addOrgNode[\s\S]*?\)\) done\(\)/);
    expect(extras).toMatch(/if \(result\.ok\) \{\s*setGrantee\(""\)/);
  });
});

describe("toast readability in light and dark mode", () => {
  const css = read("src/app/globals.css");
  const toast = read("src/components/feedback/toast-provider.tsx");

  it("toast surfaces and texts use classes that have explicit dark-mode mappings", () => {
    for (const cls of ["bg-white", "text-slate-700", "text-slate-400", "border-red-200", "border-emerald-200", "text-red-700", "text-emerald-700"]) {
      expect(toast, cls).toContain(cls);
      expect(css, cls).toContain(`.dark .${cls}`);
    }

    expect(toast).toContain('role={isError ? "alert" : "status"}');
  });
});
