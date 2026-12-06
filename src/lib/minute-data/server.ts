import "server-only";

import { classifyDirectoryError } from "@/lib/meeting-data/directory";
import type { Meeting } from "@/lib/meeting-data/model";
import type { MeetingQueries } from "@/lib/meeting-data/types";
import { MINUTE_STATUS_FROM_DB, toMinute, type DbMinuteStatus, type MinuteEventRow, type MinuteRow, type MinuteVersionRow } from "@/lib/minute-data/model";
import type { Minute } from "@/lib/minutes";
import { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

export type LoadedMinutes = {
  /** `workflow` = alur pengajuan, tinjauan, dan amandemen tersedia di database. */
  workflow: boolean;
  list: { minute: Minute; version: number }[];
};

/**
 * Notulen (dengan riwayat dan versi) untuk rapat yang diberikan; baris dibatasi RLS sesuai keterlihatan rapat.
 * `null` = penyimpanan notulen belum diterapkan di database.
 */
export async function loadMinutes(meetings: readonly Meeting[]): Promise<LoadedMinutes | null> {
  const supabase = await createClient();
  const ids = meetings.map((m) => m.id);

  if (ids.length === 0) return { workflow: true, list: [] };

  // Tiga pembacaan ini tidak saling bergantung: dijalankan bersamaan (satu putaran jaringan, bukan tiga berurutan).
  // Tabel versi ada hanya sesudah alur persetujuan diterapkan; kolom persetujuan ikut migrasi yang sama.
  const APPROVAL = "meeting_id, status, content, row_version, approved_by, approved_at";
  const [versions, firstRows, events] = await Promise.all([
    supabase.from("minute_versions").select("meeting_id, version, saved_at, saved_by, reason, content").in("meeting_id", ids),
    supabase.from("meeting_minutes").select(APPROVAL).in("meeting_id", ids),
    supabase.from("minute_events").select("id, meeting_id, at, actor_id, action, note").in("meeting_id", ids),
  ]);
  const workflow = !versions.error;

  if (versions.error && classifyDirectoryError(versions.error) !== "not_enabled") throw new Error(`Gagal membaca versi notulen: ${versions.error.code ?? "?"}`);

  // Kolom persetujuan belum ada (42703) = alur persetujuan belum diterapkan: baca tanpa kolom itu, seperti sebelumnya.
  const rows = firstRows.error?.code === "42703" ? await supabase.from("meeting_minutes").select("meeting_id, status, content, row_version").in("meeting_id", ids) : firstRows;

  if (rows.error) {
    if (classifyDirectoryError(rows.error) === "not_enabled") return null;
    throw new Error(`Gagal membaca notulen: ${rows.error.code ?? "?"}`);
  }

  if (events.error) throw new Error(`Gagal membaca riwayat notulen: ${events.error.code ?? "?"}`);

  const minuteRows = (rows.data ?? []) as unknown as (MinuteRow & { meeting_id: string })[];
  const eventRows = (events.data ?? []) as (MinuteEventRow & { meeting_id: string })[];
  const versionRows = (versions.data ?? []) as (MinuteVersionRow & { meeting_id: string })[];
  const actorIds = [...new Set([...eventRows.map((e) => e.actor_id), ...versionRows.map((v) => v.saved_by), ...minuteRows.flatMap((r) => (r.content.decisions ?? []).map((d) => d.ownerId).filter((id): id is string => !!id)), ...minuteRows.map((r) => r.approved_by).filter((id): id is string => !!id)])];
  const people = actorIds.length ? await supabase.rpc("visible_people", { p_ids: actorIds }) : { data: [], error: null };
  const names = new Map(((people.data ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const byMeeting = new Map(meetings.map((m) => [m.id, m]));

  return {
    workflow,
    list: minuteRows.flatMap((row) => {
      const meeting = byMeeting.get(row.meeting_id);

      if (!meeting) return [];

      return [{ minute: toMinute(meeting, row, eventRows.filter((e) => e.meeting_id === meeting.id), names, versionRows.filter((v) => v.meeting_id === meeting.id)), version: row.row_version }];
    }),
  };
}

/** Notulen satu rapat. `null` = penyimpanan notulen belum diterapkan di database. */
export async function loadMinute(meeting: Meeting): Promise<{ minute: Minute; version: number; workflow: boolean } | null> {
  const loaded = await loadMinutes([meeting]);

  if (!loaded) return null;

  const found = loaded.list[0] ?? { minute: toMinute(meeting, null, [], new Map()), version: 0 };

  return { ...found, workflow: loaded.workflow };
}

async function statuses(supabase: Client, ids: string[]): Promise<Map<string, { status: DbMinuteStatus; decisions: number }>> {
  if (ids.length === 0) return new Map();

  const res = await supabase.from("meeting_minutes").select("meeting_id, status, content").in("meeting_id", ids);

  if (res.error) {
    // Modul belum diterapkan: keadaan yang benar adalah "Belum dibuat".
    if (classifyDirectoryError(res.error) === "not_enabled") return new Map();
    throw new Error(`Gagal membaca status notulen: ${res.error.code ?? "?"}`);
  }

  return new Map(((res.data ?? []) as { meeting_id: string; status: DbMinuteStatus; content?: { decisions?: unknown[] } }[]).map((r) => [r.meeting_id, { status: r.status, decisions: r.content?.decisions?.length ?? 0 }]));
}

async function actionCounts(supabase: Client, ids: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();

  if (ids.length === 0) return counts;

  const res = await supabase.from("action_items").select("meeting_id, status").in("meeting_id", ids);

  if (res.error) {
    if (classifyDirectoryError(res.error) === "not_enabled") return counts;
    throw new Error(`Gagal membaca jumlah tindak lanjut: ${res.error.code ?? "?"}`);
  }

  for (const r of (res.data ?? []) as { meeting_id: string; status: string }[]) if (r.status !== "dibatalkan") counts.set(r.meeting_id, (counts.get(r.meeting_id) ?? 0) + 1);

  return counts;
}

/** Lengkapi rapat database dengan status notulen, jumlah keputusan, dan jumlah tindak lanjutnya. */
export function withMinuteStatus(queries: MeetingQueries, supabase: Client): MeetingQueries {
  const apply = async (meetings: Meeting[]) => {
    const ids = meetings.map((m) => m.id);
    const [found, counts] = await Promise.all([statuses(supabase, ids), actionCounts(supabase, ids)]);

    return meetings.map((m) => {
      const minute = found.get(m.id);

      return {
        ...m,
        minuteStatus: minute ? MINUTE_STATUS_FROM_DB[minute.status] : m.minuteStatus,
        decisionCount: minute?.decisions ?? m.decisionCount,
        actionItemCount: counts.get(m.id) ?? m.actionItemCount,
      };
    });
  };

  return {
    async listVisible() {
      return apply(await queries.listVisible());
    },
    async listByIds(ids) {
      return apply((await queries.listByIds?.(ids)) ?? []);
    },
    async getById(id) {
      const detail = await queries.getById(id);

      return detail && { ...detail, meeting: (await apply([detail.meeting]))[0]! };
    },
  };
}
