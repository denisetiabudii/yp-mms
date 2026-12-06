import type { Minute } from "@/lib/minutes";

/**
 * Template notulen per jenis rapat (PRD FR-019): kerangka awal untuk pembahasan tiap agenda dan petunjuk isian. Kerangka hanya
 * mengisi notulen yang BELUM PERNAH disimpan dan kolom yang masih kosong; tidak pernah menimpa isi yang sudah ada dan tidak menambah syarat wajib.
 */
export type MinuteTemplate = {
  hint?: string;
  outline?: { discussion?: string };
  placeholders?: Partial<Record<"discussion" | "keyPoints" | "facts" | "inputs" | "issues" | "conclusion" | "obstacles" | "recommendations", string>>;
};

const FIELDS = ["discussion", "keyPoints", "facts", "inputs", "issues", "conclusion", "obstacles", "recommendations"] as const;

const text = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.slice(0, max) : undefined);

/** Isi dari basis data dibentuk ulang kolom demi kolom (tidak dipercaya mentah). */
export function parseTemplate(raw: unknown): MinuteTemplate {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};

  const source = raw as Record<string, unknown>;
  const placeholders: Record<string, string> = {};
  const given = source.placeholders && typeof source.placeholders === "object" ? (source.placeholders as Record<string, unknown>) : {};

  for (const field of FIELDS) {
    const value = text(given[field], 600);

    if (value) placeholders[field] = value;
  }

  const outline = text((source.outline as Record<string, unknown> | undefined)?.discussion, 600);

  return { hint: text(source.hint, 400), outline: outline ? { discussion: outline } : undefined, placeholders };
}

/** Menerapkan kerangka pada notulen yang belum dibuat; notulen yang sudah ada dikembalikan apa adanya. */
export function applyOutline(minute: Minute, template: MinuteTemplate): Minute {
  const outline = template.outline?.discussion;

  if (minute.status !== "Belum dibuat" || !outline) return minute;

  return { ...minute, content: { ...minute.content, agendaNotes: minute.content.agendaNotes.map((n) => (n.discussion ? n : { ...n, discussion: outline })) } };
}
