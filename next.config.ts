import type { NextConfig } from "next";

/**
 * Mode Demo hanya tersedia bila NEXT_PUBLIC_DEMO_MODE_ENABLED persis "true" saat build. Bila tidak, kontrol
 * demo diganti stub kosong supaya kode demo (kontrol, store, data awal) tidak ikut dikirim ke halaman produksi.
 */
const demoEnabled = process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED === "true";

const nextConfig: NextConfig = {
  /* config options here */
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
