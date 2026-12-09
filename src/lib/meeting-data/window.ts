/**
 * Jendela pemuatan daftar rapat (PRD §9 Kinerja: halaman tetap cepat saat data bertambah).
 *
 * Daftar Rapat, Notulen, Keputusan, Kalender, Persetujuan, dan Dasbor memuat rapat yang mulai sejak LIST_WINDOW_MONTHS bulan lalu
 * (termasuk semua rapat yang akan datang), paling banyak LIST_MAX baris, diurutkan dari yang terbaru. Penyaringan dan pembatasan
 * dilakukan di basis data (RLS + indeks starts_at), bukan di peramban. Rapat yang lebih lama tetap dapat dibuka langsung dan dicari
 * lewat Arsip Rapat, yang berpaginasi di server (pencarian terindeks). Tugas terbuka dari rapat lama tetap membawa rapat induknya.
 */
export const LIST_WINDOW_MONTHS = 12;
export const LIST_MAX = 1000;

/** Awal jendela (ISO, UTC): tanggal 1 bulan yang sama LIST_WINDOW_MONTHS bulan lalu, agar jendela stabil sepanjang bulan. */
export function listWindowStart(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - LIST_WINDOW_MONTHS, 1)).toISOString();
}
