/**
 * Kemampuan tingkat fitur untuk pengguna demo, TURUNAN dari aturan yang sudah ada (policy.ts). Tidak menambah izin baru:
 * hanya menjawab "apakah pengguna ini berwenang atas fitur ini sama sekali?" supaya menu, tombol, dan halaman fitur yang
 * pasti ditolak disembunyikan. Penegakan tetap di perintah domain (createMeeting/createAction menolak pelaku tak berwenang).
 */
import { canCreateAction, canCreateMeetingAt, canViewAction, canViewMeeting, getProfile } from "@/domain/policy";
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
export const WORKFLOW_ROUTES = ["/dashboard", "/calendar", "/meetings", "/participants", "/minutes", "/decisions", "/action-items", "/approvals", "/archive", "/reports"] as const;

/** Halaman awal akun tanpa alur kerja (Super Admin): fungsi administrasi pertama. */
export const ADMIN_HOME_ROUTE = "/organization";

export const isWorkflowRoute = (path: string) => WORKFLOW_ROUTES.some((route) => path === route || path.startsWith(`${route}/`));

/**
 * Apakah akun ini berurusan dengan alur kerja bisnis sama sekali?
 *  - Semua role selain Super Admin: ya (cakupan datanya diatur kebijakan yang ada).
 *  - Super Admin: TIDAK, kecuali ia terlibat pada suatu rekaman lewat jalur yang sudah ada (pimpinan/notulis/peserta/izin
 *    eksplisit). Peran Super Admin (PRD 5) = master data, pengguna, role, dan audit; tidak ada akses otomatis ke isi rapat
 *    (keputusan interim D1). Ini turunan policy, bukan izin baru: bila tak ada rekaman yang terlihat, halaman alur kerja
 *    hanya akan kosong, sehingga disembunyikan.
 */
export function hasWorkflowAccess(db: DemoDb, actor: Actor): boolean {
  if (getProfile(db, actor.id)?.role !== "super_admin") return true;

  return db.meetings.some((meeting) => canViewMeeting(db, actor, meeting)) || db.actions.some((action) => canViewAction(db, actor, action));
}

export type DemoPermissions = { createMeeting: boolean; createAction: boolean };

export function demoPermissions(db: DemoDb, actor: Actor): DemoPermissions {
  return { createMeeting: canCreateAnyMeeting(db, actor), createAction: canCreateAnyAction(db, actor) };
}
