/**
 * Tanggal simulasi Mode Demo. Hanya diisi oleh layout demo di klien; di produksi dan di server nilainya
 * selalu null sehingga todayJakarta() memakai tanggal nyata. Semua perhitungan "hari ini" (terlambat,
 * mendekati deadline, kalender, dasbor, notifikasi) lewat todayJakarta(), jadi satu jam untuk semua halaman.
 */
let simulatedToday: string | null = null;
/** Momen simulasi lengkap (ISO, WIB) untuk perhitungan tenggat berwaktu (PRD 8.2, 14.3). Null = tidak diatur. */
let simulatedNow: string | null = null;
const listeners = new Set<() => void>();

export function setSimulatedToday(date: string | null) {
  const next = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;

  if (next === simulatedToday) return;

  simulatedToday = next;
  if (!next) simulatedNow = null;
  listeners.forEach((listener) => listener());
}

/** Dipasang bersama tanggal simulasi oleh layout demo. Tidak memberi tahu pendengar: tanggal tidak berubah. */
export function setSimulatedNow(iso: string | null) {
  simulatedNow = iso && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso) ? iso : null;
}

export function getSimulatedNow(): string | null {
  return simulatedNow;
}

export function getSimulatedToday(): string | null {
  return simulatedToday;
}

/** Untuk useSyncExternalStore: komponen dirender ulang saat tanggal simulasi berubah. */
export function subscribeSimulatedToday(listener: () => void) {
  listeners.add(listener);

  return () => void listeners.delete(listener);
}
