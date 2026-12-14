import type { AppRole } from "@/lib/auth/roles";

/**
 * Kemampuan UI per role: satu sumber untuk menampilkan/menyembunyikan tombol dan menu.
 *
 * Hanya KENYAMANAN TAMPILAN. Penegakan sebenarnya tetap di server (RoleGate, Server Action) dan RLS database.
 * Nilai mengikuti aturan terdokumentasi: PRD bagian 5 ("mengelola rapat") dan src/domain/policy.ts.
 * Prinsip "terdokumentasi atau ditolak": role yang tidak tercantum tidak melihat kemampuan ini.
 */

/** PRD bagian 5: pembuat/pengelola rapat pada cakupannya. CEO dan Super Admin tidak termasuk. */
export const MEETING_MANAGER_ROLES: readonly AppRole[] = ["direktur_unit", "manager", "kepala_divisi"];

/** Administrasi pengguna dan organisasi. */
export const ADMIN_ROLES: readonly AppRole[] = ["super_admin"];

/** Persetujuan perubahan hak akses: pemohon (Super Admin) dan penyetuju (CEO, serta Direktur/Mudir Unit untuk perubahan di unitnya). */
export const APPROVAL_ROLES: readonly AppRole[] = ["super_admin", "ceo", "direktur_unit"];

/**
 * Halaman Persetujuan Administrasi dapat dibuka juga oleh Manager dan Kepala Divisi, karena mereka dapat ditunjuk menjadi wakil penyetuju sebuah unit (keputusan #12).
 * Penunjukan bukan role, jadi proxy hanya menyaring role; halaman memeriksa penunjukannya (is_unit_approver) dan basis data tetap penegak akhir.
 */
export const APPROVAL_PAGE_ROLES: readonly AppRole[] = [...APPROVAL_ROLES, "manager", "kepala_divisi"];

export function canCreateMeeting(role: AppRole | null | undefined) {
  return !!role && MEETING_MANAGER_ROLES.includes(role);
}

/** Pengajuan rapat lintas unit: pengelola unit mengajukan; CEO dan pengelola tingkat grup memprosesnya. */
export const REQUEST_ROLES: readonly AppRole[] = ["ceo", "direktur_unit", "manager", "kepala_divisi"];

/** PRD 13: Laporan untuk pimpinan sesuai cakupan. Datanya tetap dibatasi RLS. */
export const REPORT_ROLES: readonly AppRole[] = ["ceo", "direktur_unit", "manager", "kepala_divisi"];

export function canViewReports(role: AppRole | null | undefined) {
  return !!role && REPORT_ROLES.includes(role);
}

export function canAdminister(role: AppRole | null | undefined) {
  return !!role && ADMIN_ROLES.includes(role);
}
