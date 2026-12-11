/**
 * Administrasi organisasi dan pengguna (FR-002, FR-003), khusus Super Admin. Aturan mengikuti fungsi database
 * yang sudah ada: org_nodes_guard (jenis/induk tetap, urutan jenis, grup tidak dinonaktifkan, tidak mengaktifkan di
 * bawah induk nonaktif), admin_set_user_role/active (Super Admin aktif terakhir dilindungi), admin_update_user,
 * admin_set_user_assignments (maks. 20, tanpa ganda, node aktif). Undangan di demo HANYA membuat catatan lokal:
 * tidak ada email dan tidak ada pengguna Supabase.
 */

import { audit, begin, fail, forbidden, nextId, notFound, ok, byId, notify } from "@/domain/core";
import { defaultsForNode, derivedAccountRole, nodePositionsOf, roleToAlign } from "@/domain/node-positions";
import { adminNodes, adminScopeNode, canAdminNode, canAdminUser, descendantsOf, getProfile, isAdmin, isGroupAdmin, nodeHasScopedAdmin, isEligibleManager, LAST_MANAGER_MESSAGE, newlyUnmanaged, responsibilityBlockers } from "@/domain/policy";
import type { Actor, AdminApprovalRec, AppRole, CommandResult, DemoDb, OrgKind } from "@/domain/types";
import { APPROVAL_ACTIONS, approvalActionLabel } from "@/lib/admin-approval";
import { APP_ROLES, ROLE_LABELS } from "@/lib/auth/roles";
import { POSITION_ROLES } from "@/lib/node-positions";
import { CODE_PATTERN } from "@/lib/org-validation";
import { normalizeWhatsApp, notificationChannelsSchema } from "@/lib/notification-channels";

const norm = (value: string) => value.trim().replace(/\s+/g, " ");
const sameName = (a: string, b: string) => norm(a).toLowerCase() === norm(b).toLowerCase();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Hanya Super Admin Grup aktif (gagal-tertutup bagi Super Admin Unit, padanan is_super_admin() setelah M60). Selain itu ditolak dengan pesan baku. */
function adminOnly(db: DemoDb, actor: Actor) {
  return isGroupAdmin(db, actor) ? null : forbidden();
}

/** Super Admin mana pun (Grup atau Unit); pemeriksaan cakupan dilakukan perintah itu sendiri. */
function adminAny(db: DemoDb, actor: Actor) {
  return isAdmin(db, actor) ? null : forbidden();
}

function activeSuperAdmins(db: DemoDb, exceptId?: string) {
  return db.profiles.filter((p) => p.role === "super_admin" && p.isActive && p.id !== exceptId).length;
}

/* -------------------------------- Pengguna -------------------------------- */

export function setUserRole(db: DemoDb, actor: Actor, userId: string, role: AppRole): CommandResult<{ userId: string }> {
  const denied = adminOnly(db, actor);

  if (denied) return denied;

  const target = getProfile(db, userId);

  if (!target) return notFound("Pengguna");
  if (!APP_ROLES.includes(role)) return fail("invalid", "Peran tidak dikenal.", "role");

  // Role mengikuti jabatan (Tahap B1): hanya Super Admin yang diatur langsung; mencabutnya mengembalikan role jabatan.
  const derived = derivedAccountRole(db, userId);
  let next: AppRole = role;

  if (next !== "super_admin" && derived) {
    if (target.role === "super_admin") next = derived;
    else if (!(next === derived || ((next === "notulis" || next === "pimpinan_rapat") && derived === "staff"))) {
      return fail("invalid", `Hak akses akun ini ditentukan oleh jabatannya (${ROLE_LABELS[derived]}). Ubah penugasan akun untuk mengubah hak aksesnya.`, "role");
    }
  }

  if (target.role === next) return ok(db, { userId });
  if (target.role === "super_admin" && target.isActive && activeSuperAdmins(db, userId) === 0) return fail("last_admin", "Minimal harus ada satu Super Admin aktif.");

  const work = begin(db);
  const profile = getProfile(work.db, userId)!;
  const before = profile.role;

  if (before === "super_admin" && next !== "super_admin") {
    const needed = consumeApproval(work, actor, "cabut_super_admin", userId);

    if (needed) return needed;
  }

  profile.role = next;
  profile.updatedAt = work.now;
  if (before === "super_admin" && next !== "super_admin") work.db.adminScopes = (work.db.adminScopes ?? []).filter((x) => x.userId !== userId);
  if (newlyUnmanaged(db, work.db).length > 0) return fail("last_manager", LAST_MANAGER_MESSAGE);

  audit(work, actor, { action: "Ubah role", objectType: "Pengguna", objectId: userId, objectLabel: profile.fullName, summary: "Peran pengguna diubah.", changes: [{ field: "Peran", before: ROLE_LABELS[before], after: ROLE_LABELS[next] }] });

  return ok(work.db, { userId });
}

/** Padanan resync_account_role: role akun mengikuti jabatannya; dicatat di audit. Mengembalikan true bila berubah. */
function alignRole(work: ReturnType<typeof begin>, actor: Actor, userId: string): boolean {
  const next = roleToAlign(work.db, userId);

  if (!next) return false;

  const profile = getProfile(work.db, userId)!;
  const before = profile.role;

  profile.role = next;
  profile.updatedAt = work.now;
  audit(work, actor, { action: "Ubah role", objectType: "Pengguna", objectId: userId, objectLabel: profile.fullName, summary: "Role pengguna mengikuti jabatannya.", changes: [{ field: "Peran", before: ROLE_LABELS[before], after: ROLE_LABELS[next] }] });

  return true;
}

export function setUserActive(db: DemoDb, actor: Actor, userId: string, active: boolean): CommandResult<{ userId: string }> {
  if (!canAdminUser(db, actor, userId)) return forbidden();

  const target = getProfile(db, userId);

  if (!target) return notFound("Pengguna");
  if (target.isActive === active) return ok(db, { userId });
  if (!active && userId === actor.id) return fail("invalid", "Anda tidak dapat menonaktifkan akun sendiri.");
  if (!active && target.role === "super_admin" && activeSuperAdmins(db, userId) === 0) return fail("last_admin", "Minimal harus ada satu Super Admin aktif.");

  const work = begin(db);
  const profile = getProfile(work.db, userId)!;

  if (!active && target.role === "super_admin") {
    const needed = consumeApproval(work, actor, "nonaktifkan_akun", userId);

    if (needed) return needed;
  }

  profile.isActive = active;
  profile.updatedAt = work.now;
  if (newlyUnmanaged(db, work.db).length > 0) return fail("last_manager", LAST_MANAGER_MESSAGE);

  audit(work, actor, { action: active ? "Aktifkan" : "Nonaktifkan", objectType: "Pengguna", objectId: userId, objectLabel: profile.fullName, summary: active ? "Akun diaktifkan kembali." : "Akun dinonaktifkan.", changes: [{ field: "Status", before: active ? "Nonaktif" : "Aktif", after: active ? "Aktif" : "Nonaktif" }] });

  return ok(work.db, { userId });
}

export type Replacement = { meetingId: string; userId: string };

/**
 * Pemulihan: nonaktifkan penanggung jawab tunggal HANYA bersama pengganti yang layak, sekaligus. Super Admin tidak
 * memperoleh wewenang rapat apa pun. Padanan admin_deactivate_with_replacement().
 */
export function deactivateWithReplacement(db: DemoDb, actor: Actor, userId: string, replacements: readonly Replacement[]): CommandResult<{ userId: string }> {
  const denied = adminOnly(db, actor);

  if (denied) return denied;
  if (userId === actor.id) return fail("invalid", "Anda tidak dapat menonaktifkan akun sendiri.");
  if (!getProfile(db, userId)) return notFound("Pengguna");

  const needed = responsibilityBlockers(db, userId).map((m) => m.id).sort();
  const given = replacements.map((r) => r.meetingId).sort();

  if (needed.join(",") !== given.join(",")) return fail("invalid", "Tetapkan tepat satu pengganti untuk setiap rapat Rahasia yang hanya dikelola pengguna ini.", "replacement");

  const work = begin(db);

  for (const { meetingId, userId: next } of replacements) {
    const meeting = work.db.meetings.find((m) => m.id === meetingId)!;

    if (next === userId || !isEligibleManager(work.db, next, meeting)) return fail("invalid", "Pengganti harus pengelola aktif yang cakupannya meliputi rapat.", "replacement");

    work.db.meetingManagers = work.db.meetingManagers.filter((m) => !(m.meetingId === meetingId && (m.userId === userId || m.userId === next)));
    work.db.meetingManagers.push({ meetingId, userId: next, assignedBy: actor.id, createdAt: work.now });
    notify(work, [next], { kind: "undangan", entityType: "meeting", entityId: meetingId, message: `Anda ditetapkan sebagai penanggung jawab rapat "${meeting.title}".` }, actor.id);
  }

  const profile = getProfile(work.db, userId)!;

  profile.isActive = false;
  profile.updatedAt = work.now;
  audit(work, actor, { action: "Nonaktifkan", objectType: "Pengguna", objectId: userId, objectLabel: profile.fullName, summary: needed.length > 0 ? `Akun dinonaktifkan; pengganti penanggung jawab ditetapkan untuk ${needed.length} rapat Rahasia.` : "Akun dinonaktifkan.", changes: [{ field: "Status", before: "Aktif", after: "Nonaktif" }] });

  return ok(work.db, { userId });
}

function checkProfileFields(db: DemoDb, userId: string | null, fullName: string, employeeNo: string | null) {
  const name = norm(fullName);

  if (name.length < 2 || name.length > 120) return fail("invalid", "Nama lengkap harus 2–120 karakter.", "fullName");
  if (db.profiles.some((p) => p.id !== userId && sameName(p.fullName, name))) return fail("duplicate", "Nama sudah dipakai pengguna lain. Nama tampilan harus unik di data demo.", "fullName");

  const no = employeeNo?.trim() || null;

  if (no && no.length > 30) return fail("invalid", "NOID maksimal 30 karakter.", "employeeNo");
  if (no && db.profiles.some((p) => p.id !== userId && p.employeeNo === no)) return fail("duplicate", "NOID sudah dipakai pengguna lain.", "employeeNo");

  return null;
}

export function updateUserProfile(db: DemoDb, actor: Actor, userId: string, input: { fullName: string; employeeNo: string }): CommandResult<{ userId: string }> {
  if (!canAdminUser(db, actor, userId)) return forbidden();

  const target = getProfile(db, userId);

  if (!target) return notFound("Pengguna");

  const invalid = checkProfileFields(db, userId, input.fullName, input.employeeNo);

  if (invalid) return invalid;

  const work = begin(db);
  const profile = getProfile(work.db, userId)!;
  const name = norm(input.fullName);
  const no = input.employeeNo.trim() || null;
  const changes = [
    ...(profile.fullName !== name ? [{ field: "Nama", before: profile.fullName, after: name }] : []),
    ...(profile.employeeNo !== no ? [{ field: "NOID", before: profile.employeeNo, after: no }] : []),
  ];

  if (changes.length === 0) return ok(db, { userId });

  profile.fullName = name;
  profile.employeeNo = no;
  profile.updatedAt = work.now;

  audit(work, actor, { action: "Ubah", objectType: "Pengguna", objectId: userId, objectLabel: name, summary: "Profil pengguna diubah.", changes });

  return ok(work.db, { userId });
}

/** Halaman Akun: pengguna hanya mengubah nama tampilannya sendiri (kata sandi demo tidak dapat diubah). */
export function updateOwnName(db: DemoDb, actor: Actor, fullName: string): CommandResult<{ userId: string }> {
  const target = getProfile(db, actor.id);

  if (!target || !target.isActive) return forbidden();

  const invalid = checkProfileFields(db, actor.id, fullName, target.employeeNo);

  if (invalid) return invalid;

  const name = norm(fullName);

  if (name === target.fullName) return ok(db, { userId: actor.id });

  const work = begin(db);
  const profile = getProfile(work.db, actor.id)!;
  const before = profile.fullName;

  profile.fullName = name;
  profile.updatedAt = work.now;

  audit(work, actor, { action: "Ubah", objectType: "Akun", objectId: actor.id, objectLabel: name, summary: "Nama tampilan diubah.", changes: [{ field: "Nama", before, after: name }] });

  return ok(work.db, { userId: actor.id });
}

/**
 * Saluran notifikasi milik pengguna sendiri (PRD §16). Padanan set_my_notification_channels (M47): nomor dinormalisasi ke 62…,
 * persetujuan WhatsApp memerlukan nomor, diaudit tanpa nomor. Mode Demo hanya menyimpan pilihan; tidak ada yang dikirim.
 */
export function setMyNotificationChannels(db: DemoDb, actor: Actor, input: { email: boolean; whatsapp: string; consent: boolean }): CommandResult<{ userId: string }> {
  const target = getProfile(db, actor.id);

  if (!target || !target.isActive) return forbidden();

  const parsed = notificationChannelsSchema.safeParse(input);

  if (!parsed.success) return fail("invalid", parsed.error.issues[0]?.message ?? "Data tidak valid.", "whatsapp");

  const digits = normalizeWhatsApp(input.whatsapp);
  const work = begin(db);
  const previous = work.db.notificationChannels?.[actor.id];

  work.db.notificationChannels = {
    ...(work.db.notificationChannels ?? {}),
    [actor.id]: { email: input.email, whatsapp: digits || null, consentAt: input.consent ? previous?.consentAt ?? work.now : null },
  };
  audit(work, actor, {
    action: "Ubah",
    objectType: "Pengguna",
    objectId: actor.id,
    objectLabel: target.fullName,
    summary: `Saluran notifikasi diperbarui (e-mail ${input.email ? "aktif" : "nonaktif"}, WhatsApp ${input.consent ? "aktif" : "nonaktif"}).`,
    changes: null,
  });

  return ok(work.db, { userId: actor.id });
}

/** Undangan LOKAL: membuat profil berstatus Diundang. Tidak ada email, tidak ada pengguna Supabase, tidak ada kata sandi. */
export function inviteUser(db: DemoDb, actor: Actor, input: { fullName: string; email: string; role: AppRole; employeeNo?: string }): CommandResult<{ userId: string }> {
  const denied = adminAny(db, actor);

  if (denied) return denied;
  if (input.role === "super_admin" && !isGroupAdmin(db, actor)) return forbidden();

  const email = input.email.trim().toLowerCase();

  if (!EMAIL.test(email) || email.length > 254) return fail("invalid", "Format email tidak valid.", "email");
  if (db.accounts.some((a) => a.email.toLowerCase() === email) || (db.pendingInvites ?? []).some((i) => i.email === email)) return fail("duplicate", "Email ini sudah terdaftar.", "email");
  if (!APP_ROLES.includes(input.role)) return fail("invalid", "Peran tidak dikenal.", "role");

  const invalid = checkProfileFields(db, null, input.fullName, input.employeeNo ?? "");

  if (invalid) return invalid;

  const work = begin(db);
  const id = nextId(work.db, "usr");
  const name = norm(input.fullName);

  work.db.profiles.push({ id, fullName: name, employeeNo: input.employeeNo?.trim() || null, role: input.role, isActive: true, accountStatus: "diundang", createdAt: work.now, updatedAt: work.now });
  (work.db.pendingInvites ??= []).push({ userId: id, email, at: work.now });

  audit(work, actor, { action: "Undang", objectType: "Pengguna", objectId: id, objectLabel: name, summary: "Undangan dibuat (lokal; tidak ada email yang dikirim).", changes: [{ field: "Peran", before: null, after: ROLE_LABELS[input.role] }] });

  return ok(work.db, { userId: id });
}

export type AssignmentInput = { orgNodeId: string; positionId: string };

export function setUserAssignments(db: DemoDb, actor: Actor, userId: string, items: AssignmentInput[]): CommandResult<{ userId: string }> {
  if (!canAdminUser(db, actor, userId)) return forbidden();

  const target = getProfile(db, userId);

  if (!target) return notFound("Pengguna");
  if (items.length > 20) return fail("invalid", "Maksimal 20 penugasan per pengguna.");
  // Super Admin Unit hanya menugaskan ke node cakupannya; Super Admin Grup tidak menugaskan ke unit yang punya Super Admin sendiri.
  if (items.some((i) => !canAdminNode(db, actor, i.orgNodeId)) || (isGroupAdmin(db, actor) && items.some((i) => nodeHasScopedAdmin(db, i.orgNodeId)))) return forbidden();
  if (new Set(items.map((i) => `${i.orgNodeId}|${i.positionId}`)).size !== items.length) return fail("invalid", "Ada penugasan ganda.");

  const current = db.assignments.filter((a) => a.userId === userId);

  for (const item of items) {
    const node = byId(db.orgNodes, item.orgNodeId);
    const isNew = !current.some((a) => a.orgNodeId === item.orgNodeId && a.positionId === item.positionId);

    if (!node || !byId(db.positions, item.positionId)) return fail("invalid", "Unit atau jabatan tidak ditemukan.");
    if (isNew && !node.isActive) return fail("invalid", "Tidak dapat menugaskan ke unit/departemen yang nonaktif.");

    if (isNew) {
      const row = nodePositionsOf(db).find((r) => r.orgNodeId === item.orgNodeId && r.positionId === item.positionId);
      const positionName = byId(db.positions, item.positionId)?.name ?? "";

      if (!row) return fail("invalid", `Jabatan "${positionName}" tidak tersedia di "${node.name}". Tambahkan jabatan itu pada struktur node tersebut lebih dulu.`);
    }
  }

  const work = begin(db);
  const label = (list: { orgNodeId: string; positionId: string }[]) => list.map((i) => `${byId(work.db.orgNodes, i.orgNodeId)?.name ?? "?"} — ${byId(work.db.positions, i.positionId)?.name ?? "?"}`).sort().join("; ") || "(tanpa penugasan)";
  const before = label(current);
  const kept = work.db.assignments.filter((a) => a.userId !== userId);

  work.db.assignments = [
    ...kept,
    ...items.map((i) => {
      const existing = current.find((a) => a.orgNodeId === i.orgNodeId && a.positionId === i.positionId);

      return existing ?? { id: nextId(work.db, "asg"), userId, orgNodeId: i.orgNodeId, positionId: i.positionId };
    }),
  ];

  const after = label(items);

  if (before === after) return ok(db, { userId });
  if (newlyUnmanaged(db, work.db).length > 0) return fail("last_manager", LAST_MANAGER_MESSAGE);

  // Riwayat penugasan (PRD 19: "simpan histori assignment"): penugasan yang dilepas diberi waktu berakhir, yang baru dicatat.
  // Di demo ini simulasi; produksi membutuhkan riwayat yang tahan lama dan dapat dikueri (keputusan terbuka PD-2).
  const history = (work.db.assignmentHistory ??= []);
  const same = (a: { orgNodeId: string; positionId: string }, b: { orgNodeId: string; positionId: string }) => a.orgNodeId === b.orgNodeId && a.positionId === b.positionId;

  if (!history.some((h) => h.userId === userId)) {
    // Data awal sebelum ada riwayat: penugasan saat ini dicatat sebagai titik awal (waktu mulai = pembuatan profil).
    for (const a of current) history.push({ id: nextId(work.db, "ahs"), userId, orgNodeId: a.orgNodeId, positionId: a.positionId, startedAt: target.createdAt, endedAt: null, changedBy: null });
  }

  for (const a of current) {
    if (items.some((i) => same(i, a))) continue;

    const open = history.find((h) => h.userId === userId && same(h, a) && h.endedAt === null);

    if (open) open.endedAt = work.now;
  }

  for (const i of items) {
    if (current.some((a) => same(a, i))) continue;

    history.push({ id: nextId(work.db, "ahs"), userId, orgNodeId: i.orgNodeId, positionId: i.positionId, startedAt: work.now, endedAt: null, changedBy: actor.id });
  }

  audit(work, actor, { action: "Ubah", objectType: "Pengguna", objectId: userId, objectLabel: target.fullName, summary: "Penugasan pengguna diubah.", changes: [{ field: "Penugasan", before, after }] });
  alignRole(work, actor, userId);
  if (newlyUnmanaged(db, work.db).length > 0) return fail("last_manager", LAST_MANAGER_MESSAGE);

  return ok(work.db, { userId });
}

/* ------------------------- Auditor dan tim/komite ------------------------- */

/** Penugasan Auditor (PRD §13). Padanan admin_set_auditor (M45): hanya Super Admin, bukan untuk Super Admin, diaudit. */
export function setAuditor(db: DemoDb, actor: Actor, userId: string, on: boolean): CommandResult<{ userId: string }> {
  const denied = adminOnly(db, actor);

  if (denied) return denied;

  const target = getProfile(db, userId);

  if (!target || target.role === "super_admin") return fail("not_found", "Pengguna tidak ditemukan atau sudah Super Admin.");

  const has = (db.auditViewers ?? []).some((v) => v.userId === userId);
  const work = begin(db);

  work.db.auditViewers = on
    ? has ? [...(work.db.auditViewers ?? [])] : [...(work.db.auditViewers ?? []), { userId, grantedBy: actor.id, at: work.now }]
    : (work.db.auditViewers ?? []).filter((v) => v.userId !== userId);
  audit(work, actor, {
    action: on ? "Beri akses auditor" : "Cabut akses auditor",
    objectType: "Pengguna",
    objectId: userId,
    objectLabel: target.fullName,
    summary: on ? "Penugasan Auditor (baca Audit Log) diberikan." : "Penugasan Auditor dicabut.",
    changes: null,
  });

  return ok(work.db, { userId });
}

/**
 * Tim/komite (PRD §6). Padanan admin_save_team (M46): nama 3–100 karakter dan unik (tanpa beda huruf besar), deskripsi maks. 300,
 * hanya Super Admin, diaudit. Tim tidak memberi hak akses apa pun.
 */
export function saveTeam(db: DemoDb, actor: Actor, input: { id: string | null; name: string; description: string; isActive: boolean }): CommandResult<{ teamId: string }> {
  const denied = adminOnly(db, actor);

  if (denied) return denied;

  const name = input.name.trim();
  const description = input.description.trim() || null;

  if (name.length < 3 || name.length > 100) return fail("invalid", "Nama tim 3–100 karakter.", "name");
  if (description && description.length > 300) return fail("invalid", "Deskripsi maksimal 300 karakter.", "description");
  if ((db.teams ?? []).some((t) => t.id !== input.id && sameName(t.name, name))) return fail("duplicate", "Nama tim sudah dipakai.", "name");

  const work = begin(db);
  const teams = [...(work.db.teams ?? [])];

  if (input.id === null) {
    const id = nextId(work.db, "team");

    teams.push({ id, name, description, isActive: input.isActive, createdBy: actor.id, createdAt: work.now, memberIds: [] });
    work.db.teams = teams;
    audit(work, actor, { action: "Buat", objectType: "Tim", objectId: id, objectLabel: name, summary: "Tim/komite dibuat.", changes: null });

    return ok(work.db, { teamId: id });
  }

  const index = teams.findIndex((t) => t.id === input.id);

  if (index < 0) return notFound("Tim");

  const before = teams[index];

  teams[index] = { ...before, name, description, isActive: input.isActive };
  work.db.teams = teams;
  audit(work, actor, {
    action: before.isActive && !input.isActive ? "Nonaktifkan" : !before.isActive && input.isActive ? "Aktifkan" : "Ubah",
    objectType: "Tim",
    objectId: before.id,
    objectLabel: name,
    summary: `Tim/komite diperbarui${before.name !== name ? ` (nama sebelumnya: ${before.name})` : ""}.`,
    changes: null,
  });

  return ok(work.db, { teamId: before.id });
}

/** Ganti seluruh anggota tim. Padanan admin_set_team_members (M46): aktif, bukan Super Admin, maks. 200. */
export function setTeamMembers(db: DemoDb, actor: Actor, teamId: string, userIds: string[]): CommandResult<{ teamId: string; count: number }> {
  const denied = adminOnly(db, actor);

  if (denied) return denied;

  const team = (db.teams ?? []).find((t) => t.id === teamId);

  if (!team) return notFound("Tim");

  const ids = [...new Set(userIds)];

  if (ids.length > 200) return fail("invalid", "Anggota tim maksimal 200 orang.");
  if (ids.some((id) => { const p = getProfile(db, id); return !p || !p.isActive || p.role === "super_admin"; })) return fail("invalid", "Anggota tim harus pengguna aktif dan bukan Super Admin.");

  const added = ids.filter((id) => !team.memberIds.includes(id)).length;
  const removed = team.memberIds.filter((id) => !ids.includes(id)).length;
  const work = begin(db);

  work.db.teams = (work.db.teams ?? []).map((t) => (t.id === teamId ? { ...t, memberIds: ids } : t));
  if (added + removed > 0) {
    audit(work, actor, { action: "Ubah", objectType: "Tim", objectId: teamId, objectLabel: team.name, summary: `Anggota tim diperbarui: ${added} ditambahkan, ${removed} dikeluarkan.`, changes: null });
  }

  return ok(work.db, { teamId, count: ids.length });
}

/* -------------------------------- Organisasi -------------------------------- */

const CHILD_OK: Record<OrgKind, readonly OrgKind[]> = { grup: ["unit"], unit: ["departemen"], departemen: ["divisi"], divisi: ["divisi"] };

function siblingConflict(db: DemoDb, parentId: string | null, name: string, code: string | null, exceptId?: string) {
  const siblings = db.orgNodes.filter((n) => n.parentId === parentId && n.id !== exceptId);

  if (siblings.some((n) => sameName(n.name, name))) return fail("duplicate", "Nama sudah dipakai node lain pada induk yang sama.", "name");
  if (code && siblings.some((n) => n.code?.toLowerCase() === code.toLowerCase())) return fail("duplicate", "Kode sudah dipakai node lain pada induk yang sama.", "code");

  return null;
}

export function addOrgNode(db: DemoDb, actor: Actor, input: { parentId: string; kind: OrgKind; name: string; code: string }): CommandResult<{ nodeId: string }> {
  const denied = adminAny(db, actor);

  if (denied) return denied;
  if (!isGroupAdmin(db, actor) && !canAdminNode(db, actor, input.parentId)) return forbidden();

  const parent = byId(db.orgNodes, input.parentId);

  if (!parent) return notFound("Induk organisasi");
  if (!parent.isActive) return fail("invalid", "Aktifkan induknya terlebih dahulu.");
  if (!CHILD_OK[parent.kind].includes(input.kind)) return fail("invalid", `${input.kind} tidak boleh berada di bawah ${parent.kind}.`, "kind");

  const name = norm(input.name);
  const code = input.code.trim().toUpperCase() || null;

  if (name.length < 2 || name.length > 80) return fail("invalid", "Nama harus 2–80 karakter.", "name");
  if (code && !CODE_PATTERN.test(code)) return fail("invalid", "Kode terdiri dari 2–6 huruf kapital atau angka.", "code");

  const conflict = siblingConflict(db, parent.id, name, code);

  if (conflict) return conflict;

  const work = begin(db);
  const id = nextId(work.db, "org");
  const order = work.db.orgNodes.filter((n) => n.parentId === parent.id).length + 1;

  work.db.orgNodes.push({ id, parentId: parent.id, kind: input.kind, name, code, isActive: true, sortOrder: order });
  if (work.db.nodePositions) work.db.nodePositions.push(...defaultsForNode(work.db, id));
  audit(work, actor, { action: "Buat", objectType: "Organisasi", objectId: id, objectLabel: name, summary: `${input.kind} ditambahkan di bawah ${parent.name}.` });

  return ok(work.db, { nodeId: id });
}

export function renameOrgNode(db: DemoDb, actor: Actor, nodeId: string, input: { name: string; code: string }): CommandResult<{ nodeId: string }> {
  const denied = adminAny(db, actor);

  if (denied) return denied;
  if (!isGroupAdmin(db, actor) && (!canAdminNode(db, actor, nodeId) || adminScopeNode(db, actor.id) === nodeId)) return forbidden();

  const node = byId(db.orgNodes, nodeId);

  if (!node) return notFound("Node organisasi");

  const name = norm(input.name);
  const code = input.code.trim().toUpperCase() || null;

  if (name.length < 2 || name.length > 80) return fail("invalid", "Nama harus 2–80 karakter.", "name");
  if (code && !CODE_PATTERN.test(code)) return fail("invalid", "Kode terdiri dari 2–6 huruf kapital atau angka.", "code");

  const conflict = siblingConflict(db, node.parentId, name, code, nodeId);

  if (conflict) return conflict;
  if (node.name === name && node.code === code) return ok(db, { nodeId });

  const work = begin(db);
  const target = byId(work.db.orgNodes, nodeId)!;
  const changes = [
    ...(target.name !== name ? [{ field: "Nama", before: target.name, after: name }] : []),
    ...(target.code !== code ? [{ field: "Kode", before: target.code, after: code }] : []),
  ];

  target.name = name;
  target.code = code;
  audit(work, actor, { action: "Ubah", objectType: "Organisasi", objectId: nodeId, objectLabel: name, summary: "Node organisasi diubah.", changes });

  return ok(work.db, { nodeId });
}

export function setOrgNodeActive(db: DemoDb, actor: Actor, nodeId: string, active: boolean): CommandResult<{ nodeId: string }> {
  const denied = adminAny(db, actor);

  if (denied) return denied;
  if (!isGroupAdmin(db, actor) && (!canAdminNode(db, actor, nodeId) || adminScopeNode(db, actor.id) === nodeId)) return forbidden();

  const node = byId(db.orgNodes, nodeId);

  if (!node) return notFound("Node organisasi");
  if (node.isActive === active) return ok(db, { nodeId });
  if (node.kind === "grup" && !active) return fail("invalid", "Grup tidak dapat dinonaktifkan.");

  const parent = byId(db.orgNodes, node.parentId);

  if (active && parent && !parent.isActive) return fail("invalid", "Aktifkan induknya terlebih dahulu.");

  const work = begin(db);

  const setActive = (id: string, value: boolean) => {
    const n = byId(work.db.orgNodes, id)!;

    n.isActive = value;

    // Menonaktifkan turut menonaktifkan seluruh turunan (cascade). Mengaktifkan tidak mengaktifkan turunan.
    if (!value) work.db.orgNodes.filter((c) => c.parentId === id && c.isActive).forEach((c) => setActive(c.id, false));
  };

  setActive(nodeId, active);

  audit(work, actor, {
    action: active ? "Aktifkan" : "Nonaktifkan",
    objectType: "Organisasi",
    objectId: nodeId,
    objectLabel: node.name,
    summary: active ? `${node.kind} diaktifkan kembali.` : `${node.kind} dinonaktifkan beserta seluruh turunannya.`,
    changes: [{ field: "Status", before: active ? "Nonaktif" : "Aktif", after: active ? "Aktif" : "Nonaktif" }],
  });

  return ok(work.db, { nodeId });
}

/* ------------------------------------ Pengaturan alur kerja (PRD 10 r9, 13) ------------------------------------ */

export function saveMeetingType(db: DemoDb, actor: Actor, input: { id: string | null; code: string; name: string; isActive: boolean; sortOrder: number }): CommandResult<{ typeId: string }> {
  const denied = adminOnly(db, actor);

  if (denied) return denied;

  const name = norm(input.name);

  if (name.length < 2 || name.length > 60) return fail("invalid", "Nama jenis rapat harus 2-60 karakter.", "name");
  if (!input.id && !/^[a-z0-9_]{2,30}$/.test(input.code)) return fail("invalid", "Kode harus 2-30 huruf kecil, angka, atau garis bawah.", "code");
  if (db.meetingTypes.some((t) => t.id !== input.id && (sameName(t.name, name) || (!input.id && t.id === input.code)))) return fail("duplicate", "Jenis rapat dengan nama atau kode ini sudah ada.", "name");
  if (input.id && !byId(db.meetingTypes, input.id)) return notFound("Jenis rapat");
  if (!input.isActive && !db.meetingTypes.some((t) => t.id !== input.id && t.isActive !== false)) return fail("invalid", "Minimal satu jenis rapat harus aktif.", "name");

  const work = begin(db);
  const typeId = input.id ?? input.code;
  const next = { id: typeId, name, isActive: input.isActive, sortOrder: input.sortOrder };

  work.db.meetingTypes = input.id ? work.db.meetingTypes.map((t) => (t.id === typeId ? next : t)) : [...work.db.meetingTypes, next];
  audit(work, actor, { action: input.id ? "Ubah" : "Buat", objectType: "Jenis Rapat", objectId: typeId, objectLabel: name, summary: input.id ? "Jenis rapat diubah." : "Jenis rapat ditambahkan.", changes: [{ field: "Aktif", before: null, after: String(input.isActive) }] });

  return ok(work.db, { typeId });
}

export function setReviewSla(db: DemoDb, actor: Actor, days: number): CommandResult<{ days: number }> {
  const denied = adminOnly(db, actor);

  if (denied) return denied;
  if (!Number.isInteger(days) || days < 1 || days > 30) return fail("invalid", "Batas tinjauan harus 1-30 hari.", "days");

  const work = begin(db);
  const before = work.db.settings.reviewSlaDays;

  work.db.settings = { ...work.db.settings, reviewSlaDays: days };
  audit(work, actor, { action: "Ubah", objectType: "Pengaturan", objectId: "minute_review_sla_days", objectLabel: "Batas tinjauan notulen", summary: "Batas hari tinjauan notulen diubah.", changes: [{ field: "Hari", before: before ? String(before) : null, after: String(days) }] });

  return ok(work.db, { days });
}

export function setCompletionRule(db: DemoDb, actor: Actor, unitId: string, rule: "note_or_evidence" | "evidence_required"): CommandResult<{ unitId: string }> {
  const denied = adminOnly(db, actor);

  if (denied) return denied;

  const unit = byId(db.orgNodes, unitId);

  if (!unit || unit.kind !== "unit") return notFound("Unit");
  if (rule !== "note_or_evidence" && rule !== "evidence_required") return fail("invalid", "Aturan tidak dikenal.", "rule");

  const work = begin(db);

  work.db.settings = { ...work.db.settings, completionRules: { ...work.db.settings.completionRules, [unitId]: rule } };
  audit(work, actor, { action: "Ubah", objectType: "Pengaturan", objectId: unitId, objectLabel: `Aturan selesai ${unit.name}`, summary: "Aturan penyelesaian tindak lanjut unit diubah.", changes: [{ field: "Aturan", before: null, after: rule }] });

  return ok(work.db, { unitId });
}

/* ------------------------ Jabatan per node organisasi (Tahap A) ------------------------ */

/** Padanan admin_save_node_position: tambah atau ubah jabatan di sebuah node. */
export function saveNodePosition(db: DemoDb, actor: Actor, nodeId: string, positionId: string, role: string): CommandResult<{ nodeId: string }> {
  if (!canAdminNode(db, actor, nodeId)) return forbidden();

  const node = byId(db.orgNodes, nodeId);
  const position = byId(db.positions, positionId);

  if (!node || !node.isActive) return fail("invalid", "Unit atau departemen tidak ditemukan atau tidak aktif.");
  if (!position || !position.isActive) return fail("invalid", "Jabatan tidak ditemukan atau tidak aktif.");
  if (!(POSITION_ROLES as readonly string[]).includes(role)) return fail("invalid", "Role jabatan tidak valid.");

  const next = role as (typeof POSITION_ROLES)[number];
  const rows = nodePositionsOf(db);
  const old = rows.find((r) => r.orgNodeId === nodeId && r.positionId === positionId);

  const work = begin(db);

  work.db.nodePositions = [...rows.filter((r) => !(r.orgNodeId === nodeId && r.positionId === positionId)), { orgNodeId: nodeId, positionId, role: next }];
  if (old && old.role !== next) for (const a of work.db.assignments.filter((x) => x.orgNodeId === nodeId && x.positionId === positionId)) alignRole(work, actor, a.userId);
  if (newlyUnmanaged(db, work.db).length > 0) return fail("last_manager", LAST_MANAGER_MESSAGE);
  audit(work, actor, { action: old ? "Ubah jabatan" : "Tambah jabatan", objectType: "Jabatan", objectId: `${nodeId}|${positionId}`, objectLabel: `${node.name} · ${position.name}`, summary: `Jabatan di struktur organisasi disimpan (hak: ${ROLE_LABELS[next]}).` });

  return ok(work.db, { nodeId });
}

/** Padanan admin_remove_node_position: ditolak bila jabatan masih dipegang akun. */
export function removeNodePosition(db: DemoDb, actor: Actor, nodeId: string, positionId: string): CommandResult<{ nodeId: string }> {
  if (!canAdminNode(db, actor, nodeId)) return forbidden();

  const rows = nodePositionsOf(db);
  const node = byId(db.orgNodes, nodeId);
  const position = byId(db.positions, positionId);

  if (!node || !position || !rows.some((r) => r.orgNodeId === nodeId && r.positionId === positionId)) return notFound("Jabatan");

  const held = db.assignments.filter((a) => a.orgNodeId === nodeId && a.positionId === positionId).length;

  if (held > 0) return fail("invalid", `Jabatan ini masih dipegang ${held} akun. Pindahkan penugasannya lebih dulu.`);

  const work = begin(db);

  work.db.nodePositions = rows.filter((r) => !(r.orgNodeId === nodeId && r.positionId === positionId));
  audit(work, actor, { action: "Hapus jabatan", objectType: "Jabatan", objectId: `${nodeId}|${positionId}`, objectLabel: `${node.name} · ${position.name}`, summary: "Jabatan dihapus dari struktur organisasi." });

  return ok(work.db, { nodeId });
}

/** Padanan admin_realign_account_roles: selaraskan role semua akun aktif dengan jabatannya; mengembalikan jumlah yang berubah. */
export function realignAccountRoles(db: DemoDb, actor: Actor): CommandResult<{ changed: number }> {
  const denied = adminOnly(db, actor);

  if (denied) return denied;

  const work = begin(db);
  let changed = 0;

  for (const p of [...work.db.profiles].filter((x) => x.isActive && x.role !== "super_admin").sort((a, b) => a.fullName.localeCompare(b.fullName, "id"))) {
    if (alignRole(work, actor, p.id)) changed += 1;
  }

  if (newlyUnmanaged(db, work.db).length > 0) return fail("last_manager", LAST_MANAGER_MESSAGE);

  return ok(work.db, { changed });
}

/* ------------------- Super Admin bertingkat dan persetujuan (Tahap C dan G) ------------------- */

const APPROVAL_TTL_MS = 30 * 60_000;

/** Super Admin aktif tanpa cakupan = Grup; yang punya cakupan dan masih aktif = pengurus unitnya. */
const isScopedAdmin = (db: DemoDb, userId: string) => !!adminScopeNode(db, userId);

/**
 * Padanan require_admin_approval: butuh persetujuan yang masih berlaku untuk (tindakan, sasaran) milik pelaku, lalu menandainya terpakai.
 * Mengembalikan galat bila tidak ada; null bila ada dan sudah dipakai (pada work yang sedang disusun).
 */
function consumeApproval(work: ReturnType<typeof begin>, actor: Actor, action: AdminApprovalRec["action"], targetId: string) {
  const now = Date.parse(work.now);
  const found = (work.db.adminApprovals ?? []).find(
    (a) => a.action === action && a.targetUserId === targetId && a.requestedBy === actor.id && a.status === "disetujui" && !!a.expiresAt && Date.parse(a.expiresAt) > now,
  );

  if (!found) return fail("approval_required", "Tindakan ini perlu persetujuan CEO. Ajukan lebih dulu di halaman Persetujuan Administrasi.");

  found.status = "dipakai";
  audit(work, actor, { action: "Gunakan persetujuan", objectType: "Pengguna", objectId: targetId, objectLabel: getProfile(work.db, targetId)?.fullName ?? "?", summary: `Persetujuan ${getProfile(work.db, found.approverId ?? "")?.fullName ?? "pihak berwenang"} dipakai untuk ${approvalActionLabel(action).toLowerCase()}.` });

  return null;
}

/** Padanan admin_set_node_admin. */
export function setNodeAdmin(db: DemoDb, actor: Actor, userId: string, nodeId: string): CommandResult<{ userId: string }> {
  const denied = adminAny(db, actor);

  if (denied) return denied;

  const node = byId(db.orgNodes, nodeId);
  const target = getProfile(db, userId);

  if (!node || !node.isActive) return fail("invalid", "Unit atau departemen tidak ditemukan atau tidak aktif.");
  if (!target || !target.isActive) return fail("invalid", "Pengguna tidak ditemukan atau tidak aktif.");
  if (userId === actor.id) return fail("invalid", "Anda tidak dapat menunjuk diri sendiri.");

  if (isGroupAdmin(db, actor)) {
    if (node.kind !== "unit") return fail("invalid", "Super Admin Grup hanya menunjuk Super Admin Unit. Super Admin turunan ditunjuk oleh Super Admin unitnya.");
    if (target.role === "super_admin" && !isScopedAdmin(db, userId)) return fail("invalid", "Akun ini sudah Super Admin Grup.");
  } else {
    const own = adminScopeNode(db, actor.id)!;
    const unit = byId(db.orgNodes, own);

    if (!adminNodes(db, actor).has(nodeId) || nodeId === own) return forbidden();
    if (node.kind === "unit" || node.kind === "grup") return fail("invalid", "Super Admin turunan hanya untuk departemen atau divisi.");
    if (unit?.adminDepth !== "divisi") return forbidden();
    if (target.role === "super_admin") return fail("invalid", "Akun ini sudah Super Admin.");
  }

  const work = begin(db);
  const profile = getProfile(work.db, userId)!;
  const existing = (work.db.adminScopes ?? []).find((s) => s.userId === userId);

  if (existing && existing.orgNodeId !== nodeId) {
    const needed = consumeApproval(work, actor, "ubah_cakupan_admin", userId);

    if (needed) return needed;
  }

  profile.role = "super_admin";
  profile.updatedAt = work.now;
  work.db.adminScopes = [...(work.db.adminScopes ?? []).filter((s) => s.userId !== userId), { userId, orgNodeId: nodeId, appointedBy: actor.id }];
  audit(work, actor, { action: "Tunjuk Super Admin", objectType: "Pengguna", objectId: userId, objectLabel: profile.fullName, summary: `Ditunjuk sebagai Super Admin untuk ${node.name}.`, changes: [{ field: "Cakupan", before: null, after: node.name }] });

  return ok(work.db, { userId });
}

/** Padanan admin_remove_node_admin (memerlukan persetujuan). */
export function removeNodeAdmin(db: DemoDb, actor: Actor, userId: string): CommandResult<{ userId: string }> {
  const denied = adminAny(db, actor);

  if (denied) return denied;

  const scope = adminScopeNode(db, userId);

  if (!scope) return fail("invalid", "Akun ini bukan Super Admin Unit.");
  if (!isGroupAdmin(db, actor) && (userId === actor.id || !adminNodes(db, actor).has(scope))) return forbidden();

  const work = begin(db);
  const profile = getProfile(work.db, userId)!;
  const needed = consumeApproval(work, actor, "cabut_super_admin", userId);

  if (needed) return needed;

  const next: AppRole = derivedAccountRole(work.db, userId) ?? "staff";

  work.db.adminScopes = (work.db.adminScopes ?? []).filter((s) => s.userId !== userId);
  profile.role = next;
  profile.updatedAt = work.now;
  audit(work, actor, { action: "Cabut Super Admin", objectType: "Pengguna", objectId: userId, objectLabel: profile.fullName, summary: "Cakupan Super Admin dicabut.", changes: [{ field: "Peran", before: ROLE_LABELS.super_admin, after: ROLE_LABELS[next] }] });

  return ok(work.db, { userId });
}

/** Padanan admin_set_unit_admin_depth (hanya Grup); ditolak selama masih ada Super Admin turunan saat menurunkan. */
export function setUnitAdminDepth(db: DemoDb, actor: Actor, unitId: string, depth: "unit" | "divisi"): CommandResult<{ unitId: string }> {
  const denied = adminOnly(db, actor);

  if (denied) return denied;

  const unit = byId(db.orgNodes, unitId);

  if (!unit || unit.kind !== "unit") return notFound("Unit");
  if (depth !== "unit" && depth !== "divisi") return fail("invalid", 'Kedalaman harus "unit" atau "divisi".');
  if ((unit.adminDepth ?? "unit") === depth) return ok(db, { unitId });

  const below = descendantsOf(db, [unitId]);

  if (depth === "unit" && (db.adminScopes ?? []).some((s) => s.orgNodeId !== unitId && below.has(s.orgNodeId))) {
    return fail("invalid", "Masih ada Super Admin turunan di unit ini. Cabut dulu penunjukannya sebelum menurunkan kedalaman.");
  }

  const work = begin(db);

  byId(work.db.orgNodes, unitId)!.adminDepth = depth;
  audit(work, actor, { action: "Ubah", objectType: "Organisasi", objectId: unitId, objectLabel: unit.name, summary: "Kedalaman Super Admin unit diubah.", changes: [{ field: "Kedalaman", before: unit.adminDepth ?? "unit", after: depth }] });

  return ok(work.db, { unitId });
}

/** Padanan admin_approver_eligible: CEO aktif; bila tidak ada CEO aktif, Super Admin Grup lain (bukan pemohon). */
export function canApprove(db: DemoDb, userId: string, requesterId: string | null): boolean {
  const profile = getProfile(db, userId);

  if (!profile || !profile.isActive || userId === requesterId) return false;
  if (profile.role === "ceo") return true;

  return profile.role === "super_admin" && !isScopedAdmin(db, userId) && !db.profiles.some((p) => p.role === "ceo" && p.isActive);
}

/** Padanan admin_request_approval. */
export function requestAdminApproval(db: DemoDb, actor: Actor, action: string, targetId: string, reason: string): CommandResult<{ approvalId: string }> {
  const denied = adminAny(db, actor);

  if (denied) return denied;
  if (!APPROVAL_ACTIONS.some((a) => a.value === action)) return fail("invalid", "Jenis tindakan tidak dikenal.");
  if (reason.trim().length < 5 || reason.trim().length > 300) return fail("invalid", "Alasan harus 5–300 karakter.");
  if (targetId === actor.id) return fail("invalid", "Anda tidak dapat mengajukan tindakan terhadap diri sendiri.");

  const target = getProfile(db, targetId);

  if (!target || target.role !== "super_admin") return fail("invalid", "Persetujuan hanya untuk tindakan terhadap akun Super Admin.");

  const scope = adminScopeNode(db, targetId);

  if (!isGroupAdmin(db, actor) && (!scope || !adminNodes(db, actor).has(scope) || scope === adminScopeNode(db, actor.id))) return forbidden();
  if ((db.adminApprovals ?? []).some((a) => a.status === "menunggu" && a.requestedBy === actor.id && a.action === action && a.targetUserId === targetId)) return fail("duplicate", "Permintaan serupa untuk akun ini masih menunggu keputusan.");

  const work = begin(db);
  const id = nextId(work.db, "apv");

  (work.db.adminApprovals ??= []).push({ id, action: action as AdminApprovalRec["action"], targetUserId: targetId, requestedBy: actor.id, approverId: null, reason: reason.trim(), status: "menunggu", createdAt: work.now, decidedAt: null, expiresAt: null });
  audit(work, actor, { action: "Ajukan persetujuan", objectType: "Pengguna", objectId: targetId, objectLabel: target.fullName, summary: `Permintaan persetujuan untuk ${approvalActionLabel(action).toLowerCase()} diajukan.`, changes: [{ field: "Alasan", before: null, after: reason.trim() }] });

  return ok(work.db, { approvalId: id });
}

/** Padanan admin_decide_approval. Verifikasi kata sandi penyetuju dilakukan antarmuka (Demo: kata sandi tidak kosong). */
export function decideAdminApproval(db: DemoDb, actor: Actor, approvalId: string, approve: boolean): CommandResult<{ approvalId: string }> {
  const found = (db.adminApprovals ?? []).find((a) => a.id === approvalId);

  if (!found || found.status !== "menunggu") return notFound("Permintaan");
  if (!canApprove(db, actor.id, found.requestedBy)) return forbidden();

  const work = begin(db);
  const rec = work.db.adminApprovals!.find((a) => a.id === approvalId)!;

  rec.status = approve ? "disetujui" : "ditolak";
  rec.approverId = actor.id;
  rec.decidedAt = work.now;
  rec.expiresAt = approve ? new Date(Date.parse(work.now) + APPROVAL_TTL_MS).toISOString() : null;
  audit(work, actor, { action: approve ? "Setujui" : "Tolak", objectType: "Pengguna", objectId: rec.targetUserId, objectLabel: getProfile(work.db, rec.targetUserId)?.fullName ?? "?", summary: `Permintaan ${approvalActionLabel(rec.action).toLowerCase()} ${approve ? "disetujui" : "ditolak"}.` });

  return ok(work.db, { approvalId });
}
