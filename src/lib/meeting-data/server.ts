import "server-only";

import { redirect } from "next/navigation";

import { createDummyMeetingQueries } from "@/lib/meeting-data/dummy";
import type { MeetingQueries } from "@/lib/meeting-data/types";
import { getSessionState } from "@/lib/auth/session";

/**
 * Titik masuk server untuk membaca data rapat atas nama pengguna yang sedang masuk.
 *
 * Identitas diambil dari sesi di server, tidak pernah dari argumen. Pengguna yang belum masuk atau
 * diblokir dialihkan ke /login, sama seperti halaman detail rapat selama ini.
 *
 * INILAH SATU-SATUNYA TEMPAT yang memilih sumber data. Saat ini selalu dummy. Beralih ke database
 * (belum disetujui) berarti mengganti baris di bawah, tanpa menyentuh halaman. Tidak ada saklar
 * lingkungan sengaja: sumber data langsung tidak boleh aktif karena salah konfigurasi.
 */
export async function getMeetingQueries(): Promise<MeetingQueries> {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  return createDummyMeetingQueries({
    id: session.user.id,
    name: session.user.fullName,
    role: session.user.role,
  });
}
