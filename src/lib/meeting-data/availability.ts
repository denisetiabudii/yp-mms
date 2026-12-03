/**
 * Apakah modul rapat berbasis database tersedia di lingkungan ini? Dijawab dengan MENCOBA objek yang dibutuhkan
 * (tabel `meeting_types` dari migrasi 8 dan fungsi `visible_people` dari migrasi 10), bukan dengan saklar lingkungan.
 *
 *  - Objek belum ada (migrasi belum diterapkan): "not_enabled" -> halaman memakai perilaku lama (dummy), tidak berubah.
 *  - Galat lain (jaringan, izin, dst.): DILEMPAR. Tidak pernah diam-diam jatuh ke data dummy, supaya data tiruan tidak
 *    tampil sebagai data nyata ketika database sebenarnya bermasalah.
 */

import { classifyDirectoryError } from "@/lib/meeting-data/directory";

type DbError = { code?: string; message?: string } | null | undefined;

export interface ProbeClient {
  from(table: string): { select(columns: string): { limit(n: number): PromiseLike<{ data: unknown; error: DbError }> } };
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: DbError }>;
}

export type MeetingModuleState = "enabled" | "not_enabled";

export async function detectMeetingModule(client: ProbeClient): Promise<MeetingModuleState> {
  const [table, fn] = await Promise.all([client.from("meeting_types").select("id").limit(1), client.rpc("visible_people", { p_ids: [] })]);

  for (const result of [table, fn]) {
    if (!result.error) continue;
    if (classifyDirectoryError(result.error) === "not_enabled") return "not_enabled";

    throw new Error(`Pemeriksaan modul rapat gagal: ${result.error.code ?? "?"}`);
  }

  return "enabled";
}
