/**
 * Pemeriksaan ISI berkas lampiran (bukan hanya namanya), untuk SEMUA jenis yang diterima: tanda awal berkas harus cocok dengan
 * ekstensinya, dan berkas yang membawa kode (HTML/skrip/PHP, program, makro Office, JavaScript di PDF, program di dalam arsip)
 * ditolak, termasuk berkas "polyglot" yang diawali tanda gambar asli lalu diikuti kode. Jenis yang isinya tidak dapat diperiksa
 * DITOLAK walau diizinkan di pengaturan (gagal-tertutup). Logika murni, dijalankan di server. Ini bukan antivirus: ia tidak
 * mengenali malware yang disamarkan di dalam dokumen berbentuk sah atau di dalam isi arsip yang terkompresi.
 */

type Check = (b: Uint8Array) => boolean;

const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0));
const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0) => signature.every((b, i) => bytes[offset + i] === b);
const magic = (text: string, offset = 0): Check => (b) => startsWith(b, ascii(text), offset);
const raw = (...signature: number[]): Check => (b) => startsWith(b, signature);
/** Isi sebagai teks satu-byte, untuk mencari penanda ASCII di dalam berkas biner. */
const latin1 = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);

const ZIP = raw(0x50, 0x4b, 0x03, 0x04);
const OLE = raw(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);

type Family = "image" | "pdf" | "ooxml" | "odf" | "ole" | "rtf" | "zip" | "media" | "text";

const TYPES: Record<string, { family: Family; signature?: Check }> = {
  jpg: { family: "image", signature: raw(0xff, 0xd8, 0xff) },
  jpeg: { family: "image", signature: raw(0xff, 0xd8, 0xff) },
  png: { family: "image", signature: raw(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) },
  gif: { family: "image", signature: (b) => magic("GIF87a")(b) || magic("GIF89a")(b) },
  webp: { family: "image", signature: (b) => magic("RIFF")(b) && magic("WEBP", 8)(b) },
  bmp: { family: "image", signature: magic("BM") },
  tif: { family: "image", signature: (b) => raw(0x49, 0x49, 0x2a, 0x00)(b) || raw(0x4d, 0x4d, 0x00, 0x2a)(b) },
  tiff: { family: "image", signature: (b) => raw(0x49, 0x49, 0x2a, 0x00)(b) || raw(0x4d, 0x4d, 0x00, 0x2a)(b) },
  heic: { family: "image", signature: magic("ftyp", 4) },
  pdf: { family: "pdf", signature: magic("%PDF-") },
  docx: { family: "ooxml", signature: ZIP },
  xlsx: { family: "ooxml", signature: ZIP },
  pptx: { family: "ooxml", signature: ZIP },
  odt: { family: "odf", signature: ZIP },
  ods: { family: "odf", signature: ZIP },
  odp: { family: "odf", signature: ZIP },
  doc: { family: "ole", signature: OLE },
  xls: { family: "ole", signature: OLE },
  ppt: { family: "ole", signature: OLE },
  rtf: { family: "rtf", signature: magic("{\\rtf") },
  zip: { family: "zip", signature: ZIP },
  mp3: { family: "media", signature: (b) => magic("ID3")(b) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
  mp4: { family: "media", signature: magic("ftyp", 4) },
  m4a: { family: "media", signature: magic("ftyp", 4) },
  mov: { family: "media", signature: magic("ftyp", 4) },
  wav: { family: "media", signature: (b) => magic("RIFF")(b) && magic("WAVE", 8)(b) },
  txt: { family: "text" },
  csv: { family: "text" },
};

export const INSPECTABLE: readonly string[] = Object.keys(TYPES);

/** Program yang dapat dijalankan: Windows (MZ), Linux (ELF), macOS, skrip shell. */
const isExecutable = (b: Uint8Array) =>
  magic("MZ")(b) || raw(0x7f, 0x45, 0x4c, 0x46)(b) || raw(0xcf, 0xfa, 0xed, 0xfe)(b) || raw(0xfe, 0xed, 0xfa, 0xcf)(b) || magic("#!")(b);

const WEB_CODE = /<\?php|<script[\s>/]|<html[\s>]|<!doctype html|<svg[\s>]|<iframe[\s>]|\bonerror\s*=\s*["']?[a-z]/i;
/** Nama di dalam arsip yang tidak boleh ada: program, skrip, halaman web, dan arsip bersarang (isinya tidak terperiksa). */
const BAD_ENTRY = /\.(exe|dll|msi|bat|cmd|com|scr|pif|vbs|vbe|js|jse|wsf|hta|ps1|sh|jar|apk|lnk|reg|php|phtml|asp|aspx|jsp|html?|svg|docm|xlsm|pptm|zip|rar|7z|gz|iso)$/i;

/** Nama entri dari daftar pusat arsip ZIP (tidak terkompresi). */
function zipEntries(bytes: Uint8Array): string[] {
  const names: string[] = [];

  for (let i = 0; i + 46 <= bytes.length; i += 1) {
    if (bytes[i] !== 0x50 || bytes[i + 1] !== 0x4b || bytes[i + 2] !== 0x01 || bytes[i + 3] !== 0x02) continue;

    const length = bytes[i + 28] | (bytes[i + 29] << 8);

    names.push(latin1(bytes.subarray(i + 46, i + 46 + length)));
    i += 45 + length;
  }

  return names;
}

export type Inspection = { ok: true } | { ok: false; reason: string };

const reject = (reason: string): Inspection => ({ ok: false, reason });
const accept: Inspection = { ok: true };

export function inspectContent(extension: string, bytes: Uint8Array): Inspection {
  const ext = extension.toLowerCase();

  if (bytes.length === 0) return reject("Berkas kosong.");
  if (isExecutable(bytes)) return reject("Berkas ini adalah program yang dapat dijalankan.");

  const type = Object.prototype.hasOwnProperty.call(TYPES, ext) ? TYPES[ext] : undefined;

  if (!type) return reject(`Berkas .${ext || "tanpa ekstensi"} belum dapat diperiksa isinya, jadi tidak diterima. Simpan sebagai PDF.`);
  if (type.signature && !type.signature(bytes)) return reject(`Isi berkas tidak sesuai dengan ekstensi .${ext}.`);

  const text = latin1(bytes);

  switch (type.family) {
    case "ooxml":
      if (!text.includes("[Content_Types].xml")) return reject(`Isi berkas bukan dokumen .${ext} yang sah.`);

      return text.includes("vbaProject.bin") ? reject("Dokumen berisi makro tidak diizinkan.") : accept;
    case "odf":
      if (!text.includes("mimetypeapplication/vnd.oasis.opendocument")) return reject(`Isi berkas bukan dokumen .${ext} yang sah.`);

      return /Basic\/|Scripts\//.test(text) ? reject("Dokumen berisi makro tidak diizinkan.") : accept;
    case "ole":
      // Nama aliran di dokumen Office lama ditulis UTF-16: makro memakai aliran "VBA" / "_VBA_PROJECT" / "Macros".
      return /V\0B\0A\0|_\0V\0B\0A\0|M\0a\0c\0r\0o\0s\0/.test(text) ? reject("Dokumen berisi makro tidak diizinkan.") : accept;
    case "rtf":
      return /\\obj(data|ect|emb|autlink)|\\ddeauto|\\\*\\template/i.test(text) ? reject("RTF dengan objek tertanam tidak diizinkan.") : accept;
    case "zip": {
      const entries = zipEntries(bytes);

      if (entries.length === 0) return reject("Arsip ini tidak dapat dibaca isinya.");

      return entries.some((name) => BAD_ENTRY.test(name)) ? reject("Arsip berisi program, skrip, atau arsip lain di dalamnya.") : accept;
    }
    case "pdf":
      return /\/(JavaScript|JS|Launch|EmbeddedFile)\b/.test(text) ? reject("PDF yang berisi skrip, perintah, atau berkas sisipan tidak diizinkan.") : accept;
    case "text":
      if (bytes.includes(0)) return reject(`Berkas .${ext} berisi data biner.`);

      // Teks boleh membahas kode; yang ditolak adalah berkas yang DIAWALI sebagai halaman web atau skrip.
      return /^\s*(<\?php|<script|<html|<!doctype html|<svg)/i.test(text.replace(/^ï»¿/, "")) ? reject("Berkas ini sebenarnya halaman web atau skrip.") : accept;
    default:
      // Gambar, audio, video: tidak boleh membawa kode web di dalamnya.
      return WEB_CODE.test(text) ? reject("Berkas ini menyembunyikan kode di dalamnya.") : accept;
  }
}
