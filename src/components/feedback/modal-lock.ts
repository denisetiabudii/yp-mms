/**
 * Penguncian latar saat modal umpan balik terbuka (logika murni dengan antarmuka minimal agar dapat diuji tanpa DOM).
 *  - lockBackground: menandai seluruh saudara modal di <body> sebagai `inert` (tidak dapat diklik, difokus, atau dijangkau
 *    papan ketik/pembaca layar) + aria-hidden. Ini ketidakaktifan SEBENARNYA, bukan sekadar redup.
 *  - lockScroll: menahan gulir dokumen.
 * Keduanya mengembalikan fungsi pemulih yang hanya membatalkan perubahan miliknya sendiri.
 */
export type ElementLike = { hasAttribute: (name: string) => boolean; setAttribute: (name: string, value: string) => void; removeAttribute: (name: string) => void };

export function lockBackground(siblings: readonly ElementLike[]): () => void {
  const changed: { el: ElementLike; inertAdded: boolean; hiddenAdded: boolean }[] = [];

  for (const el of siblings) {
    const inertAdded = !el.hasAttribute("inert");
    const hiddenAdded = !el.hasAttribute("aria-hidden");

    if (inertAdded) el.setAttribute("inert", "");
    if (hiddenAdded) el.setAttribute("aria-hidden", "true");

    changed.push({ el, inertAdded, hiddenAdded });
  }

  return () => {
    for (const { el, inertAdded, hiddenAdded } of changed) {
      if (inertAdded) el.removeAttribute("inert");
      if (hiddenAdded) el.removeAttribute("aria-hidden");
    }
  };
}

export type ScrollTarget = { documentElement: { style: { overflow: string } }; body: { style: { overflow: string } } };

export function lockScroll(doc: ScrollTarget): () => void {
  const html = doc.documentElement.style.overflow;
  const body = doc.body.style.overflow;

  doc.documentElement.style.overflow = "hidden";
  doc.body.style.overflow = "hidden";

  return () => {
    doc.documentElement.style.overflow = html;
    doc.body.style.overflow = body;
  };
}
