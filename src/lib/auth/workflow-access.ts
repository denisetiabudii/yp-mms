import "server-only";

import { cache } from "react";

import { canCreateMeeting } from "@/lib/auth/capabilities";
import { getSessionState } from "@/lib/auth/session";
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
  let createMeeting = false;

  if (canCreateMeeting(role)) {
    const assigned = await supabase.from("user_assignments").select("id").eq("user_id", id).limit(1);

    createMeeting = !assigned.error && (assigned.data?.length ?? 0) > 0;
  }

  // Penugasan Auditor (PRD §13; 20261223000000): membaca dan mengekspor Audit Log. Super Admin sudah memilikinya lewat role.
  let auditor = false;

  if (role !== "super_admin") {
    const result = await supabase.rpc("is_auditor");

    auditor = !result.error && result.data === true;
  }

  // Wakil penyetuju unit (keputusan #12): Manager atau Kepala Divisi yang ditunjuk membuka menu Persetujuan Admin. Direktur/Mudir dan CEO sudah punya menu itu lewat role.
  let unitApprover = false;

  if (role === "manager" || role === "kepala_divisi") {
    const result = await supabase.rpc("is_unit_approver");

    unitApprover = !result.error && result.data === true;
  }

  return { workflow, createMeeting, auditor, unitApprover };
});
