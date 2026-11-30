/**
 * PROTOTIPE SAJA — BUKAN sumber otorisasi.
 *
 * Modul ini hanya menyaring DATA DUMMY (src/lib/meetings.ts, minutes.ts, actions.ts) agar layar
 * prototipe tidak menampilkan apa yang PRD larang. Penegak akses yang sebenarnya adalah
 *   1) RLS Postgres: public.can_view_meeting() + kebijakan tabel (supabase/migrations), dan
 *   2) pemeriksaan Server Action / Route Handler dengan sesi pengguna.
 * Apa pun yang sudah terkirim ke browser dapat dibaca pengguna, jadi penyaringan di sini
 * TIDAK boleh dianggap otorisasi, dan kode produksi (Server Action, route.ts) tidak boleh
 * mengimpor modul ini (dijaga oleh tests/unit/authorization-boundary.test.ts).
 *
 * Aturan ini sengaja TIDAK lebih longgar dari can_view_meeting() pada hal yang dilarang PRD:
 *  - Rahasia  : hanya pimpinan/notulis/peserta. Role apa pun (termasuk super_admin dan ceo)
 *               TIDAK otomatis melihat (PRD 5.1, 15.1; PRD 20.2 no.1 belum diputuskan).
 *  - Internal : terlibat langsung, atau role manajerial yang sama dengan database
 *               (ceo, direktur_unit, manager, kepala_divisi). super_admin TIDAK otomatis.
 *  - Umum     : tampil.
 *
 * Batasan yang diketahui (hanya prototipe): data dummy tidak punya id pengguna Supabase, jadi
 * "terlibat" dicocokkan lewat nama tampilan dan cakupan unit/departemen tidak dapat diterapkan.
 * Di database, nama tidak pernah memberi akses (tests/db/meetings-rls.test.ts) dan cakupan unit
 * ditegakkan penuh. Pencocokan nama ini hilang ketika modul dummy diganti query database.
 */

import type { AppRole } from "@/lib/auth/roles";
import type { ActionItem } from "@/lib/actions";
import { getMeeting, type Meeting } from "@/lib/meetings";

/** `id` adalah id pengguna Supabase (stabil); `name` hanya untuk mencocokkan data dummy. */
export type Viewer = { id: string; name: string; role: AppRole };

/** Sama dengan daftar role pada cabang 'internal' di can_view_meeting(). */
const INTERNAL_ROLES: readonly AppRole[] = ["ceo", "direktur_unit", "manager", "kepala_divisi"];

/** PRD 5: hanya Direktur/Mudir yang disebut mengelola rapat unitnya; selebihnya pimpinan & notulis. */
const MANAGE_ROLES: readonly AppRole[] = ["direktur_unit"];

/** PROTOTIPE: keterlibatan dicocokkan lewat nama karena data dummy tidak punya id pengguna. */
export function prototypeIsInvolved(meeting: Meeting, viewer: Viewer) {
  return (
    meeting.leader === viewer.name ||
    meeting.notetaker === viewer.name ||
    meeting.participants.some((p) => p.name === viewer.name)
  );
}

export function prototypeCanViewMeeting(meeting: Meeting, viewer: Viewer) {
  if (meeting.classification === "Umum") return true;
  if (prototypeIsInvolved(meeting, viewer)) return true;

  // Rahasia: tidak ada jalur lewat role. Internal: hanya role manajerial seperti di database.
  return meeting.classification === "Internal" && INTERNAL_ROLES.includes(viewer.role);
}

/** Tidak ada hak mengelola atas rapat yang tidak boleh dilihat. Penegakan sebenarnya di server + RLS. */
export function prototypeCanManageMeeting(meeting: Meeting, viewer: Viewer) {
  if (!prototypeCanViewMeeting(meeting, viewer)) return false;

  return (
    meeting.leader === viewer.name ||
    meeting.notetaker === viewer.name ||
    MANAGE_ROLES.includes(viewer.role)
  );
}

/** Role yang melihat tugas tanpa rapat asal (instruksi pimpinan). super_admin tidak otomatis (PRD 5). */
const DIRECT_TASK_ROLES: readonly AppRole[] = ["ceo", "direktur_unit"];

/**
 * Tugas dari rapat mengikuti keterlihatan rapatnya (tugas dari rapat yang tidak boleh dilihat ikut
 * tersembunyi). Tugas tanpa rapat asal hanya untuk pihak yang terlibat langsung atau role pimpinan.
 */
export function prototypeCanViewAction(item: ActionItem, viewer: Viewer) {
  if (item.meetingId) {
    const meeting = getMeeting(item.meetingId);

    return !!meeting && prototypeCanViewMeeting(meeting, viewer);
  }

  return (
    item.pic === viewer.name ||
    item.verifier === viewer.name ||
    item.supporters.includes(viewer.name) ||
    DIRECT_TASK_ROLES.includes(viewer.role)
  );
}
