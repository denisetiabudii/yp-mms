/** Pengaturan alur kerja (PRD 10 r9, 13). Sumber tunggal nilai bawaan untuk Demo dan Produksi. */

export const DEFAULT_REVIEW_SLA_DAYS = 2;

export type CompletionRule = "note_or_evidence" | "evidence_required";

export const COMPLETION_RULES: { value: CompletionRule; label: string }[] = [
  { value: "note_or_evidence", label: "Catatan atau bukti" },
  { value: "evidence_required", label: "Wajib bukti" },
];

export type MeetingTypeSetting = { id: string; code: string; name: string; isActive: boolean; sortOrder: number };

/** Nilai pengaturan batas tinjauan yang tidak sah memakai bawaan. */
export function reviewSlaDays(value: unknown): number {
  const days = Number(value);

  return Number.isInteger(days) && days >= 1 && days <= 30 ? days : DEFAULT_REVIEW_SLA_DAYS;
}

/** Kode unik 2-30 karakter (huruf kecil, angka, garis bawah) dari nama jenis rapat. */
export function meetingTypeCode(name: string, taken: readonly string[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 26) || "jenis";
  const padded = base.length < 2 ? `${base}_1` : base;
  let code = padded;

  for (let i = 2; taken.includes(code); i += 1) code = `${padded}_${i}`;

  return code;
}
