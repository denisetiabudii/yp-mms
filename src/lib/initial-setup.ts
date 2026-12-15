import "server-only";

import { createClient } from "@/lib/supabase/server";

export type InitialSetup = { required: boolean; pendingId: string | null; pendingEmail: string | null };

const NOT_REQUIRED: InitialSetup = { required: false, pendingId: null, pendingEmail: null };

/** Apakah Super Admin ini masih wajib mengangkat CEO pertama. Basis data yang menentukan; migrasi belum dipasang = tidak wajib. */
export async function loadInitialSetup(): Promise<InitialSetup> {
  const { data, error } = await (await createClient()).rpc("initial_setup_state");

  if (error) return NOT_REQUIRED;

  const row = (data as { required: boolean; pending_id: string | null; pending_email: string | null }[] | null)?.[0];

  return row?.required ? { required: true, pendingId: row.pending_id, pendingEmail: row.pending_email } : NOT_REQUIRED;
}
