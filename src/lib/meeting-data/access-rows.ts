import "server-only";

import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

/** Izin akses dan penanggung jawab satu rapat. Kolom migrasi 20261228000000 belum ada: dibaca bentuk lama. */
export async function loadAccessRows(db: Db, meetingId: string) {
  const full = await db.from("meeting_access").select("user_id, note, can_edit").eq("meeting_id", meetingId);
  const result = full.error ? await db.from("meeting_access").select("user_id, note").eq("meeting_id", meetingId) : full;

  return { rows: (result.data ?? []) as { user_id: string; note: string | null; can_edit?: boolean }[] };
}

export async function loadManagerRows(db: Db, meetingId: string) {
  const full = await db.from("meeting_managers").select("user_id, is_primary").eq("meeting_id", meetingId);
  const result = full.error ? await db.from("meeting_managers").select("user_id").eq("meeting_id", meetingId) : full;

  return { rows: (result.data ?? []) as { user_id: string; is_primary?: boolean }[] };
}
