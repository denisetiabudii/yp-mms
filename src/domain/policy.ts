/**
 * Aturan akses domain (adapter-netral, fungsi murni).
 *
 * PENTING: ini SIMULASI aturan untuk Mode Demo dan petunjuk tampilan. Ini BUKAN penegak keamanan
 * produksi. Keamanan sebenarnya tetap RLS Postgres, fungsi database, dan pemeriksaan sisi server.
 *
 * Sumber aturan (prinsip "terdokumentasi atau ditolak": bila tidak didefinisikan, ditolak):
 *  - Keterlihatan rapat = port can_view_meeting() (supabase/migrations/20261116000000_meeting_core_schema.sql;
 *    docs/phase1-database-design.md bagian 4). Tes konformansi: tests/db/demo-visibility-conformance.test.ts.
 *  - Kewenangan peran = PRD bagian 5 dan 7. Lihat docs/demo-mode/feature-inventory.md (asumsi A4-A9).
 */

import type { ActionRec, Actor, AppRole, DemoDb, MeetingRec, MinuteRec, OrgNode } from "@/domain/types";

/** Role yang menjadi "pemegang kewenangan" pada cakupan organisasi (sama dengan cabang 'internal' di database). */
export const SCOPE_ROLES: readonly AppRole[] = ["ceo", "direktur_unit", "manager", "kepala_divisi"];

/** PRD bagian 5: role yang "mengelola rapat" pada cakupannya. CEO dan Super Admin tidak termasuk. */
export const MEETING_MANAGER_ROLES: readonly AppRole[] = ["direktur_unit", "manager", "kepala_divisi"];

/** Instruksi langsung tanpa rapat (PRD bagian 7 "instruksi pimpinan"); sama dengan aturan prototipe yang ada. */
export const DIRECT_INSTRUCTION_ROLES: readonly AppRole[] = ["ceo", "direktur_unit"];

export const ADMIN_ROLES: readonly AppRole[] = ["super_admin"];

const byId = <T extends { id: string }>(list: readonly T[], id: string | null | undefined) =>
  id ? list.find((item) => item.id === id) : undefined;

export function getProfile(db: DemoDb, userId: string) {
  return byId(db.profiles, userId);
}

/** Akun valid = aktif. Padanan is_session_valid() (tanpa token). */
export function isActiveUser(db: DemoDb, userId: string) {
  return !!getProfile(db, userId)?.isActive;
}

/** Node + seluruh turunannya (padanan rekursi my_org_scope()). Aman terhadap siklus. */
export function descendantsOf(db: DemoDb, rootIds: readonly string[]): Set<string> {
  const scope = new Set<string>(rootIds);
  let grew = true;

  while (grew) {
    grew = false;

    for (const node of db.orgNodes) {
      if (node.parentId && scope.has(node.parentId) && !scope.has(node.id)) {
        scope.add(node.id);
        grew = true;
      }
    }
  }

  return scope;
}

/** Cakupan organisasi pengguna: node penugasannya beserta turunan. */
export function orgScope(db: DemoDb, userId: string): Set<string> {
  return descendantsOf(
    db,
    db.assignments.filter((a) => a.userId === userId).map((a) => a.orgNodeId),
  );
}

/** Unit terdekat (leluhur atau dirinya) bertipe 'unit'; null untuk grup. Padanan org_node_unit(). */
export function unitOf(db: DemoDb, nodeId: string): string | null {
  const seen = new Set<string>();
  let current: OrgNode | undefined = byId(db.orgNodes, nodeId);

  while (current && !seen.has(current.id)) {
    if (current.kind === "unit") return current.id;

    seen.add(current.id);
    current = byId(db.orgNodes, current.parentId);
  }

  return null;
}

/** Unit milik pengguna: unit dari setiap node dalam cakupannya. Padanan my_unit_ids(). */
export function myUnitIds(db: DemoDb, userId: string): Set<string> {
  const units = new Set<string>();

  for (const nodeId of orgScope(db, userId)) {
    const unit = unitOf(db, nodeId);

    if (unit) units.add(unit);
  }

  return units;
}

/**
 * Padanan can_view_meeting(): satu-satunya sumber keterlihatan rapat di demo.
 *  0. Sesi valid (akun aktif) dan rapat tidak dihapus lunak.
 *  1. Terlibat: pimpinan, notulis, peserta, atau pemegang izin eksplisit (SATU-SATUNYA jalur ke Rahasia).
 *  2. Umum: unit rapat termasuk unit pengguna.
 *  3. Internal: role pemegang kewenangan dan node rapat dalam cakupan.
 * Super Admin dan CEO TIDAK otomatis melihat isi Rahasia (interim D1).
 */
export function canViewMeeting(db: DemoDb, actor: Actor, meeting: MeetingRec): boolean {
  if (meeting.deletedAt) return false;
  if (!isActiveUser(db, actor.id)) return false;

  const profile = getProfile(db, actor.id)!;

  if (meeting.leaderId === actor.id || meeting.notetakerId === actor.id) return true;
  if (db.participants.some((p) => p.meetingId === meeting.id && p.userId === actor.id)) return true;
  if (db.accessGrants.some((g) => g.meetingId === meeting.id && g.userId === actor.id)) return true;

  if (meeting.classification === "umum") {
    const unit = unitOf(db, meeting.orgNodeId);

    return !!unit && myUnitIds(db, actor.id).has(unit);
  }

  if (meeting.classification === "internal") {
    return SCOPE_ROLES.includes(profile.role) && orgScope(db, actor.id).has(meeting.orgNodeId);
  }

  return false;
}

/**
 * Role terkini diambil dari profil (bukan dari argumen) supaya perubahan role oleh admin langsung
 * berlaku, dan pemanggil tidak dapat mengaku memiliki role lain.
 */
export function roleOf(db: DemoDb, actor: Actor): AppRole | null {
  return getProfile(db, actor.id)?.role ?? null;
}

/** Boleh membuat rapat di node tertentu: role pengelola, node aktif bertipe unit/departemen/divisi, dalam cakupan. */
export function canCreateMeetingAt(db: DemoDb, actor: Actor, orgNodeId: string): boolean {
  const role = roleOf(db, actor);
  const node = byId(db.orgNodes, orgNodeId);

  if (!role || !isActiveUser(db, actor.id) || !node || !node.isActive || node.kind === "grup") return false;

  return MEETING_MANAGER_ROLES.includes(role) && orgScope(db, actor.id).has(orgNodeId);
}

/** Boleh mengelola rapat (ubah, batalkan, peserta, agenda, izin akses): pengelola dengan cakupan yang meliputinya. */
export function canManageMeeting(db: DemoDb, actor: Actor, meeting: MeetingRec): boolean {
  const role = roleOf(db, actor);

  if (!role || !canViewMeeting(db, actor, meeting)) return false;

  return MEETING_MANAGER_ROLES.includes(role) && orgScope(db, actor.id).has(meeting.orgNodeId);
}

/** Notulen: hanya notulis rapat tersebut yang menyusun draft dan mengajukannya (PRD 5, 10). */
export function canEditMinute(db: DemoDb, actor: Actor, meeting: MeetingRec, minute: MinuteRec | undefined): boolean {
  if (!canViewMeeting(db, actor, meeting) || meeting.notetakerId !== actor.id) return false;

  const status = minute?.status ?? "belum_dibuat";

  return status === "belum_dibuat" || status === "draft" || status === "revisi" || status === "ditolak";
}

/** Tinjau notulen (setujui, minta revisi, tolak): hanya pimpinan rapat tersebut (PRD 7; alur D2 belum diputuskan). */
export function canReviewMinute(db: DemoDb, actor: Actor, meeting: MeetingRec, minute: MinuteRec | undefined): boolean {
  return canViewMeeting(db, actor, meeting) && meeting.leaderId === actor.id && minute?.status === "menunggu_review";
}

/** Keterlibatan langsung pada tugas (PIC, pendukung, verifikator, pembuat). */
export function isInvolvedInAction(action: ActionRec, userId: string) {
  return action.picId === userId || action.verifierId === userId || action.supporterIds.includes(userId) || action.createdBy === userId;
}

/** Melihat tugas: pihak terlibat, atau pengguna yang boleh melihat rapat asalnya, atau role instruksi langsung (tanpa rapat). */
export function canViewAction(db: DemoDb, actor: Actor, action: ActionRec): boolean {
  if (!isActiveUser(db, actor.id)) return false;
  if (isInvolvedInAction(action, actor.id)) return true;

  if (action.meetingId) {
    const meeting = byId(db.meetings, action.meetingId);

    return !!meeting && canViewMeeting(db, actor, meeting);
  }

  const role = roleOf(db, actor);

  return !!role && DIRECT_INSTRUCTION_ROLES.includes(role);
}

/** Membuat tugas dari rapat: pimpinan, notulis, atau pengelola rapat. Tanpa rapat: role instruksi langsung. */
export function canCreateAction(db: DemoDb, actor: Actor, meeting: MeetingRec | null): boolean {
  const role = roleOf(db, actor);

  if (!role || !isActiveUser(db, actor.id)) return false;
  if (!meeting) return DIRECT_INSTRUCTION_ROLES.includes(role);

  return (
    canViewMeeting(db, actor, meeting) &&
    (meeting.leaderId === actor.id || meeting.notetakerId === actor.id || canManageMeeting(db, actor, meeting))
  );
}

/** Pengelola tugas (ubah PIC/deadline, batalkan): verifikator, atau pengelola rapat asal. */
export function canManageAction(db: DemoDb, actor: Actor, action: ActionRec): boolean {
  if (!isActiveUser(db, actor.id)) return false;
  if (action.verifierId === actor.id) return true;

  const meeting = action.meetingId ? byId(db.meetings, action.meetingId) : undefined;

  if (meeting) return canManageMeeting(db, actor, meeting);

  const role = roleOf(db, actor);

  return !action.meetingId && !!role && DIRECT_INSTRUCTION_ROLES.includes(role);
}

/** Memperbarui progres: PIC, atau pengelola dalam cakupan (PRD 10). */
export function canUpdateActionProgress(db: DemoDb, actor: Actor, action: ActionRec): boolean {
  return isActiveUser(db, actor.id) && (action.picId === actor.id || canManageAction(db, actor, action));
}

/** Memverifikasi: hanya verifikator yang ditetapkan, dan tidak pernah PIC-nya sendiri (PRD 7, 10). */
export function canVerifyAction(db: DemoDb, actor: Actor, action: ActionRec): boolean {
  return isActiveUser(db, actor.id) && action.verifierId === actor.id && action.picId !== actor.id && action.status === "menunggu_verifikasi";
}

export function isAdmin(db: DemoDb, actor: Actor): boolean {
  const role = roleOf(db, actor);

  return !!role && isActiveUser(db, actor.id) && ADMIN_ROLES.includes(role);
}
