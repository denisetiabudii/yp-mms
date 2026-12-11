/**
 * Lampiran notulen dan bukti penyelesaian (PRD FR-007, FR-010). Bagian murni: batas, pemeriksaan di sisi peramban (kenyamanan;
 * basis data memeriksa ulang semuanya) dan pembentukan path penyimpanan. Berkas disimpan di bucket privat dan hanya dibuka lewat
 * URL bertanda tangan berumur pendek.
 */
export type AttachmentKind = "meeting" | "action";

export type AttachmentLimits = { maxMb: number; allowed: string[] };

export const DEFAULT_LIMITS: AttachmentLimits = { maxMb: 10, allowed: ["pdf", "jpg", "jpeg", "png", "webp", "docx", "xlsx", "pptx", "txt"] };

export type AttachmentItem = {
  id: string;
  kind: "lampiran" | "bukti";
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
  canRemove: boolean;
};

/** Penampungan unggahan sebelum isinya diperiksa server; tidak dapat dibaca siapa pun. */
export const QUARANTINE_BUCKET = "attachments-quarantine";

/** Jenis yang aman dibuka langsung di peramban untuk diperiksa (gambar dan PDF). Selain itu hanya diunduh. */
export const INLINE_EXTENSIONS = ["pdf", "png", "jpg", "jpeg", "webp", "gif"] as const;
export const isInlineViewable = (fileName: string) => (INLINE_EXTENSIONS as readonly string[]).includes(extensionOf(fileName));

/** Jenis isi yang ditetapkan SERVER dari ekstensi yang sudah diperiksa, bukan dari yang dikirim peramban. */
const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8",
};
export const contentTypeFor = (fileName: string) => CONTENT_TYPES[extensionOf(fileName)] ?? "application/octet-stream";

/** Umur URL unduhan (detik). */
export const SIGNED_URL_SECONDS = 60;

export function extensionOf(name: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name.trim());

  return m ? m[1].toLowerCase() : "";
}

/** Nama berkas aman untuk path penyimpanan: huruf, angka, titik, strip; tanpa pemisah folder atau karakter kontrol. */
export function safeFileName(name: string): string {
  const base = name.normalize("NFKD").replace(/[^\w.\- ]+/g, "").trim().replace(/\s+/g, "-").replace(/\.{2,}/g, ".").replace(/^\.+/, "");

  return (base || "berkas").slice(0, 100);
}

export function storagePath(kind: AttachmentKind, targetId: string, fileName: string, uniqueId: string): string {
  return `${kind === "meeting" ? "m" : "a"}/${targetId}/${uniqueId}-${safeFileName(fileName)}`;
}

/** Pesan galat bila berkas tidak memenuhi batas; null bila boleh dikirim. */
export function validateFile(name: string, size: number, limits: AttachmentLimits): string | null {
  const ext = extensionOf(name);

  if (!name.trim()) return "Berkas tidak memiliki nama.";
  if (!ext || !limits.allowed.includes(ext)) return `Jenis berkas tidak diizinkan. Yang diizinkan: ${limits.allowed.join(", ")}.`;
  if (size <= 0) return "Berkas kosong.";
  if (size > limits.maxMb * 1024 * 1024) return `Ukuran berkas melebihi batas ${limits.maxMb} MB.`;

  return null;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
