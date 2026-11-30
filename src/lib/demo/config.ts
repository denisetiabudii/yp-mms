/**
 * Konfigurasi Mode Demo. File ini murni (tanpa impor server/Supabase) karena dipakai juga oleh proxy.
 *
 * Mode Demo adalah lingkungan lokal di browser (Zustand + LocalStorage), TANPA database dan TANPA
 * Supabase. Ketersediaannya dikendalikan variabel lingkungan saat build:
 *
 *   NEXT_PUBLIC_DEMO_MODE_ENABLED=true
 *
 * Hanya nilai persis "true" yang mengaktifkan. Nilai lain (kosong, "TRUE", "1", "true ") = nonaktif,
 * supaya demo tidak terbuka karena salah ketik. Nilai ini dibakukan saat build (NEXT_PUBLIC_*), jadi
 * ketersediaan ditentukan per build/deployment.
 */
export function parseDemoFlag(value: string | undefined): boolean {
  return value === "true";
}

export const DEMO_MODE_ENABLED = parseDemoFlag(process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED);

/** Awalan rute demo. Tidak ada rute produksi di bawahnya. */
export const DEMO_BASE_PATH = "/demo";

/**
 * Persis "/demo" atau "/demo/...". Sengaja ketat dan peka huruf besar-kecil: "/demonstration",
 * "/demo-x", "/DEMO" dan "//demo" BUKAN rute demo, sehingga tetap diperlakukan sebagai rute
 * terlindungi oleh proxy.
 */
export function isDemoPath(pathname: string): boolean {
  return pathname === DEMO_BASE_PATH || pathname.startsWith(`${DEMO_BASE_PATH}/`);
}
