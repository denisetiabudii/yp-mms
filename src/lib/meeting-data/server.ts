import "server-only";

import { redirect } from "next/navigation";

import { detectMeetingModule, type ProbeClient } from "@/lib/meeting-data/availability";
import { createDatabaseMeetingQueries, type ReaderClient } from "@/lib/meeting-data/database";
import { createDummyMeetingQueries } from "@/lib/meeting-data/dummy";
import { withMinuteStatus } from "@/lib/minute-data/server";
import type { MeetingQueries } from "@/lib/meeting-data/types";
import { getSessionState } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

/**
 * Titik masuk server untuk membaca data rapat atas nama pengguna yang sedang masuk.
 *
 * Identitas diambil dari sesi di server, tidak pernah dari argumen. Pengguna yang belum masuk atau
 * diblokir dialihkan ke /login, sama seperti halaman detail rapat selama ini.
 *
 * INILAH SATU-SATUNYA TEMPAT yang memilih sumber data. Modul rapat database dipakai bila objeknya ADA di database
 * (migrasi 8 dan 10 sudah diterapkan; lihat availability.ts); bila belum ada, perilaku lama (dummy) tidak berubah.
 * Galat lain dilempar, tidak pernah jatuh diam-diam ke dummy. Tidak ada saklar lingkungan: yang menentukan adalah
 * keadaan database yang sebenarnya. Membaca memakai klien yang membawa sesi pengguna, sehingga RLS menentukan barisnya.
 */
export async function getMeetingQueries(): Promise<MeetingQueries> {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  const supabase = await createClient();

  if ((await detectMeetingModule(supabase as unknown as ProbeClient)) === "enabled") {
    return withMinuteStatus(createDatabaseMeetingQueries(supabase as unknown as ReaderClient), supabase);
  }

  return createDummyMeetingQueries({
    id: session.user.id,
    name: session.user.fullName,
    role: session.user.role,
  });
}
