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
 */
export const getFeatureAccess = cache(async (): Promise<{ workflow: boolean; createMeeting: boolean }> => {
  const session = await getSessionState();

  if (session.status !== "ok") return { workflow: false, createMeeting: false };

  const { id, role } = session.user;
  const supabase = await createClient();
  // Super Admin tidak pernah memiliki alur kerja, walau tercatat terlibat (peran administrasi dan keamanan murni).
  const workflow = role !== "super_admin";
  let createMeeting = false;

  if (canCreateMeeting(role)) {
    const assigned = await supabase.from("user_assignments").select("id").eq("user_id", id).limit(1);

    createMeeting = !assigned.error && (assigned.data?.length ?? 0) > 0;
  }

  return { workflow, createMeeting };
});
