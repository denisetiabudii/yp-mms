/** Keadaan kunci rapat (migrasi 20270228000000), untuk layar. Database tetap yang menegakkan; ini hanya petunjuk tampilan. */
export type LockInfo = { locked: boolean; lockedAt: string | null; lockedBy: string | null; auto: boolean; lockable: boolean };

type Row = { locked: boolean; locked_at: string | null; locked_by_name: string | null; auto_locked: boolean; lockable: boolean };
type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };

/** `undefined` bila fungsinya belum ada di database (sebelum migrasi): rapat dianggap tidak terkunci. */
export async function loadLockInfo(supabase: Rpc, meetingId: string): Promise<LockInfo | undefined> {
  const res = await supabase.rpc("meeting_lock_info", { p_meeting: meetingId });

  if (res.error) return undefined;

  const row = ((res.data ?? []) as Row[])[0];

  return row ? { locked: row.locked, lockedAt: row.locked_at, lockedBy: row.locked_by_name, auto: row.auto_locked, lockable: row.lockable } : undefined;
}
