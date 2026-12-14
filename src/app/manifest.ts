import type { MetadataRoute } from "next";

/**
 * Manifest aplikasi web (PWA): YP-MMS bisa dipasang di layar utama ponsel dan terbuka tanpa bilah alamat peramban.
 * Tidak ada service worker: aplikasi tetap butuh internet dan tidak menyimpan data rapat di perangkat.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "YP-MMS · Yuk Peduli Meeting Management",
    short_name: "YP-MMS",
    description: "Sistem manajemen rapat dan notulen Yuk Peduli Grup.",
    lang: "id",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
