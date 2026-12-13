import "server-only";

import { cache } from "react";

import { actionNumber } from "@/lib/action-data/model";
import { loadActionPeople } from "@/lib/action-data/server";
import { nowJakartaIso, todayJakarta } from "@/lib/actions";
import { wibDateTime } from "@/lib/meeting-data/database";
import { classifyDirectoryError } from "@/lib/meeting-data/directory";
import { buildNotificationFeed, reminderWindow, type NotificationFeed, type NotificationMeetingRow, type PendingState, type StoredNotificationRow } from "@/lib/notification-data/model";
import { createClient } from "@/lib/supabase/server";

const MEETING_COLUMNS = "id, title, starts_at, location, status, meeting_participants(user_id)";
const BASE_COLUMNS = "id, kind, entity_type, meeting_id, message, created_at, read_at";
/** Riwayat yang ditampilkan; yang lebih lama tetap tersimpan. */
const LIMIT = 200;

type Res = { data: unknown; error: { code?: string; message?: string } | null };
type Client = Awaited<ReturnType<typeof createClient>>;

function rows<T>(res: Res, what: string): T[] {
  if (res.error) throw new Error(`Gagal membaca ${what}: ${res.error.code ?? "?"}`);

  return (res.data ?? []) as T[];
}

type ActionPendingRow = { id: string; seq: number; title: string; status: string; pic_id: string; verifier_id: string; deadline_at: string; updated_at: string };

/** Keadaan tertunda untuk pengingat notulen dan tugas; hanya dipanggil bila modul tindak lanjut sudah ada. */
async function loadPending(supabase: Client, userId: string): Promise<PendingState> {
  const [minutes, actions] = await Promise.all([
    supabase.from("meeting_minutes").select("meeting_id, status, updated_at, meetings(title, leader_id, notetaker_id)").in("status", ["menunggu_review", "revisi", "ditolak"]),
    supabase.from("action_items").select("id, seq, title, status, pic_id, verifier_id, deadline_at, updated_at"),
  ]);
  const actionRows = rows<ActionPendingRow>(actions, "tugas");
  // Nama orang hanya dipakai pada pengingat verifikasi. Memuatnya mahal, sedangkan fungsi ini berjalan di SETIAP halaman
  // (angka lonceng): ambil hanya bila memang ada tugas yang menunggu verifikasi pengguna ini.
  const people = actionRows.some((a) => a.verifier_id === userId && a.status === "menunggu_verifikasi") ? await loadActionPeople() : [];
  const names = new Map(people.map((p) => [p.id, p.full_name]));

  return {
    now: nowJakartaIso(),
    minutes: rows<PendingState["minutes"][number]>(minutes, "notulen tertunda"),
    actions: actionRows.map((a) => {
      const deadline = wibDateTime(a.deadline_at);

      return { id: a.id, number: actionNumber(a.seq), title: a.title, status: a.status, pic_id: a.pic_id, verifier_id: a.verifier_id, picName: a.pic_id === userId ? "Anda" : (names.get(a.pic_id) ?? "PIC"), date: deadline.date, time: deadline.time, updated_at: a.updated_at };
    }),
  };
}

/**
 * Notifikasi pengguna yang sedang masuk (RLS membatasi barisnya). `null` = modul notifikasi belum diterapkan di database.
 * Galat lain dilempar; tidak pernah diganti data contoh.
 */
export const loadNotificationFeed = cache(async (userId: string): Promise<NotificationFeed | null> => {
  const supabase = await createClient();
  const select = (columns: string) => supabase.from("notifications").select(columns).order("created_at", { ascending: false }).limit(LIMIT);
  let stored: Res = await select(`${BASE_COLUMNS}, action_id, title, links`);

  // 42703: judul dan tombol notifikasi belum diterapkan (20270125000000).
  if (stored.error?.code === "42703") stored = await select(`${BASE_COLUMNS}, action_id`);
  // 42703: kolom belum ada = modul tindak lanjut belum diterapkan; perilaku sebelumnya dipertahankan.
  const withActions = stored.error?.code !== "42703";

  if (!withActions) stored = await select(BASE_COLUMNS);
  if (stored.error && classifyDirectoryError(stored.error) === "not_enabled") return null;

  const list = rows<StoredNotificationRow>(stored, "notifikasi");
  const today = todayJakarta();
  const window = reminderWindow(today);
  const pending = withActions ? await loadPending(supabase, userId) : undefined;
  const ids = [...new Set(list.map((n) => n.meeting_id).filter((id): id is string => !!id))];

  const [referenced, upcoming, reads] = await Promise.all([
    ids.length || pending?.minutes.length ? supabase.from("meetings").select(MEETING_COLUMNS).in("id", [...new Set([...ids, ...(pending?.minutes ?? []).map((m) => m.meeting_id)])]) : Promise.resolve({ data: [], error: null }),
    supabase.from("meetings").select(MEETING_COLUMNS).eq("status", "dijadwalkan").gte("starts_at", window.from).lt("starts_at", window.before),
    supabase.from("notification_reads").select("key"),
  ]);

  const meetings = new Map<string, NotificationMeetingRow>();

  for (const m of [...rows<NotificationMeetingRow>(referenced, "rapat"), ...rows<NotificationMeetingRow>(upcoming, "rapat")]) meetings.set(m.id, m);

  return buildNotificationFeed(userId, list, [...meetings.values()], rows<{ key: string }>(reads, "status baca").map((r) => r.key), today, pending);
});
