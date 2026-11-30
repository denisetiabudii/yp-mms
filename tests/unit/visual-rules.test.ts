import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const css = read("src/app/globals.css");

describe("global visual rules", () => {
  it("report selector cards use ONE solid colour with white text and an explicit selected indicator", () => {
    const view = read("src/app/(dashboard)/reports/reports-view.tsx");

    expect(view).toContain('data-report-card=""');
    expect(view).toContain("CheckCircle2"); // selection is not colour-only
    const card = view.slice(view.indexOf("data-report-card"), view.indexOf("</button>", view.indexOf("data-report-card")));

    expect(card).not.toMatch(/text-blue-800|bg-blue-50|text-slate-\d00|text-muted/); // no dark-on-dark text classes on these cards
    expect(css).toMatch(/\[role="tab"\]\[data-report-card\]\s*\{[^}]*background-color:\s*var\(--card-header\)[^}]*color:\s*#ffffff/);
    expect(css).toMatch(/\[data-report-card\]\[aria-selected="true"\]\s*\{[^}]*color:\s*#ffffff/);
    expect(css).toMatch(/\[data-report-card\]\[aria-selected="false"\]:not\(:disabled\):hover\s*\{[^}]*color:\s*#ffffff/);
  });

  it("every editable control has a white background regardless of the surrounding card", () => {
    expect(css).toMatch(/input:not\([^)]*\),\s*select,\s*textarea\s*\{\s*background-color:\s*#ffffff/);
    expect(css).toMatch(/input::placeholder,\s*textarea::placeholder\s*\{\s*color:\s*#64748b/);
    expect(read("src/components/layout/app-header.tsx")).toContain("bg-white");
  });

  it("invalid and disabled controls stay distinguishable", () => {
    expect(css).toContain('[aria-invalid="true"]');
    expect(css).toMatch(/input:disabled,\s*select:disabled,\s*textarea:disabled/);
  });
});
