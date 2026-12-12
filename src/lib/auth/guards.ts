import "server-only";

import { forbidden, redirect } from "next/navigation";

import { APPROVAL_ROLES } from "@/lib/auth/capabilities";
import type { AppRole } from "@/lib/auth/roles";
import { getSessionState } from "@/lib/auth/session";
import { getFeatureAccess } from "@/lib/auth/workflow-access";

/**
 * Pemeriksaan akses sisi server yang dipanggil di AWAL setiap halaman terlindungi, sebelum data apa pun dibaca.
 * Layout tidak dirender ulang pada navigasi antarhalaman di dalamnya, jadi pemeriksaan hanya di layout tidak cukup.
 * Hasil penolakan adalah HTTP 403 (halaman `forbidden.tsx`), tanpa isi halaman dan tanpa data. Basis data (RLS dan fungsi)
 * tetap penegak akhir; ini mencegah pembacaan data yang pasti ditolak.
 */

/** Hanya role yang disebut. Tanpa sesi: ke halaman masuk. */
export async function requireRole(roles: readonly AppRole[]) {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");
  if (!roles.includes(session.user.role)) forbidden();

  return session.user;
}

/** Siapa pun yang sudah masuk. Tanpa sesi: ke halaman masuk. */
export async function requireSession() {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  return session.user;
}

/** Semua role dengan alur kerja rapat (bukan Super Admin, yang murni administrasi dan keamanan). */
export async function requireWorkflow() {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");
  if (!(await getFeatureAccess()).workflow) forbidden();

  return session.user;
}

/**
 * Persetujuan Administrasi: Super Admin, CEO, Direktur/Mudir, atau Manager/Kepala Divisi yang ditunjuk wakil penyetuju sebuah unit (keputusan #12).
 * Penunjukan bukan role; basis data tetap penegak akhir (admin_approver_eligible).
 */
export async function requireApprover() {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");
  if (!APPROVAL_ROLES.includes(session.user.role) && !(await getFeatureAccess()).unitApprover) forbidden();

  return session.user;
}

/** Audit Log (PRD §13 "Admin/auditor berwenang"): Super Admin, atau pengguna dengan penugasan Auditor. RLS tetap penegak akhir. */
export async function requireAuditReader() {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");
  if (session.user.role !== "super_admin" && !(await getFeatureAccess()).auditor) forbidden();

  return session.user;
}
