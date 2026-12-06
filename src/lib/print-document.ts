/**
 * Dokumen cetak/PDF untuk laporan (logika murni, dapat diuji): HTML mandiri yang berisi kop surat resmi Yuk Peduli (logo yang
 * sama dengan aplikasi, dipotong dengan cara yang sama), judul, keterangan, dan tabel. Tidak ada header aplikasi, sidebar,
 * pencarian, atau kontrol layar. Semua teks di-escape agar data tidak dieksekusi sebagai HTML. Logo hanya dimuat dari URL
 * http(s) yang diberikan pemanggil (asal aplikasi sendiri); tanpa URL kop tetap tampil dengan teks saja.
 *  - A4; orientasi mengikuti lebar tabel (banyak kolom -> lanskap, sedikit -> potret);
 *  - kepala tabel berulang di tiap halaman, baris tidak terbelah, judul tidak terpisah dari isinya;
 *  - nomor halaman di kaki halaman ("Halaman N dari M") dan tanggal cetak di bawah judul.
 */

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string);

/** Tabel dengan lebih dari 5 kolom dicetak lanskap agar kolom tetap terbaca. */
export const printOrientation = (columnCount: number): "portrait" | "landscape" => (columnCount > 5 ? "landscape" : "portrait");

export type PrintDocumentInput = {
  title: string;
  subtitle: string;
  columns: string[];
  rows: string[][];
  /** Teks tanggal cetak yang sudah diformat (mis. "10 Nov 2026"). Opsional. */
  printedOn?: string;
  /** URL absolut logo (mis. `${origin}/yuk-peduli-logo.png`). Hanya http(s) yang dipakai. */
  logoUrl?: string;
};

/** Area logo yang terlihat pada berkas 300x152 (sama dengan components/brand-logo.tsx). */
const LOGO = { canvasW: 300, canvasH: 152, x: 39, y: 25, w: 174, h: 100 };

const safeLogoUrl = (url: string | undefined) => (url && /^https?:\/\/[^\s"'<>]+$/.test(url) ? url : null);

function letterhead(logoUrl: string | undefined) {
  const url = safeLogoUrl(logoUrl);
  const logo = url
    ? `<div class="logo" role="img" aria-label="Yuk Peduli"><img src="${escapeHtml(url)}" alt="" style="width:${(LOGO.canvasW / LOGO.w) * 100}%;height:${(LOGO.canvasH / LOGO.h) * 100}%;left:${-(LOGO.x / LOGO.w) * 100}%;top:${-(LOGO.y / LOGO.h) * 100}%"></div>`
    : "";

  return `<div class="letterhead">${logo}<div><p class="org">Yuk Peduli Grup</p><p class="doc">Laporan</p></div></div>`;
}

export function buildPrintHtml({ title, subtitle, columns, rows, printedOn, logoUrl }: PrintDocumentInput): string {
  const orientation = printOrientation(columns.length);
  const head = columns.map((c) => `<th scope="col">${escapeHtml(c)}</th>`).join("");
  const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("");
  const meta = [subtitle, printedOn ? `Dicetak pada ${printedOn}` : ""].filter(Boolean).map((line) => `<p class="meta">${escapeHtml(line)}</p>`).join("");

  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title>
<style>
  @page { size: A4 ${orientation}; margin: 14mm 12mm 16mm; @bottom-center { content: "Halaman " counter(page) " dari " counter(pages); font: 9pt system-ui, sans-serif; color: #475569; } }
  * { box-sizing: border-box; }
  html, body { background: #fff; color: #0f172a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 10.5pt; line-height: 1.4; }
  .letterhead { display: flex; align-items: center; gap: 12px; padding-bottom: 8px; margin-bottom: 10px; border-bottom: 2px solid #0f172a; break-after: avoid; }
  .logo { position: relative; flex: none; height: 15mm; aspect-ratio: ${LOGO.w} / ${LOGO.h}; overflow: hidden; }
  .logo img { position: absolute; max-width: none; }
  .letterhead p { margin: 0; }
  .org { font-size: 13pt; font-weight: 700; }
  .doc { font-size: 10pt; color: #334155; letter-spacing: 0.04em; text-transform: uppercase; }
  h1 { font-size: 16pt; margin: 0 0 4px; break-after: avoid; }
  .meta { margin: 2px 0; color: #334155; font-size: 9.5pt; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; table-layout: auto; }
  thead { display: table-header-group; }
  th, td { border: 1px solid #94a3b8; padding: 4px 6px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
  th { background: #e2e8f0; font-weight: 700; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  tr:nth-child(even) td { background: #f8fafc; }
</style></head><body>
${letterhead(logoUrl)}
<h1>${escapeHtml(title)}</h1>
${meta}
<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
</body></html>`;
}
