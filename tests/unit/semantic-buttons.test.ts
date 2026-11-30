import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const css = read("src/app/globals.css");
const INTENTS = ["primary", "create", "success", "edit", "danger", "neutral", "info", "export"];

describe("semantic button system", () => {
  it("defines a class, hover, active, focus and disabled state for every intent", () => {
    for (const i of INTENTS) {
      expect(css, i).toContain(`.btn-${i} {`);
      expect(css, i).toContain(`.btn-${i}:not(:disabled):not([aria-disabled="true"]):hover`);
      expect(css, i).toContain(`.btn-${i}:not(:disabled):not([aria-disabled="true"]):active`);
      expect(css, i).toContain(`.btn-${i}:focus-visible`);
    }

    expect(css).toContain('[class*="btn-"]:disabled');
  });

  it("every --btn-* token used by a rule is actually defined (an undefined token renders the button transparent)", () => {
    const used = new Set([...css.matchAll(/var\((--btn-[\w-]+)\)/g)].map((m) => m[1]));
    const defined = new Set([...css.matchAll(/(--btn-[\w-]+)\s*:/g)].map((m) => m[1]));

    expect(used.size).toBeGreaterThan(20);
    expect([...used].filter((token) => !defined.has(token))).toEqual([]);
  });

  it("every identity token used by cards/tabs is defined for modules and the default", () => {
    for (const token of ["--card-header", "--card-body", "--card-edge", "--card-toolbar", "--identity", "--identity-soft", "--identity-strong"]) {
      expect(css, token).toMatch(new RegExp(`${token}:`));
    }

    for (const id of ["meetings", "calendar", "minutes", "actions", "approvals", "archive", "reports", "notifications", "organization", "users", "audit", "account"]) {
      expect(css, id).toContain(`[data-module="${id}"]`);
    }
  });

  it("the shared Button exposes the same variants", () => {
    const button = read("src/components/ui/button.tsx");

    for (const v of ["primary", "create", "success", "edit", "destructive", "neutral", "info", "export"]) expect(button).toContain(`${v}: "btn-`);
  });

  it("key actions carry the intent that matches their purpose and risk", () => {
    const expectIntent = (file: string, label: RegExp, intent: string) => {
      const text = read(file);
      const at = text.search(new RegExp(String.raw`>\s*(?:<[A-Z]\w*[^>]*/>\s*)?` + label.source));

      expect(at, `${file} ${label}`).toBeGreaterThan(-1);

      const opening = text.slice(Math.max(text.lastIndexOf("<button", at), text.lastIndexOf("<Link", at)), at);

      expect(opening, `${file} ${label}`).toContain(`btn-${intent}`);
    };

    // approve = success, reject = danger, return for revision = edit, save draft = primary
    expectIntent("src/components/minutes/minute-editor.tsx", /Setujui/, "success");
    expectIntent("src/components/minutes/minute-editor.tsx", /Tolak/, "danger");
    expectIntent("src/components/minutes/minute-editor.tsx", /Minta revisi/, "edit");
    expectIntent("src/components/minutes/minute-editor.tsx", /Simpan draf/, "primary");
    expectIntent("src/components/meetings/meeting-actions.tsx", /Batalkan rapat/, "danger");
  });

  it("destructive actions keep their confirmation step", () => {
    expect(read("src/components/meetings/meeting-actions.tsx")).toContain("Ya, batalkan rapat");
    expect(read("src/app/(dashboard)/users/users-view.tsx")).toMatch(/Hapus permanen/);
  });
});
