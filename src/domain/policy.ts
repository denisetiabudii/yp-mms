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
import { byId } from "@/domain/core";
import { derivedAccountRole, nodePositionsOf } from "@/domain/node-positions";
import { MEETING_MANAGER_ROLES } from "@/lib/auth/capabilities";

/** Role yang menjadi "pemegang kewenangan" pada cakupan organisasi (sama dengan cabang 'internal' di database). */
export const SCOPE_ROLES: readonly AppRole[] = ["ceo", "direktur_unit", "manager", "kepala_divisi"];

/** PRD bagian 5: role yang "mengelola rapat" pada cakupannya. CEO dan Super Admin tidak termasuk. */
// Satu daftar dengan Produksi; penegakannya tetap terpisah (di sini untuk Demo, di database untuk Produksi).
export { MEETING_MANAGER_ROLES };

/** Instruksi langsung tanpa rapat (PRD bagian 7 "instruksi pimpinan"); sama dengan aturan prototipe yang ada. */
export const DIRECT_INSTRUCTION_ROLES: readonly AppRole[] = ["ceo", "direktur_unit"];

export const ADMIN_ROLES: readonly AppRole[] = ["super_admin"];

export function getProfile(db: DemoDb, userId: string) {
  return byId(db.profiles, userId);
}

/** Akun valid = aktif. Padanan is_session_valid() (tanpa token). */
export function isActiveUser(db: DemoDb, userId: string) {
  return !!getProfile(db, userId)?.isActive;
}

/** Boleh terlibat dalam alur kerja: aktif dan bukan Super Admin (peran administrasi murni; keputusan pemilik proyek). */
export function isWorkflowPerson(db: DemoDb, userId: string) {
  const profile = getProfile(db, userId);

  return !!profile?.isActive && profile.role !== "super_admin";
}

/**
 * Role setiap penugasan (padanan user_assignment_roles): role jabatannya bila role akun sudah selaras dengan jabatan; bila belum, role akun
 * (perilaku lama untuk data yang belum diselaraskan).
 */
export function assignmentRoles(db: DemoDb, userId: string): { orgNodeId: string; role: AppRole }[] {
  const profile = getProfile(db, userId);

  if (!profile) return [];

  const derived = derivedAccountRole(db, userId);
  const inStep = !derived || derived === profile.role || ((profile.role === "notulis" || profile.role === "pimpinan_rapat") && derived === "staff");
  const rows = nodePositionsOf(db);

  return db.assignments
    .filter((a) => a.userId === userId)
    .map((a) => ({
      orgNodeId: a.orgNodeId,
      role: inStep ? (rows.find((r) => r.orgNodeId === a.orgNodeId && r.positionId === a.positionId)?.role ?? profile.role) : profile.role,
    }));
}

/** Node dan turunan dari penugasan yang rolenya termasuk roles (padanan user_role_scope / my_role_scope). */
export function roleScope(db: DemoDb, userId: string, roles: readonly AppRole[]): Set<string> {
  return descendantsOf(db, assignmentRoles(db, userId).filter((r) => roles.includes(r.role)).map((r) => r.orgNodeId));
}

/** Penugasan orang tersebut menyentuh cakupan organisasi pelaku (penugasan ber-role CEO/Direktur). Padanan in_my_scope(). */
export function inScopeOf(db: DemoDb, actorId: string, userId: string) {
  const scope = roleScope(db, actorId, DIRECT_INSTRUCTION_ROLES);

  return db.assignments.some((a) => a.userId === userId && scope.has(a.orgNodeId));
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

/* --------------------- Minimal tiga pengguna dari induk (Tahap F) --------------------- */

/** Akun aktif (bukan Super Admin, bukan CEO) yang bertugas langsung di induk node p_node. Padanan parent_node_users(). */
export function parentNodeUsers(db: DemoDb, nodeId: string): string[] {
  const parent = byId(db.orgNodes, nodeId)?.parentId;

  if (!parent) return [];

  return [...new Set(db.assignments.filter((a) => a.orgNodeId === parent && isWorkflowPerson(db, a.userId) && getProfile(db, a.userId)?.role !== "ceo").map((a) => a.userId))];
}

/** Hanya uji: uji lain membuat rapat tanpa pengguna induk, jadi penegakan dimatikan oleh tests/setup/quorum-off.ts dan dinyalakan kembali di uji khususnya. */
export const parentQuorumSwitch = { enforced: true };

export type LevelQuorumDemo = { parentName: string; required: number; included: number; missing: string[] };

/** Akun aktif (bukan Super Admin) yang bertugas langsung di node nodeId. Padanan meeting_node_users(). */
function nodeUsers(db: DemoDb, nodeId: string): string[] {
  // CEO sudah otomatis melihat semua rapat, jadi tidak masuk kewajiban.
  return [...new Set(db.assignments.filter((a) => a.orgNodeId === nodeId && isWorkflowPerson(db, a.userId) && getProfile(db, a.userId)?.role !== "ceo").map((a) => a.userId))];
}

/**
 * Kewajiban menyertakan pengguna dari SETIAP tingkat di atas node pemilik rapat, dari induk langsung sampai grup (padanan meeting_parent_quorum):
 * minimal tiga per tingkat (semua bila kurang); tingkat tanpa pengguna tidak mewajibkan apa pun. Kosong bila tidak ada kewajiban.
 */
export function levelQuorums(db: DemoDb, orgNodeId: string, involved: readonly (string | null | undefined)[]): LevelQuorumDemo[] {
  if (!parentQuorumSwitch.enforced) return [];

  const have = new Set(involved.filter((x): x is string => !!x));
  const result: LevelQuorumDemo[] = [];
  const seen = new Set<string>([orgNodeId]);

  for (let node = byId(db.orgNodes, byId(db.orgNodes, orgNodeId)?.parentId); node && !seen.has(node.id); node = byId(db.orgNodes, node.parentId)) {
    seen.add(node.id);

    const users = nodeUsers(db, node.id);

    if (users.length > 0) result.push({ parentName: node.name, required: Math.min(3, users.length), included: users.filter((u) => have.has(u)).length, missing: users.filter((u) => !have.has(u)) });
  }

  return result;
}

/** Kewajiban yang belum terpenuhi (yang terdekat lebih dulu); bila semua terpenuhi, yang terdekat; null bila tidak ada kewajiban. */
export function parentQuorum(db: DemoDb, orgNodeId: string, involved: readonly (string | null | undefined)[]): LevelQuorumDemo | null {
  const all = levelQuorums(db, orgNodeId, involved);

  return all.find((q) => q.included < q.required) ?? all[0] ?? null;
}

export const parentQuorumMessage = (q: { parentName: string; required: number; included: number }) =>
  `Rapat ini wajib menyertakan minimal ${q.required} pengguna dari "${q.parentName}" (baru ${q.included}). Tambahkan sebagai peserta.`;

/* --------------------- Super Admin bertingkat (Tahap C) --------------------- */

/** Node cakupan Super Admin Unit/turunan; null untuk Super Admin Grup dan akun lain. Padanan admin_scopes. */
export function adminScopeNode(db: DemoDb, userId: string): string | null {
  return (db.adminScopes ?? []).find((s) => s.userId === userId)?.orgNodeId ?? null;
}

/** Super Admin Grup: wewenang penuh (padanan is_super_admin() setelah M60: super_admin tanpa cakupan). */
export function isGroupAdmin(db: DemoDb, actor: Actor): boolean {
  return isAdmin(db, actor) && !adminScopeNode(db, actor.id);
}

/** Node yang dikelola pelaku: seluruh pohon (Grup), node cakupan beserta turunannya (Unit), kosong (bukan Super Admin). Padanan my_admin_nodes(). */
export function adminNodes(db: DemoDb, actor: Actor): Set<string> {
  if (!isAdmin(db, actor)) return new Set();

  const scope = adminScopeNode(db, actor.id);

  return scope ? descendantsOf(db, [scope]) : new Set(db.orgNodes.map((n) => n.id));
}

export const canAdminNode = (db: DemoDb, actor: Actor, nodeId: string) => adminNodes(db, actor).has(nodeId);

/** Node ini atau salah satu induknya adalah cakupan seorang Super Admin Unit. Padanan node_has_scoped_admin(). */
export function nodeHasScopedAdmin(db: DemoDb, nodeId: string): boolean {
  // Hanya Super Admin Unit yang masih aktif; bila dinonaktifkan, unit kembali diurus langsung oleh Super Admin Grup.
  const scopes = new Set((db.adminScopes ?? []).filter((s) => { const p = getProfile(db, s.userId); return !!p && p.isActive && p.role === "super_admin"; }).map((s) => s.orgNodeId));
  const seen = new Set<string>();
  let current: OrgNode | undefined = byId(db.orgNodes, nodeId);

  while (current && !seen.has(current.id)) {
    if (scopes.has(current.id)) return true;

    seen.add(current.id);
    current = byId(db.orgNodes, current.parentId);
  }

  return false;
}

/** Boleh mengubah akun ini? Padanan can_admin_user(): Grup tidak mengubah akun di node yang diurus Super Admin anak; Unit hanya akun biasa dalam cakupannya. */
export function canAdminUser(db: DemoDb, actor: Actor, userId: string): boolean {
  if (!isAdmin(db, actor)) return false;

  const mine = db.assignments.filter((a) => a.userId === userId);

  if (isGroupAdmin(db, actor)) return !mine.some((a) => nodeHasScopedAdmin(db, a.orgNodeId));

  const target = getProfile(db, userId);
  const nodes = adminNodes(db, actor);

  return !!target && target.role !== "super_admin" && mine.every((a) => nodes.has(a.orgNodeId));
}

/** Boleh melihat akun ini dalam pengelolaan? Padanan can_view_admin_user(). */
export function canViewAdminUser(db: DemoDb, actor: Actor, userId: string): boolean {
  if (!isAdmin(db, actor)) return false;
  if (isGroupAdmin(db, actor)) return true;

  const target = getProfile(db, userId);
  const nodes = adminNodes(db, actor);
  const mine = db.assignments.filter((a) => a.userId === userId);
  const own = adminScopeNode(db, actor.id);
  const sub = adminScopeNode(db, userId);

  return (!!target && target.role !== "super_admin" && (mine.length === 0 || mine.some((a) => nodes.has(a.orgNodeId)))) || (!!sub && nodes.has(sub) && sub !== own);
}

/**
 * Padanan can_view_meeting(): satu-satunya sumber keterlihatan rapat di demo.
 *  0. Sesi valid (akun aktif) dan rapat tidak dihapus lunak.
 *  1. Terlibat (pimpinan, notulis, peserta), pemegang izin eksplisit, atau penanggung jawab rapat yang masih layak
 *     (SATU-SATUNYA jalur ke Rahasia).
 *  2. Umum: unit rapat termasuk unit pengguna.
 *  3. Internal: role pemegang kewenangan dan node rapat dalam cakupan.
 * Super Admin TIDAK otomatis melihat isi Rahasia (interim D1). CEO melihat semua rapat, termasuk Rahasia (keputusan pemilik 2026-12-15).
 */
export function canViewMeeting(db: DemoDb, actor: Actor, meeting: MeetingRec): boolean {
  if (meeting.deletedAt) return false;
  // Super Admin tidak pernah masuk alur kerja, walau tercatat terlibat atau diberi izin.
  if (!isWorkflowPerson(db, actor.id)) return false;

  const profile = getProfile(db, actor.id)!;

  // CEO melihat semua rapat, termasuk Rahasia (keputusan pemilik 2026-12-15). Hak mengubah tidak ikut.
  if (profile.role === "ceo") return true;

  if (meeting.leaderId === actor.id || meeting.notetakerId === actor.id) return true;
  if (db.participants.some((p) => p.meetingId === meeting.id && p.userId === actor.id)) return true;
  if (db.accessGrants.some((g) => g.meetingId === meeting.id && g.userId === actor.id)) return true;
  if (isResponsibleManager(db, actor.id, meeting)) return true;

  // Hak turun ke anak, tidak naik ke induk (Tahap E): menurut cakupan PENUGASAN (node penugasan dan turunannya), ditambah node yang disertakan rapat.
  if (meeting.classification === "umum") {
    const mine = orgScope(db, actor.id);

    return mine.has(meeting.orgNodeId) || (meeting.scopeNodes ?? []).some((n) => mine.has(n));
  }

  if (meeting.classification === "internal") {
    if (!SCOPE_ROLES.includes(profile.role)) return false;

    const mine = roleScope(db, actor.id, SCOPE_ROLES);

    return mine.has(meeting.orgNodeId) || (meeting.scopeNodes ?? []).some((n) => mine.has(n));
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

/** Boleh membuat rapat di node tertentu: role pengelola, node aktif (grup, unit, departemen, atau divisi), dalam cakupan role. Padanan can_create_meeting_at(). */
export function canCreateMeetingAt(db: DemoDb, actor: Actor, orgNodeId: string): boolean {
  const role = roleOf(db, actor);
  const node = byId(db.orgNodes, orgNodeId);

  if (!role || !isActiveUser(db, actor.id) || !node || !node.isActive) return false;

  return MEETING_MANAGER_ROLES.includes(role) && roleScope(db, actor.id, MEETING_MANAGER_ROLES).has(orgNodeId);
}

/* ---------------------------- Penanggung jawab ---------------------------- */

/** Layak menjadi penanggung jawab: aktif, role pengelola, dan node rapat dalam cakupan. Padanan is_eligible_manager(). */
export function isEligibleManager(db: DemoDb, userId: string, meeting: Pick<MeetingRec, "orgNodeId">): boolean {
  const profile = getProfile(db, userId);

  return !!profile?.isActive && MEETING_MANAGER_ROLES.includes(profile.role) && roleScope(db, userId, MEETING_MANAGER_ROLES).has(meeting.orgNodeId);
}

/** Terdaftar sebagai penanggung jawab dan masih layak. */
export function isResponsibleManager(db: DemoDb, userId: string, meeting: MeetingRec): boolean {
  return (db.meetingManagers ?? []).some((m) => m.meetingId === meeting.id && m.userId === userId) && isEligibleManager(db, userId, meeting);
}

/** Penanggung jawab yang masih layak untuk satu rapat. */
export function responsibleManagers(db: DemoDb, meeting: MeetingRec): string[] {
  return (db.meetingManagers ?? []).filter((m) => m.meetingId === meeting.id && isEligibleManager(db, m.userId, meeting)).map((m) => m.userId);
}

/** Memberi/mencabut izin akses dan mengatur penanggung jawab: HANYA penanggung jawab. Izin akses saja tidak pernah cukup. */
export function canManageAccess(db: DemoDb, actor: Actor, meeting: MeetingRec): boolean {
  return !meeting.deletedAt && isResponsibleManager(db, actor.id, meeting);
}

/**
 * Boleh mengelola rapat (ubah, batalkan, peserta, agenda, notulis): penanggung jawab yang layak, atau pemegang izin edit yang
 * diberikan pemilik rapat. Jabatan saja tidak memberi hak ini.
 */
export function canManageMeeting(db: DemoDb, actor: Actor, meeting: MeetingRec): boolean {
  if (canManageAccess(db, actor, meeting)) return true;
  if (meeting.deletedAt) return false;

  // Jabatan saja tidak cukup: hanya penanggung jawab layak (di atas) atau pemegang izin edit dari pemilik rapat.
  return isMeetingEditor(db, actor, meeting);
}

/** Membatalkan rapat: penanggung jawab utama; tanpa utama yang layak, siapa pun yang mengelola kecuali sekadar editor. */
export function canCancelMeeting(db: DemoDb, actor: Actor, meeting: MeetingRec): boolean {
  if (hasPrimaryManager(db, meeting)) return canManageAccess(db, actor, meeting) && primaryManagerId(db, meeting) === actor.id;

  return canManageMeeting(db, actor, meeting) && (canManageAccess(db, actor, meeting) || !isMeetingEditor(db, actor, meeting));
}

/** Penanggung jawab utama: yang ditandai, atau (data lama tanpa tanda) penanggung jawab layak yang pertama tercatat. */
export function primaryManagerId(db: DemoDb, meeting: MeetingRec): string | null {
  const rows = (db.meetingManagers ?? []).filter((m) => m.meetingId === meeting.id);

  return (rows.find((m) => m.isPrimary) ?? rows.find((m) => isEligibleManager(db, m.userId, meeting)) ?? rows[0])?.userId ?? null;
}

export function hasPrimaryManager(db: DemoDb, meeting: MeetingRec): boolean {
  const primary = primaryManagerId(db, meeting);

  return !!primary && isEligibleManager(db, primary, meeting);
}

/** Menambah/mencabut penanggung jawab dan mengalihkan peran utama: yang utama; penanggung jawab lain hanya bila yang utama tidak lagi layak. */
export function isPrimaryManager(db: DemoDb, actor: Actor, meeting: MeetingRec): boolean {
  return canManageAccess(db, actor, meeting) && (primaryManagerId(db, meeting) === actor.id || !hasPrimaryManager(db, meeting));
}

export function isMeetingEditor(db: DemoDb, actor: Actor, meeting: MeetingRec): boolean {
  return isWorkflowPerson(db, actor.id) && db.accessGrants.some((g) => g.meetingId === meeting.id && g.userId === actor.id && !!g.canEdit);
}

/** Rapat Rahasia yang kehilangan penanggung jawab terakhirnya pada perubahan dari `before` ke `after`. */
export function newlyUnmanaged(before: DemoDb, after: DemoDb): MeetingRec[] {
  return after.meetings.filter((m) => {
    if (m.deletedAt || m.classification !== "rahasia" || responsibleManagers(after, m).length > 0) return false;

    const old = before.meetings.find((x) => x.id === m.id);

    return !!old && responsibleManagers(before, old).length > 0;
  });
}

/** Rapat Rahasia yang akan tanpa penanggung jawab bila pengguna ini dinonaktifkan. */
export function responsibilityBlockers(db: DemoDb, userId: string): MeetingRec[] {
  return db.meetings.filter((m) => !m.deletedAt && m.classification === "rahasia" && responsibleManagers(db, m).length === 1 && responsibleManagers(db, m)[0] === userId);
}

export const LAST_MANAGER_MESSAGE = "Rapat Rahasia harus selalu memiliki penanggung jawab aktif. Alihkan tanggung jawab lebih dahulu.";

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
  if (!isWorkflowPerson(db, actor.id)) return false;
  if (isInvolvedInAction(action, actor.id)) return true;

  if (action.meetingId) {
    const meeting = byId(db.meetings, action.meetingId);

    return !!meeting && canViewMeeting(db, actor, meeting);
  }

  const role = roleOf(db, actor);

  // Instruksi langsung mengikuti cakupan organisasi PIC.
  return !!role && DIRECT_INSTRUCTION_ROLES.includes(role) && inScopeOf(db, actor.id, action.picId);
}

/** Membuat tugas dari rapat: pimpinan, notulis, atau pengelola rapat. Tanpa rapat: role instruksi langsung. */
export function canCreateAction(db: DemoDb, actor: Actor, meeting: MeetingRec | null): boolean {
  const role = roleOf(db, actor);

  if (!role || !isWorkflowPerson(db, actor.id)) return false;
  if (!meeting) return DIRECT_INSTRUCTION_ROLES.includes(role);

  return (
    canViewMeeting(db, actor, meeting) &&
    (meeting.leaderId === actor.id || meeting.notetakerId === actor.id || canManageMeeting(db, actor, meeting))
  );
}

/** Pengelola tugas (ubah PIC/deadline, batalkan): verifikator, atau pengelola rapat asal. */
export function canManageAction(db: DemoDb, actor: Actor, action: ActionRec): boolean {
  if (!isWorkflowPerson(db, actor.id)) return false;
  if (action.verifierId === actor.id) return true;

  const meeting = action.meetingId ? byId(db.meetings, action.meetingId) : undefined;

  if (meeting) return canManageMeeting(db, actor, meeting);

  const role = roleOf(db, actor);

  return !action.meetingId && !!role && DIRECT_INSTRUCTION_ROLES.includes(role) && inScopeOf(db, actor.id, action.picId);
}

/** Memperbarui progres: PIC, atau pengelola dalam cakupan (PRD 10). */
export function canUpdateActionProgress(db: DemoDb, actor: Actor, action: ActionRec): boolean {
  return isWorkflowPerson(db, actor.id) && (action.picId === actor.id || canManageAction(db, actor, action));
}

/** Memverifikasi: hanya verifikator yang ditetapkan, dan tidak pernah PIC-nya sendiri (PRD 7, 10). */
export function canVerifyAction(db: DemoDb, actor: Actor, action: ActionRec): boolean {
  return isWorkflowPerson(db, actor.id) && action.verifierId === actor.id && action.picId !== actor.id && action.status === "menunggu_verifikasi";
}

export function isAdmin(db: DemoDb, actor: Actor): boolean {
  const role = roleOf(db, actor);

  return !!role && isActiveUser(db, actor.id) && ADMIN_ROLES.includes(role);
}

/**
 * PRD §5 (M45): Super Admin MEMBACA rapat yang secara eksplisit dibagikan kepadanya oleh pengelola rapat. Hanya baca; ini
 * sengaja bukan bagian dari canViewMeeting (alur kerja), sehingga Super Admin tetap tidak dapat menulis apa pun. Padanan
 * klausa Super Admin pada can_view_meeting() / meetings_select.
 */
export function canReadSharedMeeting(db: DemoDb, actor: Actor, meeting: MeetingRec): boolean {
  return !meeting.deletedAt && isAdmin(db, actor) && db.accessGrants.some((g) => g.meetingId === meeting.id && g.userId === actor.id);
}

/** Penugasan Auditor (PRD §13, M45): pengguna aktif non-Super Admin yang ditugaskan. Padanan is_auditor(). */
export function isAuditor(db: DemoDb, actor: Actor): boolean {
  const profile = getProfile(db, actor.id);

  return !!profile?.isActive && profile.role !== "super_admin" && (db.auditViewers ?? []).some((v) => v.userId === actor.id);
}

/**
 * Kejadian audit yang boleh dibaca pelaku: Super Admin Grup dan Auditor membaca semuanya; Super Admin Unit hanya kejadian yang menyentuh node yang ia kelola
 * (padanan audit_in_my_scope); akun lain tidak ada. Kejadian tanpa node hanya terlihat oleh Super Admin Grup dan Auditor.
 */
export function auditVisibleTo(db: DemoDb, actor: Actor, entry: { scopeNodes?: string[] }): boolean {
  if (isAuditor(db, actor) || isGroupAdmin(db, actor)) return true;
  if (!isAdmin(db, actor)) return false;

  const mine = adminNodes(db, actor);

  return (entry.scopeNodes ?? []).some((n) => mine.has(n));
}

/** Boleh membaca dan mengekspor Audit Log: Super Admin atau Auditor. Padanan kebijakan audit_logs_select_admin. */
export function canReadAuditLog(db: DemoDb, actor: Actor): boolean {
  return isAdmin(db, actor) || isAuditor(db, actor);
}
