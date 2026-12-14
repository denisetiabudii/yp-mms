import type { NextConfig } from "next";

/**
 * Mode Demo hanya tersedia bila NEXT_PUBLIC_DEMO_MODE_ENABLED persis "true" saat build. Bila tidak, kontrol
 * demo diganti stub kosong supaya kode demo (kontrol, store, data awal) tidak ikut dikirim ke halaman produksi.
 */
const demoEnabled = process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED === "true";

/**
 * Header keamanan untuk semua halaman: tidak dapat dibingkai situs lain (clickjacking), jenis berkas tidak ditebak, alamat
 * halaman tidak dibocorkan ke situs luar, kamera/mikrofon/lokasi dimatikan, formulir hanya dikirim ke aplikasi sendiri.
 */
const SECURITY_HEADERS = [
  // Minta peramban menyertakan model perangkat dan versi sistem, untuk daftar perangkat di Akun Saya dan audit log.
  { key: "Accept-CH", value: "Sec-CH-UA-Model, Sec-CH-UA-Platform-Version" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  /* config options here */
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // Halaman terlarang menjawab HTTP 403 lewat forbidden() (lihat lib/auth/guards dan app/(dashboard)/forbidden.tsx).
  // staleTimes.dynamic: halaman yang baru dibuka disimpan di peramban 30 detik, jadi berpindah balik ke halaman itu
  // langsung tampil (tanpa menunggu server). Setiap tulis lewat Server Action menghapus cache ini; data orang lain
  // yang berubah baru terlihat paling lama 30 detik kemudian atau saat halaman dimuat ulang.
  experimental: { authInterrupts: true, staleTimes: { dynamic: 30, static: 180 } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
    resolveAlias: demoEnabled
      ? {}
      : { "@/components/demo/demo-controller": "./src/components/demo/demo-controller-off.tsx" },
  },
};

export default nextConfig;
