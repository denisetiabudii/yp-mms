/**
 * Penyimpanan LocalStorage untuk Mode Demo, aman dipakai di Next.js:
 *  - Tidak pernah menyentuh `window` di server (render server tidak membaca penyimpanan).
 *  - Galat kuota, mode privat, atau penyimpanan diblokir tidak membuat aplikasi rusak: status disimpan di memori
 *    dan galatnya dilaporkan lewat `onError`.
 *  - Data rusak (JSON tidak valid) TIDAK ditimpa diam-diam: salinan mentah disimpan ke kunci cadangan
 *    sebelum pemulihan.
 *
 * Catatan: LocalStorage hanya berlaku di peramban dan origin yang sama (tidak lintas perangkat).
 */

import type { StateStorage } from "zustand/middleware";

export const DEMO_STORAGE_KEY = "yp-mms-demo";
export const DEMO_CORRUPT_BACKUP_KEY = "yp-mms-demo:corrupt-backup";

export type StorageEvents = { onError?: (message: string) => void; onCorrupt?: () => void };

export function createDemoStorage(events: StorageEvents = {}, getBackend: () => Storage | undefined = defaultBackend): StateStorage {
  return {
    getItem(name) {
      const backend = getBackend();

      if (!backend) return null;

      try {
        const raw = backend.getItem(name);

        if (raw === null) return null;

        try {
          JSON.parse(raw);
        } catch {
          try {
            backend.setItem(DEMO_CORRUPT_BACKUP_KEY, raw);
          } catch {
            // cadangan gagal: tetap lanjut memulihkan
          }

          backend.removeItem(name);
          events.onCorrupt?.();

          return null;
        }

        return raw;
      } catch {
        events.onError?.("Penyimpanan browser tidak dapat dibaca.");

        return null;
      }
    },

    setItem(name, value) {
      const backend = getBackend();

      if (!backend) return;

      try {
        backend.setItem(name, value);
      } catch {
        events.onError?.("Penyimpanan browser penuh atau diblokir. Perubahan terakhir tidak tersimpan setelah halaman dimuat ulang.");
      }
    },

    removeItem(name) {
      try {
        getBackend()?.removeItem(name);
      } catch {
        events.onError?.("Penyimpanan browser tidak dapat dihapus.");
      }
    },
  };
}

function defaultBackend(): Storage | undefined {
  if (typeof window === "undefined") return undefined;

  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
