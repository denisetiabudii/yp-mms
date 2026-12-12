/**
 * Persetujuan perubahan hak akses di Demo (padanan admin_approvals, migrasi 20270108000000 dan 20270109000000): setiap perubahan hak akses oleh Super Admin
 * wajib disetujui pihak berwenang menurut kewenangan (Direktur/Mudir unit untuk perubahan di unitnya; CEO atau wakil yang ditunjuk CEO untuk tingkat grup,
 * tindakan terhadap Super Admin, dan lintas unit). Persetujuan terikat pada tindakan dan ISI perubahan, pemohon, 30 menit, sekali pakai.
 */

import { audit, begin, fail, forbidden, nextId, notFound, ok, byId } from "@/domain/core";
import { adminNodes, adminScopeNode, descendantsOf, getProfile, isAdmin, isGroupAdmin, roleScope } from "@/domain/policy";
import type { Actor, AdminApprovalRec, CommandResult, DemoDb } from "@/domain/types";
import { approvalActionLabel } from "@/lib/admin-approval";
import { ROLE_LABELS, type AppRole } from "@/lib/auth/roles";

export type ApprovalAction = AdminApprovalRec["action"];
type Work = ReturnType<typeof begin>;

const TTL_MS = 30 * 60_000;
const CEO_ONLY_ACTIONS: readonly string[] = ["selaraskan_role", "tunjuk_admin", "ubah_cakupan_admin", "cabut_super_admin", "ubah_kedalaman_admin", "atur_auditor", "akses_rapat_admin", "penanggung_jawab_rapat"];

type Items = { org_node_id: string; position_id: string }[];

export type Described = { targetUserId: string | null; args: Record<string, unknown>; scopeNodes: string[]; ceoOnly: boolean; summary: string };

/** Padanan approval_descriptor: bentuk baku argumen (untuk pencocokan), node terdampak (menentukan penyetuju), dan ringkasan untuk penyetuju. */
export function describeApproval(db: DemoDb, action: string, raw: Record<string, unknown>): Described {
  const userId = typeof raw.user === "string" ? raw.user : null;
  const nodeId = typeof raw.node === "string" ? raw.node : null;
  const target = userId ? getProfile(db, userId) : undefined;
  const name = target?.fullName;
  const held = (id: string | null) => db.assignments.filter((a) => a.userId === id).map((a) => a.orgNodeId);
  let args: Record<string, unknown> = raw;
  let scope: string[] = [];
  let summary = `${approvalActionLabel(action)} ${name ?? ""}`.trim();
  let ceoOnly = CEO_ONLY_ACTIONS.includes(action);

  switch (action) {
    case "ubah_penugasan": {
      const items = [...((raw.items as Items | undefined) ?? [])].map((i) => ({ n: i.org_node_id, p: i.position_id })).sort((a, b) => (a.n + a.p).localeCompare(b.n + b.p));

      args = { user: userId, items };
      scope = [...new Set([...held(userId), ...items.map((i) => i.n)])];
      summary = `Ubah penugasan ${name ?? "?"}: ${items.map((i) => `${byId(db.orgNodes, i.n)?.name ?? "?"} — ${byId(db.positions, i.p)?.name ?? "?"}`).join("; ") || "(tanpa penugasan)"}`;
      break;
    }
    case "aktifkan_akun":
    case "nonaktifkan_akun":
    case "hapus_akun":
      args = { user: userId };
      scope = held(userId);
      break;
    case "ubah_role_akun":
      args = { user: userId, role: raw.role ?? null };
      scope = held(userId);
      ceoOnly = raw.role === "super_admin";
      summary = `Ubah role akun ${name ?? "?"} menjadi ${ROLE_LABELS[raw.role as AppRole] ?? "?"}`;
      break;
    case "tambah_node": {
      const parent = typeof raw.parent === "string" ? raw.parent : null;
      const nm = String(raw.name ?? "").trim();

      args = { parent, name: nm, code: String(raw.code ?? "").trim() || null };
      scope = parent ? [parent] : [];
      summary = `Tambah node organisasi "${nm}" di ${byId(db.orgNodes, parent)?.name ?? "?"}`;
      break;
    }
    case "ubah_node":
    case "aktif_node": {
      const own = nodeId ? byId(db.orgNodes, nodeId) : undefined;
      const parent = own?.kind === "unit" ? own.parentId : null;

      scope = [nodeId, parent].filter((x): x is string => !!x);

      if (action === "ubah_node") {
        args = { node: nodeId, name: String(raw.name ?? "").trim(), code: String(raw.code ?? "").trim() || null };
        summary = `Ubah node organisasi ${own?.name ?? "?"} menjadi "${String(raw.name ?? "").trim()}"`;
      } else {
        args = { node: nodeId, active: raw.active === true };
        summary = `${raw.active === true ? "Aktifkan" : "Nonaktifkan"} node organisasi ${own?.name ?? "?"}${raw.active === true ? "" : " (dan seluruh turunannya)"}`;
      }

      break;
    }
    case "ubah_pengaturan":
      args = { setting: String(raw.setting ?? ""), value: raw.value ?? null };
      summary = `Ubah pengaturan sistem: ${String(raw.setting ?? "")} menjadi ${JSON.stringify(raw.value ?? null).slice(0, 120)}`;
      break;
    case "simpan_jenis_rapat":
      args = { id: raw.id ?? null, code: raw.code ?? null, name: String(raw.name ?? "").trim(), active: raw.active ?? null, sort: raw.sort ?? null };
      summary = `${raw.id ? "Ubah" : "Tambah"} jenis rapat "${String(raw.name ?? "").trim()}"`;
      break;
    case "simpan_tim":
      args = { team: raw.team ?? null, name: String(raw.name ?? "").trim(), description: String(raw.description ?? "").trim() || null, active: raw.active ?? null };
      summary = `${raw.team ? "Ubah" : "Buat"} tim/komite "${String(raw.name ?? "").trim()}"`;
      break;
    case "anggota_tim": {
      const users = [...((raw.users as string[] | undefined) ?? [])].sort();

      args = { team: raw.team ?? null, users };
      summary = `Ubah anggota tim ${(db.teams ?? []).find((t) => t.id === raw.team)?.name ?? "?"} (${users.length} anggota)`;
      break;
    }
    case "ubah_profil_akun":
      args = { user: userId, name: String(raw.name ?? "").trim(), employee_no: String(raw.employee_no ?? "").trim() || null };
      scope = held(userId);
      summary = `Ubah nama/NOID akun ${name ?? "?"} menjadi "${String(raw.name ?? "").trim()}"`;
      break;
    case "ubah_jabatan_node":
      args = { node: nodeId, position: raw.position ?? null, role: raw.role ?? null };
      scope = nodeId ? [nodeId] : [];
      summary = `Jabatan ${byId(db.positions, raw.position as string)?.name ?? "?"} di ${byId(db.orgNodes, nodeId)?.name ?? "?"}: ${raw.role ? `hak akses ${ROLE_LABELS[raw.role as AppRole]}` : "dihapus"}`;
      break;
    case "selaraskan_role":
      args = {};
      summary = "Selaraskan role semua akun dengan jabatannya";
      break;
    case "tunjuk_admin":
    case "ubah_cakupan_admin":
      args = { user: userId, node: nodeId };
      summary = `Menunjuk Super Admin ${name ?? "?"} untuk ${byId(db.orgNodes, nodeId)?.name ?? "?"}`;
      break;
    case "cabut_super_admin":
      args = { user: userId };
      break;
    case "ubah_kedalaman_admin":
      args = { node: nodeId, depth: raw.depth ?? null };
      summary = `Kedalaman Super Admin ${byId(db.orgNodes, nodeId)?.name ?? "?"} menjadi ${String(raw.depth)}`;
      break;
    case "atur_auditor":
      args = { user: userId, on: raw.on === true };
      summary = `${raw.on === true ? "Beri" : "Cabut"} penugasan Auditor ${name ?? "?"}`;
      break;
    case "mutasi_butuh":
      args = { dest: nodeIdOf(raw.dest), position: raw.position ?? null };
      scope = raw.dest ? [String(raw.dest)] : [];
      summary = `Kebutuhan personel: ${byId(db.positions, raw.position as string)?.name ?? "?"} untuk ${byId(db.orgNodes, raw.dest as string)?.name ?? "?"}`;
      break;
    case "mutasi_lepas":
    case "mutasi_eksekusi_induk":
    case "mutasi_eksekusi_tujuan": {
      const t = (db.staffTransfers ?? []).find((x) => x.id === raw.transfer);
      const who = t?.userId ? getProfile(db, t.userId)?.fullName : undefined;

      args = { transfer: raw.transfer ?? null };
      scope = action === "mutasi_lepas" && t?.sourceNodeId ? [t.sourceNodeId] : action === "mutasi_eksekusi_tujuan" && t ? [t.destNodeId] : [];
      ceoOnly = action === "mutasi_eksekusi_induk";
      summary = `${action === "mutasi_lepas" ? "Lepas" : action === "mutasi_eksekusi_induk" ? "Laksanakan perpindahan (induk)" : "Laksanakan perpindahan (tujuan)"} ${who ?? "?"} dari ${byId(db.orgNodes, t?.sourceNodeId)?.name ?? "?"} ke ${byId(db.orgNodes, t?.destNodeId)?.name ?? "?"}`;
      break;
    }
    default:
      break;
  }

  // Terhadap Super Admin, tanpa node terdampak, atau yang menyentuh tingkat grup: hanya CEO atau wakilnya.
  ceoOnly = ceoOnly || target?.role === "super_admin" || scope.length === 0 || scope.some((id) => byId(db.orgNodes, id)?.kind === "grup");

  return { targetUserId: userId, args, scopeNodes: scope, ceoOnly, summary };
}

const nodeIdOf = (v: unknown) => (typeof v === "string" ? v : null);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Padanan admin_approver_eligible. */
export function canApproveFor(db: DemoDb, userId: string, requesterId: string | null, scopeNodes: string[], ceoOnly: boolean): boolean {
  const profile = getProfile(db, userId);

  if (!profile || !profile.isActive || userId === requesterId) return false;
  if (profile.role === "ceo" || (db.approvalDelegates ?? []).includes(userId)) return true;
  if (!ceoOnly && scopeNodes.length > 0 && profile.role === "direktur_unit") {
    const mine = roleScope(db, userId, ["direktur_unit"]);

    if (scopeNodes.every((n) => mine.has(n))) return true;
  }

  // Wakil penyetuju unit (keputusan #12): seluruh node terdampak harus berada di dalam unit yang ia wakili.
  if (!ceoOnly && scopeNodes.length > 0 && (db.unitApprovers ?? []).some((d) => d.userId === userId && unitApproverEligible(db, userId, d.orgNodeId) && scopeNodes.every((n) => descendantsOf(db, [d.orgNodeId]).has(n)))) return true;

  const covered = db.profiles.some((p) => p.isActive && (p.role === "ceo" || (db.approvalDelegates ?? []).includes(p.id)));

  return !covered && profile.role === "super_admin" && !adminScopeNode(db, userId);
}

/** Boleh melihat halaman persetujuan sebagai penyetuju (CEO, wakil, Direktur/Mudir, atau pengganti empat mata). */
export const isApproverAccount = (db: DemoDb, userId: string) => {
  const p = getProfile(db, userId);

  return !!p && p.isActive && (p.role === "ceo" || p.role === "direktur_unit" || isUnitApprover(db, userId) || (db.approvalDelegates ?? []).includes(userId) || (p.role === "super_admin" && !adminScopeNode(db, userId)));
};

/**
 * Padanan require_admin_approval: butuh persetujuan yang masih berlaku untuk (tindakan, isi perubahan) milik pelaku, lalu menandainya terpakai.
 * Mengembalikan galat (dengan tindakan dan argumen agar permintaan dapat diajukan otomatis) bila tidak ada; null bila ada. Bila \`approvalsOff\`, selalu null.
 */
export function gate(work: Work, actor: Actor, action: ApprovalAction, raw: Record<string, unknown>) {
  if (work.db.approvalsOff) return null;

  const d = describeApproval(work.db, action, raw);
  const now = Date.parse(work.now);
  const found = (work.db.adminApprovals ?? []).find((a) => a.action === action && same(a.args, d.args) && a.requestedBy === actor.id && a.status === "disetujui" && !!a.expiresAt && Date.parse(a.expiresAt) > now);

  if (!found) {
    const result = fail("approval_required", "Perubahan hak akses perlu persetujuan pihak berwenang. Permintaan diajukan; setelah disetujui (lihat Persetujuan Administrasi), ulangi perubahan ini dalam 30 menit.");

    result.error.approval = { action, args: raw };

    return result;
  }

  found.status = "dipakai";
  audit(work, actor, { action: "Gunakan persetujuan", objectType: "Persetujuan", objectId: found.id, objectLabel: found.summary, summary: `Persetujuan ${getProfile(work.db, found.approverId ?? "")?.fullName ?? "pihak berwenang"} dipakai.` });

  return null;
}

/** Padanan admin_request_approval. */
export function requestAdminApproval(db: DemoDb, actor: Actor, action: string, args: Record<string, unknown> | string, reason: string): CommandResult<{ approvalId: string }> {
  if (!isAdmin(db, actor)) return forbidden();

  const raw: Record<string, unknown> = typeof args === "string" ? { user: args } : args;

  if (!approvalActionLabel(action) || approvalActionLabel(action) === action) return fail("invalid", "Jenis tindakan tidak dikenal.");
  if (reason.trim().length < 5 || reason.trim().length > 300) return fail("invalid", "Alasan harus 5–300 karakter.");

  const d = describeApproval(db, action, raw);

  if (action === "cabut_super_admin" && getProfile(db, d.targetUserId ?? "")?.role !== "super_admin") return fail("invalid", "Pencabutan hanya untuk akun Super Admin.");
  if (d.targetUserId === actor.id && action !== "ubah_penugasan") return fail("invalid", "Anda tidak dapat mengajukan tindakan terhadap diri sendiri.");

  const nodes = adminNodes(db, actor);

  if (!isGroupAdmin(db, actor) && (d.scopeNodes.length === 0 || d.scopeNodes.some((n) => !nodes.has(n)))) return forbidden();
  if ((db.adminApprovals ?? []).some((a) => a.status === "menunggu" && a.requestedBy === actor.id && a.action === action && same(a.args, d.args))) return fail("duplicate", "Permintaan serupa masih menunggu keputusan.");

  const work = begin(db);
  const id = nextId(work.db, "apv");

  (work.db.adminApprovals ??= []).push({ id, action: action as ApprovalAction, targetUserId: d.targetUserId, requestedBy: actor.id, approverId: null, reason: reason.trim(), status: "menunggu", createdAt: work.now, decidedAt: null, expiresAt: null, args: d.args, scopeNodes: d.scopeNodes, ceoOnly: d.ceoOnly, summary: d.summary });
  audit(work, actor, { action: "Ajukan persetujuan", objectType: "Persetujuan", objectId: id, objectLabel: d.summary, summary: "Permintaan persetujuan diajukan.", changes: [{ field: "Alasan", before: null, after: reason.trim() }] });

  return ok(work.db, { approvalId: id });
}

/** Padanan admin_decide_approval. Verifikasi kata sandi penyetuju dilakukan antarmuka (Demo: kata sandi tidak kosong). */
export function decideAdminApproval(db: DemoDb, actor: Actor, approvalId: string, approve: boolean): CommandResult<{ approvalId: string }> {
  const found = (db.adminApprovals ?? []).find((a) => a.id === approvalId);

  if (!found || found.status !== "menunggu") return notFound("Permintaan");
  if (!canApproveFor(db, actor.id, found.requestedBy, found.scopeNodes, found.ceoOnly)) return forbidden();

  const work = begin(db);
  const rec = work.db.adminApprovals!.find((a) => a.id === approvalId)!;

  rec.status = approve ? "disetujui" : "ditolak";
  rec.approverId = actor.id;
  rec.decidedAt = work.now;
  rec.expiresAt = approve ? new Date(Date.parse(work.now) + TTL_MS).toISOString() : null;
  audit(work, actor, { action: approve ? "Setujui" : "Tolak", objectType: "Persetujuan", objectId: rec.id, objectLabel: rec.summary, summary: `Permintaan ${approve ? "disetujui" : "ditolak"}.` });

  return ok(work.db, { approvalId });
}

/** Padanan admin_set_approval_delegate: hanya CEO aktif; wakil = akun aktif berrole CEO atau Direktur/Mudir Unit. */
export function setApprovalDelegate(db: DemoDb, actor: Actor, userId: string, on: boolean): CommandResult<{ userId: string }> {
  const me = getProfile(db, actor.id);

  if (!me || !me.isActive || me.role !== "ceo") return forbidden();

  const target = getProfile(db, userId);

  if (!target || !target.isActive || !["ceo", "direktur_unit"].includes(target.role)) return fail("invalid", "Wakil harus akun aktif berrole CEO atau Direktur/Mudir Unit.");
  if (userId === actor.id) return fail("invalid", "CEO tidak perlu menunjuk dirinya sendiri.");

  const work = begin(db);
  const current = new Set(work.db.approvalDelegates ?? []);

  if (on) current.add(userId);
  else current.delete(userId);

  work.db.approvalDelegates = [...current];
  audit(work, actor, { action: on ? "Tunjuk wakil penyetuju" : "Cabut wakil penyetuju", objectType: "Pengguna", objectId: userId, objectLabel: target.fullName, summary: on ? "Ditunjuk CEO sebagai wakil penyetuju tindakan administrasi." : "Penunjukan wakil penyetuju dicabut." });

  return ok(work.db, { userId });
}

/** Padanan unit_approver_eligible: aktif, berole Direktur/Mudir, Manager, atau Kepala Divisi, dan bertugas di unit itu atau di bawahnya. */
export function unitApproverEligible(db: DemoDb, userId: string, unitId: string): boolean {
  const p = getProfile(db, userId);

  if (!p || !p.isActive || !["direktur_unit", "manager", "kepala_divisi"].includes(p.role)) return false;

  const within = descendantsOf(db, [unitId]);

  return db.assignments.some((a) => a.userId === userId && within.has(a.orgNodeId));
}

/** Padanan is_unit_approver(): wakil penyetuju sebuah unit yang masih sah. */
export const isUnitApprover = (db: DemoDb, userId: string) => (db.unitApprovers ?? []).some((d) => d.userId === userId && unitApproverEligible(db, userId, d.orgNodeId));

const isApprovalChief = (db: DemoDb, userId: string) => {
  const p = getProfile(db, userId);

  return !!p && p.isActive && (p.role === "ceo" || (db.approvalDelegates ?? []).includes(userId));
};

/** Padanan unit_approver_units() + unit_approver_candidates(): unit yang boleh diatur pemanggil beserta calon dan wakilnya. */
export function unitApproverOverview(db: DemoDb, actor: Actor) {
  const me = getProfile(db, actor.id);

  if (!me || !me.isActive) return [];

  const mine = me.role === "direktur_unit" ? roleScope(db, actor.id, ["direktur_unit"]) : new Set<string>();

  return db.orgNodes
    .filter((n) => n.kind === "unit" && n.isActive && (isApprovalChief(db, actor.id) || mine.has(n.id)))
    .map((unit) => ({
      id: unit.id,
      name: unit.name,
      candidates: db.profiles
        .filter((p) => p.id !== actor.id && unitApproverEligible(db, p.id, unit.id))
        .map((p) => ({
          id: p.id,
          name: p.fullName,
          roleLabel: ROLE_LABELS[p.role],
          position: [...new Set(db.assignments.filter((a) => a.userId === p.id && descendantsOf(db, [unit.id]).has(a.orgNodeId)).map((a) => byId(db.positions, a.positionId)?.name ?? ""))].filter(Boolean).join(", "),
          isApprover: (db.unitApprovers ?? []).some((d) => d.userId === p.id && d.orgNodeId === unit.id),
        })),
    }));
}

/** Padanan admin_set_unit_approver: Direktur/Mudir unit itu atau CEO/wakil CEO menunjuk atau mencabut wakil penyetuju unit. */
export function setUnitApprover(db: DemoDb, actor: Actor, unitId: string, userId: string, on: boolean): CommandResult<{ userId: string }> {
  const unit = byId(db.orgNodes, unitId);

  if (!unit || unit.kind !== "unit" || !unit.isActive || !unitApproverOverview(db, actor).some((u) => u.id === unitId)) return forbidden();

  const person = getProfile(db, userId);

  if (!person || userId === actor.id) return fail("invalid", "Pengguna tidak valid.");
  if (on && !unitApproverEligible(db, userId, unitId)) return fail("invalid", "Wakil penyetuju harus pengguna aktif berole Direktur/Mudir, Manager, atau Kepala Divisi yang bertugas di unit ini atau di bawahnya.");

  const has = (db.unitApprovers ?? []).some((d) => d.userId === userId && d.orgNodeId === unitId);

  if (has === on) return ok(db, { userId });

  const work = begin(db);

  work.db.unitApprovers = on
    ? [...(work.db.unitApprovers ?? []), { userId, orgNodeId: unitId, designatedBy: actor.id }]
    : (work.db.unitApprovers ?? []).filter((d) => !(d.userId === userId && d.orgNodeId === unitId));
  audit(work, actor, {
    action: on ? "Tunjuk penyetuju unit" : "Cabut penyetuju unit",
    objectType: "Persetujuan",
    objectId: userId,
    objectLabel: person.fullName,
    summary: `${on ? "Ditunjuk sebagai wakil penyetuju perubahan di " : "Penunjukan wakil penyetuju perubahan dicabut di "}${unit.name}.`,
  });

  return ok(work.db, { userId });
}
