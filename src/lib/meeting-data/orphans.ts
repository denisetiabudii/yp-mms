import "server-only";

import type { OrphanMeeting } from "@/app/(dashboard)/users/coordination/coordination-view";
import { CLASSIFICATION_LABEL } from "@/domain/labels";
import { accountLabel } from "@/lib/account-label";
import { formatDateTime } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

type Row = { meeting_id: string; meeting_number: string | null; classification: keyof typeof CLASSIFICATION_LABEL; unit_name: string; starts_at: string; created_at: string; created_by_name: string | null; primary_name: string | null; primary_placement: string | null; primary_status: string };
type Person = { user_id: string; full_name: string; position_label: string; can_manage: boolean };

/** Batas hari tidak aktif; `null` bila migrasi 20261231000000 belum diterapkan. */
export async function loadIdleDays(): Promise<number | null> {
  const { data, error } = await (await createClient()).rpc("primary_idle_days");

  return error ? null : Number(data);
}

/** Rapat yang perlu dikoordinasikan Super Admin. `null` = migrasi 20261230000000 belum diterapkan (bagian disembunyikan). */
export async function loadOrphanMeetings(): Promise<OrphanMeeting[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_orphaned_meetings");

  if (error) return null;

  return Promise.all(
    ((data ?? []) as Row[]).slice(0, 30).map(async (m) => {
      const people = await supabase.rpc("admin_orphan_candidates", { p_meeting: m.meeting_id });

      return {
        id: m.meeting_id,
        number: m.meeting_number ?? `Rapat ${m.meeting_id.slice(0, 8)}`,
        classification: CLASSIFICATION_LABEL[m.classification] ?? m.classification,
        unit: m.unit_name,
        when: formatDateTime(m.starts_at),
        createdAt: formatDateTime(m.created_at),
        createdBy: m.created_by_name ?? "Akun telah dihapus",
        primaryName: m.primary_name ? accountLabel(m.primary_name, m.primary_placement) : "(tidak ada)",
        primaryStatus: m.primary_status,
        people: ((people.data ?? []) as Person[]).map((p) => ({ id: p.user_id, name: p.full_name, placement: p.position_label, canManage: p.can_manage })),
      };
    }),
  );
}
