/**
 * Perpindahan personel antar unit di Demo (padanan staff_transfers dan fungsi transfer_*, migrasi 20270112000000): kebutuhan -> calon -> keputusan unit
 * sumber -> eksekusi, masing-masing dengan persetujuan pihak berwenang (lihat domain/approvals.ts).
 */

import { gate } from "@/domain/approvals";
import { alignRole } from "@/domain/commands/admin";
import { audit, begin, fail, forbidden, nextId, notFound, ok, byId } from "@/domain/core";
import { nodePositionsOf } from "@/domain/node-positions";
import { adminNodes, adminScopeNode, descendantsOf, getProfile, isAdmin, isGroupAdmin, responsibilityBlockers } from "@/domain/policy";
import type { Actor, CommandResult, DemoDb, StaffTransferRec } from "@/domain/types";

/** Super Admin Unit aktif yang mengurus sebuah node (node itu atau induknya). */
export function scopedAdminsOf(db: DemoDb, nodeId: string): string[] {
  const out: string[] = [];

  for (const s of db.adminScopes ?? []) {
    const p = getProfile(db, s.userId);

    if (p && p.isActive && p.role === "super_admin" && descendantsOf(db, [s.orgNodeId]).has(nodeId)) out.push(s.userId);
  }

  return out;
}

/** Boleh bertindak atas nama sebuah node: Super Admin Unit yang mengurusnya, atau Super Admin Grup bila node itu tidak punya Super Admin aktif sendiri. */
export function canActForNode(db: DemoDb, actor: Actor, nodeId: string): boolean {
  if (!isAdmin(db, actor)) return false;

  const admins = scopedAdminsOf(db, nodeId);

  return admins.includes(actor.id) || (isGroupAdmin(db, actor) && admins.length === 0);
}

const find = (db: DemoDb, id: string) => (db.staffTransfers ?? []).find((t) => t.id === id);
const pending = (t: StaffTransferRec | undefined, ...statuses: StaffTransferRec["status"][]) => !!t && statuses.includes(t.status);

/** Padanan transfer_open. */
export function openTransfer(db: DemoDb, actor: Actor, destId: string, positionId: string, note: string): CommandResult<{ transferId: string }> {
  if (!canActForNode(db, actor, destId)) return forbidden();

  const dest = byId(db.orgNodes, destId);

  if (!dest || dest.kind !== "unit" || !dest.isActive) return fail("invalid", "Unit tujuan tidak ditemukan atau tidak aktif.");
  if (!nodePositionsOf(db).some((r) => r.orgNodeId === destId && r.positionId === positionId)) return fail("invalid", "Jabatan itu tidak tersedia di unit tujuan.");
  if (note.trim().length < 5 || note.trim().length > 300) return fail("invalid", "Alasan kebutuhan harus 5–300 karakter.");

  const work = begin(db);
  const needed = gate(work, actor, "mutasi_butuh", { dest: destId, position: positionId });

  if (needed) return needed;

  const id = nextId(work.db, "mut");

  (work.db.staffTransfers ??= []).push({ id, status: "dicari", destNodeId: destId, positionId, needNote: note.trim(), requestedBy: actor.id, userId: null, sourceNodeId: null, nominateNote: null, sourceNote: null, sourceDecidedBy: null, createdAt: work.now, executedAt: null });
  audit(work, actor, { action: "Kebutuhan personel", objectType: "Mutasi", objectId: id, objectLabel: dest.name, summary: "Kebutuhan personel antar unit diajukan.", changes: [{ field: "Alasan", before: null, after: note.trim() }] });

  return ok(work.db, { transferId: id });
}

/** Padanan transfer_nominate (hanya Super Admin Grup). */
export function nominateTransfer(db: DemoDb, actor: Actor, transferId: string, userId: string, sourceId: string, note: string): CommandResult<{ transferId: string }> {
  if (!isGroupAdmin(db, actor)) return forbidden();

  const t = find(db, transferId);

  if (!pending(t, "dicari")) return notFound("Kebutuhan");

  const source = byId(db.orgNodes, sourceId);
  const person = getProfile(db, userId);

  if (!source || source.kind !== "unit" || !source.isActive || sourceId === t!.destNodeId) return fail("invalid", "Unit sumber harus unit aktif selain unit tujuan.");
  if (note.trim().length < 5 || note.trim().length > 300) return fail("invalid", "Catatan harus 5–300 karakter.");
  if (!person || !person.isActive || person.role === "super_admin") return fail("invalid", "Calon harus akun aktif bukan Super Admin.");

  const below = descendantsOf(db, [sourceId]);

  if (!db.assignments.some((a) => a.userId === userId && below.has(a.orgNodeId))) return fail("invalid", "Calon tidak bertugas di unit sumber.");

  const work = begin(db);
  const rec = find(work.db, transferId)!;

  Object.assign(rec, { status: "menunggu_sumber", userId, sourceNodeId: sourceId, nominateNote: note.trim() });
  audit(work, actor, { action: "Calon mutasi", objectType: "Mutasi", objectId: transferId, objectLabel: source.name, summary: "Calon personel diajukan ke unit sumber.", changes: [{ field: "Catatan", before: null, after: note.trim() }] });

  return ok(work.db, { transferId });
}

/** Padanan transfer_source_decide: menolak tanpa persetujuan; menyetujui perlu persetujuan pihak berwenang unit sumber. */
export function decideTransferSource(db: DemoDb, actor: Actor, transferId: string, accept: boolean, note: string): CommandResult<{ transferId: string }> {
  const t = find(db, transferId);

  if (!pending(t, "menunggu_sumber")) return notFound("Permintaan");
  if (!canActForNode(db, actor, t!.sourceNodeId!)) return forbidden();
  if (note.trim().length < 5 || note.trim().length > 300) return fail("invalid", "Catatan keputusan harus 5–300 karakter.");

  const work = begin(db);

  if (accept) {
    const needed = gate(work, actor, "mutasi_lepas", { transfer: transferId });

    if (needed) return needed;
  }

  const rec = find(work.db, transferId)!;

  Object.assign(rec, { status: accept ? "disetujui_sumber" : "ditolak_sumber", sourceNote: note.trim(), sourceDecidedBy: actor.id });
  audit(work, actor, { action: accept ? "Setujui pelepasan" : "Tolak pelepasan", objectType: "Mutasi", objectId: transferId, objectLabel: byId(work.db.orgNodes, t!.sourceNodeId)?.name ?? "?", summary: "Keputusan unit sumber atas permintaan pelepasan personel.", changes: [{ field: "Catatan", before: null, after: note.trim() }] });

  return ok(work.db, { transferId });
}

/** Padanan transfer_execute (hanya Super Admin Grup): perlu persetujuan pihak induk DAN pihak unit tujuan. */
export function executeTransfer(db: DemoDb, actor: Actor, transferId: string): CommandResult<{ transferId: string }> {
  if (!isGroupAdmin(db, actor)) return forbidden();

  const t = find(db, transferId);

  if (!pending(t, "disetujui_sumber")) return notFound("Perpindahan");

  const person = getProfile(db, t!.userId ?? "");

  if (!person || !person.isActive || person.role === "super_admin") return fail("invalid", "Akun yang dipindahkan tidak aktif lagi.");
  if (responsibilityBlockers(db, person.id).length > 0) return fail("invalid", "Akun ini penanggung jawab tunggal rapat Rahasia. Alihkan tanggung jawabnya lebih dulu.");
  if (!nodePositionsOf(db).some((r) => r.orgNodeId === t!.destNodeId && r.positionId === t!.positionId)) return fail("invalid", "Jabatan itu tidak tersedia lagi di unit tujuan.");

  const work = begin(db);
  const parent = gate(work, actor, "mutasi_eksekusi_induk", { transfer: transferId });

  if (parent) return parent;

  const destSide = gate(work, actor, "mutasi_eksekusi_tujuan", { transfer: transferId });

  if (destSide) return destSide;

  const below = descendantsOf(work.db, [t!.sourceNodeId!]);

  work.db.assignments = work.db.assignments.filter((a) => !(a.userId === person.id && below.has(a.orgNodeId)));
  if (!work.db.assignments.some((a) => a.userId === person.id && a.orgNodeId === t!.destNodeId && a.positionId === t!.positionId)) {
    work.db.assignments.push({ id: nextId(work.db, "asg"), userId: person.id, orgNodeId: t!.destNodeId, positionId: t!.positionId });
  }

  alignRole(work, actor, person.id);
  Object.assign(find(work.db, transferId)!, { status: "selesai", executedAt: work.now });
  getProfile(work.db, person.id)!.updatedAt = work.now;
  audit(work, actor, { action: "Mutasi personel", objectType: "Mutasi", objectId: transferId, objectLabel: person.fullName, summary: "Personel dipindahkan antar unit.", changes: [{ field: "Unit", before: byId(work.db.orgNodes, t!.sourceNodeId)?.name ?? "?", after: byId(work.db.orgNodes, t!.destNodeId)?.name ?? "?" }] });

  return ok(work.db, { transferId });
}

/** Padanan transfer_cancel: pemohon atau Super Admin Grup, selama belum selesai. */
export function cancelTransfer(db: DemoDb, actor: Actor, transferId: string): CommandResult<{ transferId: string }> {
  const t = find(db, transferId);

  if (!pending(t, "dicari", "menunggu_sumber", "disetujui_sumber")) return notFound("Perpindahan");
  if (!isAdmin(db, actor) || !(isGroupAdmin(db, actor) || t!.requestedBy === actor.id)) return forbidden();

  const work = begin(db);

  Object.assign(find(work.db, transferId)!, { status: "dibatalkan" });
  audit(work, actor, { action: "Batalkan mutasi", objectType: "Mutasi", objectId: transferId, objectLabel: byId(work.db.orgNodes, t!.destNodeId)?.name ?? "?", summary: "Permintaan perpindahan personel dibatalkan." });

  return ok(work.db, { transferId });
}

/** Daftar yang terlihat oleh pelaku (padanan transfer_list): Grup semua; Unit hanya yang tujuan atau sumbernya dalam cakupannya. */
export function visibleTransfers(db: DemoDb, actor: Actor): StaffTransferRec[] {
  if (!isAdmin(db, actor)) return [];

  const nodes = adminNodes(db, actor);

  return [...(db.staffTransfers ?? [])]
    .filter((t) => isGroupAdmin(db, actor) || nodes.has(t.destNodeId) || (t.sourceNodeId !== null && nodes.has(t.sourceNodeId)))
    .reverse();
}

export const myScopeOf = (db: DemoDb, userId: string) => adminScopeNode(db, userId);
