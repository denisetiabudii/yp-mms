import "server-only";

import { cache } from "react";

import { canCreateMeeting } from "@/lib/auth/capabilities";
import { getSessionState, loadSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

/**
 * Kewenangan tingkat fitur pengguna yang sedang masuk, mengikuti Mode Demo (`hasWorkflowAccess`, `canCreateAnyMeeting`).
 * Hanya menentukan menu, halaman, dan tombol; data tetap dibatasi RLS dan setiap tulis diotorisasi fungsi database.
 *
 *  - Alur kerja: semua role selain Super Admin (tanpa pengecualian).
 *  - Membuat rapat: role pengelola (Direktur, Manager, Kepala Divisi) DAN punya penugasan organisasi (cakupan).
 *  - Auditor: penugasan khusus dari Super Admin untuk membaca Audit Log (bukan role).
 */
export const getFeatureAccess = cache(async (): Promise<{ workflow: boolean; createMeeting: boolean; auditor: boolean; unitApprover: boolean }> => {
  const session = await getSessionState();

  if (session.status !== "ok") return { workflow: false, createMeeting: false, auditor: false, unitApprover: false };

  const { id, role } = session.user;
  const supabase = await createClient();
  // Super Admin tidak pernah memiliki alur kerja, walau tercatat terlibat (peran administrasi dan keamanan murni).
  const workflow = role !== "super_admin";
  // Satu panggilan database (session_context) menjawab ketiganya dengan syarat peran yang sama seperti di bawah.
  const ctx = await loadSessionContext();

  if (ctx) {
    return {
      workflow,
      createMeeting: canCreateMeeting(role) && ctx.has_assignment === true,
      auditor: role !== "super_admin" && ctx.auditor === true,
      unitApprover: (role === "manager" || role === "kepala_divisi") && ctx.unit_approver === true,
    };
  }

  // Fungsinya belum ada atau gagal: tiga pemeriksaan terpisah.
  // Tiga pemeriksaan ini tidak saling bergantung dan ditunggu layout sebelum halaman tampil: dijalankan bersamaan.
  const [assigned, auditorCheck, approverCheck] = await Promise.all([
    canCreateMeeting(role) ? supabase.from("user_assignments").select("id").eq("user_id", id).limit(1) : null,
    // Penugasan Auditor (PRD §13; 20261223000000): membaca dan mengekspor Audit Log. Super Admin sudah memilikinya lewat role.
    role !== "super_admin" ? supabase.rpc("is_auditor") : null,
    // Wakil pengusul unit: Manager atau Kepala Divisi yang ditunjuk membuka menu Persetujuan Admin. Direktur/Mudir dan CEO sudah punya menu itu lewat role.
    role === "manager" || role === "kepala_divisi" ? supabase.rpc("is_unit_approver") : null,
  ]);
  const createMeeting = !!assigned && !assigned.error && (assigned.data?.length ?? 0) > 0;
  const auditor = !!auditorCheck && !auditorCheck.error && auditorCheck.data === true;
  const unitApprover = !!approverCheck && !approverCheck.error && approverCheck.data === true;

  return { workflow, createMeeting, auditor, unitApprover };
});
