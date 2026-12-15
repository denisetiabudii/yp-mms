"use server";

import { redirect } from "next/navigation";

import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { loadInitialSetup } from "@/lib/initial-setup";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type SetupState = { error?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DONE = "Pemasangan awal sudah selesai atau tidak berlaku lagi.";

async function appoint(userId: string, email: string, name: string): Promise<SetupState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("initial_setup_appoint_ceo", { p_user: userId });

  if (error) {
    console.error("[pemasangan] gagal mengangkat CEO:", error.code ?? "tanpa kode");

    return { error: "Akun sudah dibuat tetapi belum menjadi CEO. Muat ulang halaman ini untuk mencoba lagi." };
  }

  const audit = await supabase.rpc("admin_log_invite", { p_email: email, p_full_name: name, p_role: "ceo", p_resend: false });

  if (audit.error) console.error("[pemasangan] audit gagal:", audit.error.code ?? "tanpa kode");

  redirect("/dasbor-admin");
}

/** Undang CEO pertama lewat email lalu angkat. Email diketik dua kali: salah alamat berarti orang lain menjadi CEO. */
export async function inviteCeoAction(_: SetupState, form: FormData): Promise<SetupState> {
  await requireRole(ADMIN_ROLES);

  const state = await loadInitialSetup();

  if (!state.required || state.pendingId) return { error: DONE };

  const name = String(form.get("fullName") ?? "").trim().replace(/\s+/g, " ");
  const email = String(form.get("email") ?? "").trim().toLowerCase();

  if (name.length < 3 || name.length > 120) return { error: "Nama lengkap 3 sampai 120 karakter." };
  if (!EMAIL.test(email) || email.length > 254) return { error: "Email tidak sah." };
  if (email !== String(form.get("emailRepeat") ?? "").trim().toLowerCase()) return { error: "Kedua email tidak sama." };

  const admin = createAdminClient();

  if (!admin) return { error: "Kunci server Supabase belum diatur (SUPABASE_SECRET_KEY)." };

  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: name } });

  if (error || !data?.user) {
    console.error("[pemasangan] undangan gagal:", error?.code ?? error?.status ?? "tanpa kode");

    return { error: "Undangan tidak terkirim. Periksa pengaturan email (SMTP) di Supabase, atau buat akunnya di Supabase lalu muat ulang halaman ini." };
  }

  return appoint(data.user.id, email, name);
}

/** Angkat akun yang sudah terlanjur dibuat (undangan gagal di tengah jalan, atau dibuat DBA di Supabase). */
export async function appointPendingAction(): Promise<SetupState> {
  await requireRole(ADMIN_ROLES);

  const state = await loadInitialSetup();

  if (!state.required || !state.pendingId || !state.pendingEmail) return { error: DONE };

  return appoint(state.pendingId, state.pendingEmail, state.pendingEmail);
}

/** Hapus akun calon yang salah, hanya selagi pemasangan awal belum selesai. */
export async function discardPendingAction(): Promise<SetupState> {
  await requireRole(ADMIN_ROLES);

  const state = await loadInitialSetup();
  const admin = createAdminClient();

  if (!state.required || !state.pendingId || !admin) return { error: DONE };

  const { error } = await admin.auth.admin.deleteUser(state.pendingId);

  if (error) return { error: "Akun calon gagal dihapus. Hapus lewat Supabase, lalu muat ulang." };

  redirect("/pemasangan-awal");
}
