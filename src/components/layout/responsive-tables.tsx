"use client";

import * as React from "react";

/**
 * Di layar yang tidak cukup lebar (ponsel, tablet, laptop kecil), tabel menjadi daftar kartu supaya tidak ada kolom yang
 * terpotong. Komponen ini hanya memberi tiap sel label dari judul kolomnya; tampilannya diatur di globals.css
 * (table[data-cards]). Satu tempat untuk semua tabel di dalam <main>.
 */
function label(table: HTMLTableElement) {
  const headers = [...(table.tHead?.rows[table.tHead.rows.length - 1]?.cells ?? [])].map((th) => (th.textContent ?? "").trim());

  if (!headers.length) return;

  table.setAttribute("data-cards", "");

  for (const body of table.tBodies) {
    for (const row of body.rows) {
      let column = 0;

      for (const cell of row.cells) {
        const text = cell.colSpan > 1 ? "" : (headers[column] ?? "");

        if (cell.getAttribute("data-label") !== text) cell.setAttribute("data-label", text);
        column += cell.colSpan;
      }
    }
  }
}

export function ResponsiveTables() {
  React.useEffect(() => {
    let frame = 0;
    const apply = () => {
      frame = 0;
      document.querySelectorAll<HTMLTableElement>("main table").forEach(label);
    };
    const schedule = () => {
      frame ||= window.requestAnimationFrame(apply);
    };
    const observer = new MutationObserver(schedule);

    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    schedule();

    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
