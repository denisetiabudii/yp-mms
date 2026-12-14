/**
 * Kemampuan tingkat fitur untuk pengguna demo, TURUNAN dari aturan yang sudah ada (policy.ts). Tidak menambah izin baru:
 * hanya menjawab "apakah pengguna ini berwenang atas fitur ini sama sekali?" supaya menu, tombol, dan halaman fitur yang
 * pasti ditolak disembunyikan. Penegakan tetap di perintah domain (createMeeting/createAction menolak pelaku tak berwenang).
 */
import { canCreateAction, canCreateMeetingAt, getProfile, canManageAction } from "@/domain/policy";
import type { Actor, DemoDb } from "@/domain/types";

/** Berwenang membuat rapat pada setidaknya satu node dalam cakupannya (role pengelola rapat + cakupan). */
export function canCreateAnyMeeting(db: DemoDb, actor: Actor): boolean {
  return db.orgNodes.some((node) => canCreateMeetingAt(db, actor, node.id));
}

/** Berwenang membuat tindak lanjut: instruksi langsung (role terkait) atau dari setidaknya satu rapat yang boleh ia kelola/pimpin/notulisi. */
export function canCreateAnyAction(db: DemoDb, actor: Actor): boolean {
  return canCreateAction(db, actor, null) || db.meetings.some((meeting) => canCreateAction(db, actor, meeting));
}

/**
 * Rute alur kerja bisnis (rapat, notulen, keputusan, tindak lanjut, persetujuan, arsip, laporan, dasbor). Rute administrasi
 * (organisasi, pengguna, audit log) dan akun/notifikasi BUKAN alur kerja.
 */
export const WORKFLOW_ROUTES = ["/dashboard", "/calendar", "/meetings", "/pengajuan-rapat", "/participants", "/minutes", "/decisions", "/action-items", "/approvals", "/archive", "/reports"] as const;

/** Halaman awal akun tanpa alur kerja (Super Admin): fungsi administrasi pertama. */
export const ADMIN_HOME_ROUTE = "/organization";

export const isWorkflowRoute = (path: string) => WORKFLOW_ROUTES.some((route) => path === route || path.startsWith(`${route}/`));

/**
 * Apakah akun ini berurusan dengan alur kerja bisnis sama sekali?
 *  - Semua role selain Super Admin: ya (cakupan datanya diatur kebijakan yang ada).
 *  - Super Admin: TIDAK PERNAH, walau tercatat terlibat atau diberi izin (keputusan pemilik proyek: peran administrasi
 *    dan keamanan murni).
 */
export function hasWorkflowAccess(db: DemoDb, actor: Actor): boolean {
  return getProfile(db, actor.id)?.role !== "super_admin";
}

export type DemoPermissions = { createMeeting: boolean; createAction: boolean };

export function demoPermissions(db: DemoDb, actor: Actor): DemoPermissions {
  return { createMeeting: canCreateAnyMeeting(db, actor), createAction: canCreateAnyAction(db, actor) };
}

/**
 * Padanan `assignable_people`/`action_people` Produksi: daftar orang hanya untuk yang dapat membuat rapat atau
 * tindak lanjut, atau mengelola salah satu tindak lanjut.
 */
export function mayPickPeople(db: DemoDb, actor: Actor): boolean {
  return canCreateAnyMeeting(db, actor) || canCreateAnyAction(db, actor) || db.actions.some((a) => canManageAction(db, actor, a));
}

export function withDecisionOwners<T extends { content: { decisions: { ownerId?: string | null }[] } }>(db: DemoDb, minutes: T[]): T[] {
  return minutes.map((minute) => ({ ...minute, content: { ...minute.content, decisions: minute.content.decisions.map((d) => ({ ...d, ownerName: db.profiles.find((p) => p.id === d.ownerId)?.fullName })) } }));
}
