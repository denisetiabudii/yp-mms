import * as React from "react";
import NextLink from "next/link";

/**
 * `next/link` dengan prefetch MATI sebagai bawaan. Halaman aplikasi ini dinamis dan khusus tiap pengguna, jadi memuat tujuan tautan
 * di muka hampir tidak menghemat waktu, tetapi setiap permintaan itu menjalankan pemeriksaan sesi di proxy (2 kueri database).
 * Satu halaman dengan puluhan tautan (menu, kartu, baris tabel) pernah memicu puluhan permintaan sekaligus. Tautan tertentu tetap dapat
 * menyalakannya dengan `prefetch` eksplisit.
 */
export default function Link(props: React.ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
