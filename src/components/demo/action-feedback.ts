/**
 * Umpan balik aksi Mode Demo (logika murni, tanpa React supaya dapat diuji): menjalankan perintah domain lalu
 * menampilkan TEPAT SATU toast sesuai hasil sebenarnya.
 *  - sukses  -> toast sukses setelah state demo benar-benar berubah (hasil ok);
 *  - gagal   -> toast galat berisi pesan perintah; tidak pernah ada toast sukses;
 *  - ganda   -> pemanggilan identik dalam jendela singkat (klik ganda) diabaikan: perintah tidak dijalankan lagi
 *               dan tidak ada toast kedua.
 */
import type { CommandResult } from "@/domain/types";

export type ToastLike = { success: (message: string) => void; error: (message: string) => void };

export type Feedback<T> = {
  /** Pesan sukses (Indonesia, ringkas). Fungsi menerima data hasil perintah. */
  success: string | ((data: T) => string);
  /** Kunci untuk menolak pengiriman ganda dalam jendela singkat. */
  dedupeKey?: string;
};

export const DUPLICATE_WINDOW_MS = 800;

export type FeedbackRunner = {
  run: <T>(command: () => CommandResult<T>, feedback: Feedback<T>) => CommandResult<T>;
};

/** Pembuat runner dengan jam yang dapat disuntikkan (pengujian). */
export function createFeedbackRunner(toast: ToastLike, now: () => number = () => Date.now()): FeedbackRunner {
  const recent = new Map<string, { at: number; result: CommandResult<unknown> }>();

  return {
    run<T>(command: () => CommandResult<T>, feedback: Feedback<T>): CommandResult<T> {
      const key = feedback.dedupeKey;
      const time = now();

      if (key) {
        const previous = recent.get(key);

        if (previous && time - previous.at < DUPLICATE_WINDOW_MS) return previous.result as CommandResult<T>;
      }

      const result = command();

      if (result.ok) toast.success(typeof feedback.success === "function" ? feedback.success(result.data) : feedback.success);
      else toast.error(result.error.message);

      if (key) recent.set(key, { at: time, result });

      return result;
    },
  };
}
