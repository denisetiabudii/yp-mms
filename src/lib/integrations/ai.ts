import "server-only";

import Anthropic from "@anthropic-ai/sdk";

/**
 * Asisten rapat AI (PRD FR-020, opsional): menyusun DRAF ringkasan/kesimpulan dari isi notulen. Hasilnya hanya usulan yang
 * ditampilkan kepada notulis; tidak pernah disimpan otomatis, dan notulis tetap yang menulis serta mengajukan notulen.
 *
 * Aktif hanya bila kedua variabel lingkungan server diisi: AI_ASSISTANT_ENABLED=true dan ANTHROPIC_API_KEY=<kunci>.
 * Kunci tidak ada di kode dan tidak pernah dikirim ke peramban. Rapat Rahasia TIDAK pernah dikirim ke layanan AI (diperiksa
 * pemanggil dan di sini). Pemakaian layanan pihak ketiga untuk isi rapat memerlukan persetujuan klien (kebijakan data).
 */

export const AI_MODEL = "claude-opus-5-5";

export function aiConfigured() {
  return process.env.AI_ASSISTANT_ENABLED === "true" && !!process.env.ANTHROPIC_API_KEY;
}

export type MinuteForAi = {
  classification: "Umum" | "Internal" | "Rahasia";
  title: string;
  agenda: { topic: string; discussion: string }[];
  decisions: { text: string; basis: string }[];
  obstacles: string;
  recommendations: string;
};

export type AiResult = { ok: true; text: string } | { ok: false; reason: "not_configured" | "confidential" | "empty" | "refused" | "failed" };

const SYSTEM = [
  "Anda membantu notulis rapat di sebuah organisasi nirlaba di Indonesia.",
  "Dari catatan rapat yang diberikan, tulis draf KESIMPULAN rapat dalam Bahasa Indonesia baku: 3 sampai 6 kalimat, ringkas dan faktual.",
  "Gunakan hanya informasi yang ada di catatan; jangan menambah fakta, angka, nama, atau keputusan baru.",
  "Tulis teks biasa tanpa judul, tanpa poin bernomor, dan tanpa format Markdown.",
].join(" ");

/** Batas masukan agar biaya dan waktu tetap terkendali; catatan yang lebih panjang ditolak, bukan dipotong diam-diam. */
const MAX_INPUT_CHARS = 60_000;

export function minuteToPrompt(m: MinuteForAi): string {
  const part = (label: string, value: string) => (value.trim() ? `${label}:\n${value.trim()}\n` : "");

  return [
    `Judul rapat: ${m.title}`,
    ...m.agenda.map((a, i) => part(`Agenda ${i + 1} — ${a.topic}`, a.discussion)),
    part("Keputusan", m.decisions.map((d, i) => `${i + 1}. ${d.text}${d.basis ? ` (dasar: ${d.basis})` : ""}`).join("\n")),
    part("Kendala", m.obstacles),
    part("Rekomendasi", m.recommendations),
  ].filter(Boolean).join("\n");
}

export async function draftConclusion(m: MinuteForAi): Promise<AiResult> {
  if (!aiConfigured()) return { ok: false, reason: "not_configured" };
  if (m.classification === "Rahasia") return { ok: false, reason: "confidential" };

  const prompt = minuteToPrompt(m);

  if (!m.agenda.some((a) => a.discussion.trim()) && m.decisions.length === 0) return { ok: false, reason: "empty" };
  if (prompt.length > MAX_INPUT_CHARS) return { ok: false, reason: "failed" };

  try {
    const client = new Anthropic(); // membaca ANTHROPIC_API_KEY dari lingkungan server
    const response = await client.beta.messages.create({
      model: AI_MODEL,
      max_tokens: 16000,
      output_config: { effort: "medium" },
      // Bila model utama menolak karena kebijakan keamanan, API mencoba model cadangan dalam panggilan yang sama.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      messages: [{ role: "user", content: prompt }],
    });

    if (response.stop_reason === "refusal") return { ok: false, reason: "refused" };

    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();

    return text ? { ok: true, text: text.slice(0, 4000) } : { ok: false, reason: "failed" };
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) console.error("[ai] dibatasi laju");
    else if (error instanceof Anthropic.AuthenticationError) console.error("[ai] kunci tidak sah");
    else if (error instanceof Anthropic.APIError) console.error("[ai] galat API:", error.status);
    else console.error("[ai] gagal terhubung");

    return { ok: false, reason: "failed" };
  }
}
