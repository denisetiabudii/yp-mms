/**
 * Antrean umpan balik modal (logika murni, diuji): satu pesan ditampilkan pada satu waktu, pesan berikutnya MENUNGGU
 * (tidak menimpa, tidak hilang), dan pesan hanya hilang setelah pengguna mengakui ("Mengerti"). Tidak ada timer.
 */
/** "waiting": permintaan tercatat tetapi masih menunggu keputusan orang lain (bukan gagal). */
export type FeedbackTone = "success" | "error" | "warning" | "info" | "waiting";
export type FeedbackItem = { id: number; tone: FeedbackTone; message: string };

/** Reduser murni (dipakai penyedia React maupun antrean berobjek di bawah). */
export function pushItem(items: readonly FeedbackItem[], id: number, tone: FeedbackTone, message: string): FeedbackItem[] {
  return [...items, { id, tone, message }];
}

export function acknowledgeItem(items: readonly FeedbackItem[]): FeedbackItem[] {
  return items.slice(1);
}

export type FeedbackQueue = {
  current: () => FeedbackItem | null;
  pending: () => number;
  push: (tone: FeedbackTone, message: string) => FeedbackItem;
  acknowledge: () => FeedbackItem | null;
};

export function createFeedbackQueue(onChange: () => void = () => undefined): FeedbackQueue {
  let items: FeedbackItem[] = [];
  let nextId = 1;

  return {
    current: () => items[0] ?? null,
    pending: () => Math.max(0, items.length - 1),
    push(tone, message) {
      const item = { id: nextId++, tone, message };

      items = [...items, item];
      onChange();

      return item;
    },
    acknowledge() {
      const done = items[0] ?? null;

      items = items.slice(1);
      onChange();

      return done;
    },
  };
}
