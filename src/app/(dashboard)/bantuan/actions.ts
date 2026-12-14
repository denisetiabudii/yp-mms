"use server";

import { getSessionState } from "@/lib/auth/session";
import { askHelp } from "@/lib/help/ask";
import { allowRequest } from "@/lib/rate-limit";

export type HelpState = { question?: string; answer?: string; error?: string };

const MESSAGES = {
  not_configured: "Asisten belum diaktifkan. Silakan baca panduan di bawah.",
  busy: "Kuota asisten sedang penuh. Coba lagi sebentar, atau baca panduan di bawah.",
  failed: "Asisten belum dapat menjawab. Coba lagi, atau baca panduan di bawah.",
} as const;

export async function askHelpAction(_previous: HelpState, formData: FormData): Promise<HelpState> {
  const question = String(formData.get("question") ?? "").trim();
  const session = await getSessionState();

  if (session.status !== "ok") return { error: "Sesi berakhir. Silakan masuk lagi." };
  if (question.length < 4) return { question, error: "Tuliskan pertanyaan Anda." };
  if (question.length > 400) return { question: question.slice(0, 400), error: "Pertanyaan maksimal 400 karakter." };
  if (!allowRequest(`bantuan:${session.user.id}`, 8, 10 * 60_000)) return { question, error: "Terlalu banyak pertanyaan. Tunggu beberapa menit." };

  const result = await askHelp(question, session.user.role);

  return result.ok ? { question, answer: result.text } : { question, error: MESSAGES[result.reason] };
}
