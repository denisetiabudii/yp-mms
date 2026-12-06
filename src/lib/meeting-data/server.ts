import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";

import { detectMeetingModule, type ProbeClient } from "@/lib/meeting-data/availability";
import { createDatabaseMeetingQueries, type ReaderClient } from "@/lib/meeting-data/database";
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
 * (migrasi 8 dan 10 sudah diterapkan; lihat availability.ts); bila belum ada, pengguna dialihkan ke halaman penjelasan.
 * Galat lain dilempar. Tidak pernah ada jatuh diam-diam ke data dummy. Tidak ada saklar lingkungan: yang menentukan adalah
 * keadaan database yang sebenarnya. Membaca memakai klien yang membawa sesi pengguna, sehingga RLS menentukan barisnya.
 */
export const getMeetingQueries = cache(async (): Promise<MeetingQueries> => {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  const supabase = await createClient();

  if ((await detectMeetingModule(supabase as unknown as ProbeClient)) === "enabled") {
    const queries = withMinuteStatus(createDatabaseMeetingQueries(supabase as unknown as ReaderClient), supabase);
    // Layar yang memakai daftar ini dua kali dalam satu permintaan (halaman dan sumber data bersama) membaca basis data sekali.
    // Cakupannya SATU permintaan (React cache): tidak pernah dipakai bersama antarpengguna atau antarpermintaan.
    let visible: ReturnType<MeetingQueries["listVisible"]> | undefined;

    return { ...queries, listVisible: () => (visible ??= queries.listVisible()) };
  }

  // Produksi tidak pernah menampilkan data prototipe/dummy sebagai data nyata: modul yang belum ada dinyatakan terang-terangan.
  redirect(MODULE_UNAVAILABLE_PATH);
});

/** Halaman penjelasan (tanpa data) bila tabel modul rapat belum ada di database ini. */
export const MODULE_UNAVAILABLE_PATH = "/modul-belum-tersedia";
