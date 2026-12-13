import "server-only";

import { cache } from "react";

import type { DataSourceValue } from "@/components/auth/data-source";
import { toActionItem, uniqueLabels } from "@/lib/action-data/model";
import { loadActionPeople, loadActionRows, loadSelectablePeople, type PersonRow } from "@/lib/action-data/server";
import { getSessionState } from "@/lib/auth/session";
import { canCreateMeeting } from "@/lib/auth/capabilities";
import { getFeatureAccess } from "@/lib/auth/workflow-access";
import type { Meeting } from "@/lib/meeting-data/model";
import { detectMeetingModule, type ProbeClient } from "@/lib/meeting-data/availability";
import { getMeetingQueries } from "@/lib/meeting-data/server";
import { loadMinutes } from "@/lib/minute-data/server";
import { createClient } from "@/lib/supabase/server";

export type WorkflowData = {
  value: DataSourceValue;
  /** Label pengguna ini pada daftar orang (untuk layar yang mencocokkan nama, mis. "Tugas saya"). */
  selfLabel: string;
  /** Tindak lanjut tersedia di database. */
  actionsEnabled: boolean;
};

type OrgRow = { id: string; parent_id: string | null; kind: string; name: string; is_active: boolean };

/**
 * Sumber data layar alur kerja produksi: padanan `DataSourceValue` Mode Demo, dibaca dari database. Semua baris
 * dibatasi RLS dan fungsi database; tidak ada data contoh. `null` = modul rapat database belum diterapkan (layar
 * prototipe lama tidak berubah).
 */
export const loadWorkflowData = cache(async (): Promise<WorkflowData | null> => {
  const session = await getSessionState();

  if (session.status !== "ok") return null;

  const supabase = await createClient();

  if ((await detectMeetingModule(supabase as unknown as ProbeClient)) !== "enabled") return null;

  // Semua yang tidak saling bergantung dibaca bersamaan; hanya notulen yang menunggu daftar rapat (dan tugas, untuk rapat lama), tanpa
  // menahan pembacaan lain.
  const windowedRead = getMeetingQueries().then((queries): Promise<Meeting[]> => queries.listVisible());
  const actionRead = loadActionRows();
  const meetingsAndMinutes = async () => {
    const [windowed, actionRows] = await Promise.all([windowedRead, actionRead]);
    // Daftar rapat berjendela (window.ts): tugas dari rapat yang lebih lama tetap membawa rapat induknya.
    const known = new Set(windowed.map((m) => m.id));
    const missing = [...new Set((actionRows ?? []).map((a) => a.meeting_id).filter((mid): mid is string => !!mid && !known.has(mid)))];
    // Salinan baru: daftar berjendela dipakai bersama halaman lain dalam permintaan yang sama dan tidak boleh diubah.
    const older = missing.length ? ((await (await getMeetingQueries()).listByIds?.(missing.slice(0, 500))) ?? []) : [];
    const meetings = older.length ? [...windowed, ...older] : windowed;

    return { meetings, minutes: await loadMinutes(meetings) };
  };
  const [{ meetings, minutes }, actionRows, visiblePeople, selectable, access, org] = await Promise.all([
    meetingsAndMinutes(),
    actionRead,
    loadActionPeople(),
    loadSelectablePeople(),
    getFeatureAccess(),
    supabase.from("org_nodes").select("id, parent_id, kind, name, is_active"),
  ]);

  const people = new Map<string, PersonRow>();

  for (const p of [...(selectable ?? []), ...visiblePeople]) people.set(p.id, p);
  if (!people.has(session.user.id)) people.set(session.user.id, { id: session.user.id, full_name: session.user.fullName, position_label: null });

  const labels = uniqueLabels([...people.values()]);
  const nameOf = (id: string) => labels.get(id) ?? "(nama tidak tersedia)";
  const { id, role } = session.user;
  // Tombol "Buat Tindak Lanjut": sama dengan Demo (instruksi langsung, atau pimpinan/notulis/pengelola suatu rapat).
  const createAction = !!actionRows && !!selectable && (role === "ceo" || role === "direktur_unit" || canCreateMeeting(role) || meetings.some((m) => m.leaderId === id || m.notetakerId === id));

  return {
    actionsEnabled: !!actionRows,
    selfLabel: nameOf(id),
    value: {
      meetings,
      minutes: (minutes?.list ?? []).map((m) => m.minute),
      actions: (actionRows ?? []).map((row) => toActionItem(row, nameOf)),
      // Hanya pengguna yang berwenang menerima daftar pilihan; yang lain tidak memerlukannya.
      people: (selectable ?? []).map((p) => ({ id: p.id, name: nameOf(p.id), position: p.position_label ?? "", unitId: "", orgNodeIds: [] })),
      orgNodes: ((org.data ?? []) as OrgRow[]).filter((n) => n.is_active).map((n) => ({ id: n.id, name: n.name, kind: n.kind, parentId: n.parent_id })),
      permissions: { createMeeting: access.createMeeting, createAction },
    },
  };
});
