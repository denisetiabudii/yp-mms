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

/**
 * Bagian data yang benar-benar dipakai layar pemanggil; daftar rapat selalu ikut. Tanpa argumen = semuanya (halaman rincian, laporan, pencarian).
 *  - names: nama pada tugas dan catatan (termasuk nama pengguna sendiri yang dicocokkan layar).
 *  - selectable: daftar pilihan orang; juga menentukan tombol "Buat Tindak Lanjut".
 */
export type WorkflowNeed = { minutes?: boolean; actions?: boolean; names?: boolean; selectable?: boolean; org?: boolean };

const EVERYTHING: Required<WorkflowNeed> = { minutes: true, actions: true, names: true, selectable: true, org: true };

type OrgRow = { id: string; parent_id: string | null; kind: string; name: string; is_active: boolean };

/**
 * Sumber data layar alur kerja produksi: padanan `DataSourceValue` Mode Demo, dibaca dari database. Semua baris
 * dibatasi RLS dan fungsi database; tidak ada data contoh. `null` = modul rapat database belum diterapkan (layar
 * prototipe lama tidak berubah).
 */
export function loadWorkflowData(need: WorkflowNeed = EVERYTHING): Promise<WorkflowData | null> {
  // Argumen primitif: cache() React membandingkannya per nilai, jadi halaman dan WorkflowSource berbagi satu pembacaan.
  return loadParts(!!need.minutes, !!need.actions, !!need.names, !!need.selectable, !!need.org);
}

/** Mulai membaca tanpa menunggu, supaya berjalan bersamaan dengan pembacaan halaman. Galatnya muncul di WorkflowSource yang menunggu. */
export function prefetchWorkflowData(need: WorkflowNeed) {
  loadWorkflowData(need).catch(() => undefined);
}

const loadParts = cache(async (withMinutes: boolean, withActions: boolean, withNames: boolean, withSelectable: boolean, withOrg: boolean): Promise<WorkflowData | null> => {
  const session = await getSessionState();

  if (session.status !== "ok") return null;

  const supabase = await createClient();

  if ((await detectMeetingModule(supabase as unknown as ProbeClient)) !== "enabled") return null;

  // Semua yang tidak saling bergantung dibaca bersamaan; hanya notulen yang menunggu daftar rapat (dan tugas, untuk rapat lama), tanpa
  // menahan pembacaan lain.
  const windowedRead = getMeetingQueries().then((queries): Promise<Meeting[]> => queries.listVisible());
  const actionRead = withActions ? loadActionRows() : Promise.resolve(null);
  const meetingsAndMinutes = async () => {
    const [windowed, actionRows] = await Promise.all([windowedRead, actionRead]);
    // Daftar rapat berjendela (window.ts): tugas dari rapat yang lebih lama tetap membawa rapat induknya.
    const known = new Set(windowed.map((m) => m.id));
    const missing = [...new Set((actionRows ?? []).map((a) => a.meeting_id).filter((mid): mid is string => !!mid && !known.has(mid)))];
    // Salinan baru: daftar berjendela dipakai bersama halaman lain dalam permintaan yang sama dan tidak boleh diubah.
    const older = missing.length ? ((await (await getMeetingQueries()).listByIds?.(missing.slice(0, 500))) ?? []) : [];
    const meetings = older.length ? [...windowed, ...older] : windowed;

    return { meetings, minutes: withMinutes ? await loadMinutes(meetings) : null };
  };
  // CEO adalah pengendali, bukan pelaksana: ditandai agar tidak ditawarkan sebagai PIC. Fungsi belum ada = tidak ada yang ditandai.
  const ceoRead = withSelectable ? Promise.resolve(supabase.rpc("meeting_ceo_ids")).then((r) => r, () => null) : Promise.resolve(null);
  // Penempatan orang: dasar pembatasan pilihan PIC/verifikator menurut cakupan rapatnya. Tidak berwenang atau belum ada = tidak disaring.
  const placementRead = withSelectable ? Promise.resolve(supabase.rpc("assignable_people_nodes")).then((r) => r, () => null) : Promise.resolve(null);
  const [{ meetings, minutes }, actionRows, visiblePeople, selectable, access, org, ceoResult, placementResult] = await Promise.all([
    meetingsAndMinutes(),
    actionRead,
    withNames ? loadActionPeople() : Promise.resolve([] as PersonRow[]),
    withSelectable ? loadSelectablePeople() : Promise.resolve(null),
    getFeatureAccess(),
    withOrg || withSelectable ? supabase.from("org_nodes").select("id, parent_id, kind, name, is_active") : Promise.resolve({ data: [] }),
    ceoRead,
    placementRead,
  ]);
  const placements = new Map<string, string[]>();

  if (placementResult && !placementResult.error) {
    for (const row of (placementResult.data ?? []) as { user_id: string; org_node_id: string }[]) placements.set(row.user_id, [...(placements.get(row.user_id) ?? []), row.org_node_id]);
  }
  const ceoIds = new Set(ceoResult && !ceoResult.error && Array.isArray(ceoResult.data) ? (ceoResult.data as unknown[]).filter((v): v is string => typeof v === "string") : []);

  const people = new Map<string, PersonRow>();

  for (const p of [...(selectable ?? []), ...visiblePeople]) people.set(p.id, p);
  if (!people.has(session.user.id)) people.set(session.user.id, { id: session.user.id, full_name: session.user.fullName, position_label: null });

  const labels = uniqueLabels([...people.values()]);
  const nameOf = (id: string) => labels.get(id) ?? "(nama tidak tersedia)";
  const { id, role } = session.user;
  // Tombol "Buat Tindak Lanjut": sama dengan Demo (instruksi langsung, atau pimpinan/notulis/pengelola suatu rapat).
  const createAction = !!actionRows && !!selectable && (role === "ceo" || role === "direktur_unit" || canCreateMeeting(role) || meetings.some((m) => m.leaderId === id || m.notetakerId === id));

  return {
    // Tugas yang tidak diminta halaman ini tidak berarti modulnya belum aktif.
    actionsEnabled: withActions ? !!actionRows : true,
    selfLabel: nameOf(id),
    value: {
      meetings,
      minutes: (minutes?.list ?? []).map((m) => m.minute),
      actions: (actionRows ?? []).map((row) => toActionItem(row, nameOf)),
      // Hanya pengguna yang berwenang menerima daftar pilihan; yang lain tidak memerlukannya.
      people: (selectable ?? []).map((p) => ({ id: p.id, name: nameOf(p.id), position: p.position_label ?? "", unitId: "", orgNodeIds: placements.get(p.id) ?? [], isCeo: ceoIds.has(p.id) })),
      orgNodes: ((org.data ?? []) as OrgRow[]).filter((n) => n.is_active).map((n) => ({ id: n.id, name: n.name, kind: n.kind, parentId: n.parent_id })),
      permissions: { createMeeting: access.createMeeting, createAction },
    },
  };
});
